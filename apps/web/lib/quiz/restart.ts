import { randomUUID } from "node:crypto";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { z } from "zod";
import { lockCheckRunLesson } from "../check-run/lock";
import { checkFailureFields } from "../check-run/reads";
import type { DbTransaction } from "../progress/facts";
import { SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import type { ReadSession } from "../workspace/environment";
import { type QuizCheck, quizHashOf } from "./grade";
import { quizModeOf } from "./mode";
import {
  answeredQuestions,
  type OpenQuizAttempt,
  type OrdinaryQuizState,
  type OrdinaryQuizViewData,
  ordinaryQuizViewData,
} from "./ordinary-view-data";
import { updateOpenQuizAttempt } from "./record";
import { loadOrdinaryQuiz, openQuizRequest, type QuizDeps, type QuizRequest } from "./request";

// "Start again" of an ordinary quiz. The open attempt is emptied under a new id and not deleted, because a
// check still in flight with the old id must meet a different one. An abandoned attempt leaves no record.

export type QuizRestartAnswer =
  /** The view's attempt has no answers; its id is the one the next check sends. */
  | { kind: "restarted"; view: OrdinaryQuizViewData }
  /** Another tab is in a newer attempt, which the view shows. */
  | { kind: "refused"; view: OrdinaryQuizViewData };

export type QuizRestartResult =
  | QuizRestartAnswer
  /** The body has another shape, or the quiz is an exam; nothing written. */
  | { kind: "invalid" }
  | { kind: "unauthenticated" }
  /** Lock timeout, database error, quiz file unreadable, no quiz check, a user id the service refuses. */
  | { kind: "failed" };

export type RestartQuiz = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
) => Promise<QuizRestartResult>;

export interface QuizRestartDecision {
  /** The emptied attempt to store; null when nothing is written. */
  emptied: OpenQuizAttempt | null;
  answer: QuizRestartAnswer;
}

export function decideQuizRestart(
  quiz: QuizFile,
  check: QuizCheck,
  state: OrdinaryQuizState,
  sentAttemptId: string,
  freshAttemptId: string,
): QuizRestartDecision {
  const view = (open: OpenQuizAttempt | null): OrdinaryQuizViewData =>
    ordinaryQuizViewData(quiz, check, { ...state, open }, freshAttemptId);
  const { open } = state;
  // No attempt, or an empty one: the first covers a restart after the last check, the second its own retry.
  if (answeredQuestions(quiz, open).length === 0) {
    return { emptied: null, answer: { kind: "restarted", view: view(open) } };
  }
  if (open?.attemptId !== sentAttemptId) {
    return { emptied: null, answer: { kind: "refused", view: view(open) } };
  }
  const emptied = { attemptId: freshAttemptId, answers: {}, quizHash: quizHashOf(quiz) };
  return { emptied, answer: { kind: "restarted", view: view(emptied) } };
}

const QuizRestartBody = z.strictObject({ attemptId: z.uuid() });
type QuizRestartBody = z.infer<typeof QuizRestartBody>;

async function restartInTransaction(
  tx: DbTransaction,
  request: QuizRequest<QuizRestartBody>,
  deps: QuizDeps,
): Promise<QuizRestartAnswer> {
  const { check, quiz, key, body } = request;
  await lockCheckRunLesson(tx, key);
  const { state } = await loadOrdinaryQuiz(
    tx,
    request,
    deps.shippedKinds ?? SHIPPED_CHECK_KINDS,
    deps.log,
  );
  const { emptied, answer } = decideQuizRestart(quiz, check, state, body.attemptId, randomUUID());
  if (emptied !== null) await updateOpenQuizAttempt(tx, key, check.id, emptied);
  return answer;
}

export function createQuizRestart(deps: QuizDeps): RestartQuiz {
  return async (readSession, courseId, lessonId, body) => {
    try {
      const opened = await openQuizRequest(
        deps,
        QuizRestartBody,
        readSession,
        courseId,
        lessonId,
        body,
      );
      if (opened.kind !== "ready") return opened;
      const { request } = opened;
      if (quizModeOf(request.quiz.questions.length) !== "ordinary") return { kind: "invalid" };
      return await deps.db().transaction((tx) => restartInTransaction(tx, request, deps), {
        isolationLevel: "read committed",
      });
    } catch (error: unknown) {
      deps.log(`web: quiz restart failed ${checkFailureFields(error)}`);
      return { kind: "failed" };
    }
  };
}
