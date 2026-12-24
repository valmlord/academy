import type { Database } from "@academy/db";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { z } from "zod";
import type { CourseLookup } from "../course/courses";
import { findLesson } from "../course/view";
import { type DbTransaction, type LessonKey, loadLessonFacts } from "../progress/facts";
import type { OutcomeTarget } from "../progress/outcome-writer";
import { type CheckEvaluation, evaluateLesson } from "../progress/rules";
import type { CheckKind } from "../progress/shipped-kinds";
import { isServiceUserId, type ReadSession } from "../workspace/environment";
import type { QuizCheck } from "./grade";
import type { OrdinaryQuizState } from "./ordinary-view-data";
import { readNewestQuizRecord, readOpenQuizAttempt } from "./record";

// The steps every quiz write shares before its own decision: the session, the body, the quiz check and
// its file outside any transaction, then the rules' state of the check inside it.

export interface QuizDeps {
  getCourseById: (courseId: unknown) => Promise<CourseLookup>;
  getQuizFile: (lessonDir: string) => Promise<QuizFile>;
  db: () => Database;
  log: (line: string) => void;
  /** Defaults to SHIPPED_CHECK_KINDS. */
  shippedKinds?: ReadonlySet<CheckKind>;
}

/** evaluateLesson returns one evaluation per check of the lesson, so the quiz check always has one. */
export class QuizCheckNotEvaluatedError extends Error {
  constructor(readonly checkId: string) {
    super(`the rules returned no evaluation for quiz check ${checkId}`);
    this.name = "QuizCheckNotEvaluatedError";
  }
}

// The quiz ids are lesson-schema slugs; the bounds keep a hostile body small before anything reads it.
export const QuizId = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const MAX_OPTIONS_PER_ANSWER = 20;
export const QuizOptionIds = z.array(QuizId).min(1).max(MAX_OPTIONS_PER_ANSWER);

export interface QuizTarget {
  target: OutcomeTarget;
  check: QuizCheck;
  lessonDir: string;
}

export async function findQuizTarget(
  getCourseById: QuizDeps["getCourseById"],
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

export interface QuizRequest<Body> {
  target: OutcomeTarget;
  check: QuizCheck;
  quiz: QuizFile;
  key: LessonKey;
  body: Body;
}

export type OpenedQuizRequest<Body> =
  | { kind: "ready"; request: QuizRequest<Body> }
  | { kind: "unauthenticated" }
  /** The body does not have the schema's shape. */
  | { kind: "invalid" }
  /** A user id the service refuses, or a lesson with no quiz check. */
  | { kind: "failed" };

/** Rejects when the session or the quiz file cannot be read; the caller logs that and answers failed. */
export async function openQuizRequest<Body>(
  deps: QuizDeps,
  bodySchema: z.ZodType<Body>,
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
): Promise<OpenedQuizRequest<Body>> {
  const session = await readSession();
  if (session === null) return { kind: "unauthenticated" };
  const userId = session.user.id;
  if (!isServiceUserId(userId)) return { kind: "failed" };
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { kind: "invalid" };
  const found = await findQuizTarget(deps.getCourseById, userId, courseId, lessonId);
  if (found === null) return { kind: "failed" };
  const { target, check, lessonDir } = found;
  const quiz = await deps.getQuizFile(lessonDir);
  const key = { userId, courseId: target.courseId, lessonId: target.lesson.id };
  return { kind: "ready", request: { target, check, quiz, key, body: parsed.data } };
}

export interface EvaluatedQuiz {
  progress: CheckEvaluation;
  /** The finished records of this quiz, those after a pass included; the failed count leaves them out. */
  recordCount: number;
}

export async function evaluateQuiz(
  tx: DbTransaction,
  { target, check, key }: Pick<QuizRequest<unknown>, "target" | "check" | "key">,
  shippedKinds: ReadonlySet<CheckKind>,
): Promise<EvaluatedQuiz> {
  const facts = await loadLessonFacts(tx, key);
  const evaluation = evaluateLesson({
    checks: target.lesson.checks,
    shippedKinds,
    // hasProgressRow only feeds derivedOutcome, which no quiz path reads.
    hasProgressRow: true,
    ...facts,
  });
  const progress = evaluation.checks.find((candidate) => candidate.checkId === check.id);
  if (progress === undefined) throw new QuizCheckNotEvaluatedError(check.id);
  const recordCount = facts.results.filter(
    (result) => result.checkId === check.id && result.checkKind === "quiz",
  ).length;
  return { progress, recordCount };
}

export interface LoadedOrdinaryQuiz {
  state: OrdinaryQuizState;
  recordCount: number;
}

/** The stored state of an ordinary quiz, for its decisions and its view. */
export async function loadOrdinaryQuiz(
  tx: DbTransaction,
  request: Pick<QuizRequest<unknown>, "target" | "check" | "key">,
  shippedKinds: ReadonlySet<CheckKind>,
  log: (line: string) => void,
): Promise<LoadedOrdinaryQuiz> {
  const { key, check } = request;
  const { progress, recordCount } = await evaluateQuiz(tx, request, shippedKinds);
  const stored = await readOpenQuizAttempt(tx, key, check.id);
  if (stored !== null && stored.answers === null) {
    // The class only: the stored value could hold anything.
    log("web: quiz open answers unreadable failure=other constraint=none");
  }
  const open = stored === null ? null : { ...stored, answers: stored.answers ?? {} };
  const newest = await readNewestQuizRecord(tx, key, check.id);
  return { state: { hasPassed: progress.hasPassed, open, newest }, recordCount };
}
