import { randomUUID } from "node:crypto";
import { z } from "zod";
import { lockCheckRunLesson } from "../check-run/lock";
import { checkFailureFields } from "../check-run/reads";
import type { DbTransaction } from "../progress/facts";
import { insertLessonStarted } from "../progress/lesson-started";
import { applyLessonOutcome } from "../progress/outcome-writer";
import { SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import type { ReadSession } from "../workspace/environment";
import {
  decideQuestionCheck,
  type QuestionCheckAnswer,
  questionCheckAnswer,
} from "./decide-question";
import { quizModeOf } from "./mode";
import {
  deleteOpenQuizAttempt,
  insertOpenQuizAttempt,
  insertQuizRecord,
  readFinishedQuizRecord,
  updateOpenQuizAttempt,
} from "./record";
import {
  loadOrdinaryQuiz,
  openQuizRequest,
  type QuizDeps,
  QuizId,
  QuizOptionIds,
  type QuizRequest,
} from "./request";

// The check of one question of an ordinary quiz. Everything that can refuse runs before the first write,
// under the lesson lock of the exam send and the run start, so two requests for one lesson are serial. The
// last question turns the open attempt into one finished record in the same transaction.

export type QuestionCheckResult =
  | QuestionCheckAnswer
  /** The body has another shape, or the quiz is an exam; nothing written. */
  | { kind: "invalid" }
  | { kind: "unauthenticated" }
  /** Lock timeout, database error, quiz file unreadable, no quiz check, a user id the service refuses. */
  | { kind: "failed" };

export type CheckQuizQuestion = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
) => Promise<QuestionCheckResult>;

const QuestionCheckBody = z.strictObject({
  attemptId: z.uuid(),
  questionId: QuizId,
  optionIds: QuizOptionIds,
});
type QuestionCheckBody = z.infer<typeof QuestionCheckBody>;

async function checkInTransaction(
  tx: DbTransaction,
  request: QuizRequest<QuestionCheckBody>,
  deps: QuizDeps,
): Promise<QuestionCheckAnswer> {
  const { target, check, quiz, key, body: sent } = request;
  const shippedKinds = deps.shippedKinds ?? SHIPPED_CHECK_KINDS;
  // The lock's lock_timeout stays in force for every later statement of this transaction.
  await lockCheckRunLesson(tx, key);
  const { state, recordCount } = await loadOrdinaryQuiz(tx, request, shippedKinds, deps.log);
  const finished =
    state.open === null ? await readFinishedQuizRecord(tx, key, check.id, sent.attemptId) : null;
  const decision = decideQuestionCheck({
    quiz,
    check,
    state,
    finished,
    recordCount,
    sent,
    freshAttemptId: randomUUID(),
  });
  if (decision.kind === "store") {
    // The open attempt hangs under the progress row, which a quiz-only lesson does not have yet.
    await insertLessonStarted(tx, key);
    const store = state.open === null ? insertOpenQuizAttempt : updateOpenQuizAttempt;
    await store(tx, key, check.id, decision.open);
  }
  if (decision.kind === "finish") {
    await insertLessonStarted(tx, key);
    await insertQuizRecord(tx, key, check.id, decision.write, sent.attemptId);
    await deleteOpenQuizAttempt(tx, key, check.id);
    await applyLessonOutcome(tx, target, shippedKinds);
  }
  return questionCheckAnswer(decision);
}

export function createQuestionCheck(deps: QuizDeps): CheckQuizQuestion {
  return async (readSession, courseId, lessonId, body) => {
    try {
      const opened = await openQuizRequest(
        deps,
        QuestionCheckBody,
        readSession,
        courseId,
        lessonId,
        body,
      );
      if (opened.kind !== "ready") return opened;
      const { request } = opened;
      if (quizModeOf(request.quiz.questions.length) !== "ordinary") return { kind: "invalid" };
      return await deps.db().transaction((tx) => checkInTransaction(tx, request, deps), {
        isolationLevel: "read committed",
      });
    } catch (error: unknown) {
      // The class and constraint only: never the answer, the session or the error's own text.
      deps.log(`web: quiz question check failed ${checkFailureFields(error)}`);
      return { kind: "failed" };
    }
  };
}
