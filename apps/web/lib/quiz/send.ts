import type { Database } from "@academy/db";
import { type QuizFile, SCORE_ONLY_SUBMISSION_CAP } from "@academy/lesson-schema/schema";
import { z } from "zod";
import { lockCheckRunLesson } from "../check-run/lock";
import { checkFailureFields } from "../check-run/reads";
import type { CourseLookup } from "../course/courses";
import { findLesson } from "../course/view";
import { type LessonKey, loadLessonFacts } from "../progress/facts";
import { insertLessonStarted } from "../progress/lesson-started";
import { applyLessonOutcome, type OutcomeTarget } from "../progress/outcome-writer";
import { evaluateLesson } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { isServiceUserId, type ReadSession } from "../workspace/environment";
import { decideSend, type SendDecision } from "./decide";
import { canonicalAnswers, type QuizCheck } from "./grade";
import { insertQuizRecord, readNewestQuizRecord } from "./record";
import type { QuizViewData } from "./view-data";

// The quiz send (#36 design 5.3). Every check that can refuse runs before the first write: the body and
// the answers outside any transaction, the stale, replayed and closed cases under the lesson lock with
// nothing written yet. Only then the progress row, the record and the lesson outcome, in one READ
// COMMITTED transaction, so a failure anywhere rolls all of them back.

export type QuizSendResult =
  /** Written now, or a replay of the record already written. */
  | { kind: "answered"; view: QuizViewData }
  /** Stale, or after a pass or close; nothing written. */
  | { kind: "refused"; view: QuizViewData }
  /** The body or the answers do not fit the quiz; nothing written. */
  | { kind: "invalid" }
  | { kind: "unauthenticated" }
  /** Lock timeout, database error, quiz file unreadable, no quiz check, a user id the service refuses. */
  | { kind: "failed" };

/** evaluateLesson returns one evaluation per check of the lesson, so the quiz check always has one. */
export class QuizCheckNotEvaluatedError extends Error {
  constructor(readonly checkId: string) {
    super(`the rules returned no evaluation for quiz check ${checkId}`);
    this.name = "QuizCheckNotEvaluatedError";
  }
}

export interface QuizSendDeps {
  getCourseById: (courseId: unknown) => Promise<CourseLookup>;
  getQuizFile: (lessonDir: string) => Promise<QuizFile>;
  db: () => Database;
  log: (line: string) => void;
  /** Defaults to SHIPPED_CHECK_KINDS. */
  shippedKinds?: ReadonlySet<CheckKind>;
}

export type SendQuizAnswers = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
) => Promise<QuizSendResult>;

// The quiz ids are lesson-schema slugs; the bounds keep a hostile body small before anything reads it.
const QUIZ_ID = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const MAX_QUESTIONS = 100;
const MAX_OPTIONS_PER_ANSWER = 20;

/**
 * attemptNumber is capped at SCORE_ONLY_SUBMISSION_CAP: every visible quiz is in a ready lesson, whose quiz
 * check has a limit of at most that cap (ADR-0001 item 8), so a larger number can never be the next one.
 */
const QuizSendBody = z.strictObject({
  attemptNumber: z.int().min(1).max(SCORE_ONLY_SUBMISSION_CAP),
  answers: z
    .record(QUIZ_ID, z.array(QUIZ_ID).min(1).max(MAX_OPTIONS_PER_ANSWER))
    .refine((answers) => Object.keys(answers).length <= MAX_QUESTIONS),
});

export interface QuizTarget {
  target: OutcomeTarget;
  check: QuizCheck;
  lessonDir: string;
}

export async function findQuizTarget(
  getCourseById: QuizSendDeps["getCourseById"],
  userId: string,
  courseId: unknown,
  lessonId: unknown,
): Promise<QuizTarget | null> {
  if (typeof lessonId !== "string") return null;
  const lookup = await getCourseById(courseId);
  if (lookup.kind !== "course") return null;
  const found = findLesson(lookup.tree, lessonId);
  if (found === undefined) return null;
  const { lesson, dir } = found.node;
  // content:validate allows at most one quiz check per lesson (ADR-0001 item 6 as amended by #36).
  const check = lesson.checks.find(
    (candidate): candidate is QuizCheck => candidate.kind === "quiz",
  );
  if (check === undefined) return null;
  // From the tree, never from the argument: the target names the listed course.
  return { target: { userId, courseId: lookup.tree.id, lesson }, check, lessonDir: dir };
}

function decisionResult(decision: SendDecision): QuizSendResult {
  return decision.kind === "refused"
    ? { kind: "refused", view: decision.view }
    : { kind: "answered", view: decision.view };
}

export function createQuizSend(deps: QuizSendDeps): SendQuizAnswers {
  const shippedKinds = deps.shippedKinds ?? SHIPPED_CHECK_KINDS;
  return async (readSession, courseId, lessonId, body) => {
    try {
      const session = await readSession();
      if (session === null) return { kind: "unauthenticated" };
      const userId = session.user.id;
      if (!isServiceUserId(userId)) return { kind: "failed" };
      const parsed = QuizSendBody.safeParse(body);
      if (!parsed.success) return { kind: "invalid" };
      const found = await findQuizTarget(deps.getCourseById, userId, courseId, lessonId);
      if (found === null) return { kind: "failed" };
      const { target, check, lessonDir } = found;
      const quiz = await deps.getQuizFile(lessonDir);
      const answers = canonicalAnswers(quiz, parsed.data.answers);
      if (answers === null) return { kind: "invalid" };
      const sent = { attemptNumber: parsed.data.attemptNumber, answers };
      const key: LessonKey = { userId, courseId: target.courseId, lessonId: target.lesson.id };

      const decision = await deps.db().transaction(
        async (tx) => {
          // The lock's lock_timeout stays in force for every later statement of this transaction.
          await lockCheckRunLesson(tx, key);
          const facts = await loadLessonFacts(tx, key);
          const evaluation = evaluateLesson({
            checks: target.lesson.checks,
            shippedKinds,
            // hasProgressRow only feeds derivedOutcome, which the decision does not read.
            hasProgressRow: true,
            ...facts,
          });
          const progress = evaluation.checks.find((candidate) => candidate.checkId === check.id);
          if (progress === undefined) throw new QuizCheckNotEvaluatedError(check.id);
          const last = await readNewestQuizRecord(tx, key, check.id);
          const decided = decideSend(quiz, check, progress, last, sent);
          if (decided.kind !== "write") return decided;
          // A quiz-only lesson has no progress row before its first send, and the outcome writer needs one.
          await insertLessonStarted(tx, key);
          await insertQuizRecord(tx, key, check.id, decided.write);
          await applyLessonOutcome(tx, target, shippedKinds);
          return decided;
        },
        { isolationLevel: "read committed" },
      );
      return decisionResult(decision);
    } catch (error: unknown) {
      // The class and constraint only: never the answers, the session or the error's own text.
      deps.log(`web: quiz send failed ${checkFailureFields(error)}`);
      return { kind: "failed" };
    }
  };
}
