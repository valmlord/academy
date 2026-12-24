import { randomUUID } from "node:crypto";
import { checkFailureFields } from "../check-run/reads";
import { SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { isServiceUserId, type ReadSession } from "../workspace/environment";
import { quizModeOf } from "./mode";
import { type OrdinaryQuizViewData, ordinaryQuizViewData } from "./ordinary-view-data";
import { readNewestQuizRecord } from "./record";
import { evaluateQuiz, findQuizTarget, loadOrdinaryQuiz, type QuizDeps } from "./request";
import { type QuizViewData, quizViewData } from "./view-data";

// The quiz as the lesson page shows it on load (#36 design 6.0): the quiz file, the quiz check's state and
// the newest record; for an ordinary quiz the open attempt too. Reads only, so no lesson lock.

/** The mode follows the question count (mode.ts), so the browser never decides it. */
export type LessonQuizData =
  | { mode: "exam"; view: QuizViewData }
  | { mode: "ordinary"; view: OrdinaryQuizViewData };

export type QuizReadResult = { kind: "view"; quiz: LessonQuizData } | { kind: "failed" };

export type ReadQuizView = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
) => Promise<QuizReadResult>;

// One snapshot for every statement: a finish between two of them would otherwise show an attempt as neither
// open nor finished.
const QUIZ_READ_SNAPSHOT = {
  isolationLevel: "repeatable read",
  accessMode: "read only",
} as const;

export function createQuizRead(deps: QuizDeps): ReadQuizView {
  const shippedKinds = deps.shippedKinds ?? SHIPPED_CHECK_KINDS;
  return async (readSession, courseId, lessonId) => {
    try {
      const session = await readSession();
      // The page has already required a session; a missing one here is a failed read, not a sign-in.
      if (session === null || !isServiceUserId(session.user.id)) return { kind: "failed" };
      const found = await findQuizTarget(deps.getCourseById, session.user.id, courseId, lessonId);
      if (found === null) return { kind: "failed" };
      const { target, check, lessonDir } = found;
      const quiz = await deps.getQuizFile(lessonDir);
      const key = { userId: target.userId, courseId: target.courseId, lessonId: target.lesson.id };
      const request = { target, check, key };
      const read = await deps.db().transaction(async (tx): Promise<LessonQuizData> => {
        if (quizModeOf(quiz.questions.length) === "ordinary") {
          const { state } = await loadOrdinaryQuiz(tx, request, shippedKinds, deps.log);
          return { mode: "ordinary", view: ordinaryQuizViewData(quiz, check, state, randomUUID()) };
        }
        const { progress } = await evaluateQuiz(tx, request, shippedKinds);
        const record = await readNewestQuizRecord(tx, key, check.id);
        return { mode: "exam", view: quizViewData(quiz, check, progress, record) };
      }, QUIZ_READ_SNAPSHOT);
      return { kind: "view", quiz: read };
    } catch (error: unknown) {
      deps.log(`web: quiz read failed ${checkFailureFields(error)}`);
      return { kind: "failed" };
    }
  };
}
