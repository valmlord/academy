import { QUIZ_SUBMISSION_CAP } from "@academy/lesson-schema/schema";
import { z } from "zod";
import { lockCheckRunLesson } from "../check-run/lock";
import { checkFailureFields } from "../check-run/reads";
import { insertLessonStarted } from "../progress/lesson-started";
import { applyLessonOutcome } from "../progress/outcome-writer";
import { SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import type { ReadSession } from "../workspace/environment";
import { decideSend, type SendDecision } from "./decide";
import { canonicalAnswers } from "./grade";
import { quizModeOf } from "./mode";
import { insertQuizRecord, readNewestQuizRecord } from "./record";
import { evaluateQuiz, openQuizRequest, type QuizDeps, QuizId, QuizOptionIds } from "./request";
import type { QuizViewData } from "./view-data";

// The whole send of an exam (#36 design 5.3); an ordinary quiz is checked question by question
// (check-question.ts). Every check that can refuse runs before the first write: the body and
// the answers outside any transaction, the stale, replayed and closed cases under the lesson lock with
// nothing written yet. Only then the progress row, the record and the lesson outcome, in one READ
// COMMITTED transaction, so a failure anywhere rolls all of them back.

export type QuizSendResult =
  /** Written now, or a replay of the record already written. */
  | { kind: "answered"; view: QuizViewData }
  /** Stale, or after a pass or close; nothing written. */
  | { kind: "refused"; view: QuizViewData }
  /** An ordinary quiz, or a body or answers that do not fit the quiz; nothing written. */
  | { kind: "invalid" }
  | { kind: "unauthenticated" }
  /** Lock timeout, database error, quiz file unreadable, no quiz check, a user id the service refuses. */
  | { kind: "failed" };

export type SendQuizAnswers = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
) => Promise<QuizSendResult>;

const MAX_QUESTIONS = 100;

/**
 * attemptNumber is capped at QUIZ_SUBMISSION_CAP: every visible quiz is in a ready lesson, whose
 * quiz check has a limit of at most that cap (ADR-0015 item 5), so a larger number can never be the
 * next one.
 */
const QuizSendBody = z.strictObject({
  attemptNumber: z.int().min(1).max(QUIZ_SUBMISSION_CAP),
  answers: z
    .record(QuizId, QuizOptionIds)
    .refine((answers) => Object.keys(answers).length <= MAX_QUESTIONS),
});

function decisionResult(decision: SendDecision): QuizSendResult {
  return decision.kind === "refused"
    ? { kind: "refused", view: decision.view }
    : { kind: "answered", view: decision.view };
}

export function createQuizSend(deps: QuizDeps): SendQuizAnswers {
  const shippedKinds = deps.shippedKinds ?? SHIPPED_CHECK_KINDS;
  return async (readSession, courseId, lessonId, body) => {
    try {
      const opened = await openQuizRequest(
        deps,
        QuizSendBody,
        readSession,
        courseId,
        lessonId,
        body,
      );
      if (opened.kind !== "ready") return opened;
      const { target, check, quiz, key, body: sentBody } = opened.request;
      if (quizModeOf(quiz.questions.length) !== "exam") return { kind: "invalid" };
      const answers = canonicalAnswers(quiz, sentBody.answers);
      if (answers === null) return { kind: "invalid" };
      const sent = { attemptNumber: sentBody.attemptNumber, answers };

      const decision = await deps.db().transaction(
        async (tx) => {
          // The lock's lock_timeout stays in force for every later statement of this transaction.
          await lockCheckRunLesson(tx, key);
          const { progress } = await evaluateQuiz(tx, opened.request, shippedKinds);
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
