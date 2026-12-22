import { checkFailureFields } from "../check-run/reads";
import { loadLessonFacts } from "../progress/facts";
import { evaluateLesson } from "../progress/rules";
import { SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { isServiceUserId, type ReadSession } from "../workspace/environment";
import { readNewestQuizRecord } from "./record";
import { findQuizTarget, QuizCheckNotEvaluatedError, type QuizSendDeps } from "./send";
import { type QuizViewData, quizViewData } from "./view-data";

// The quiz as the lesson page shows it on load (#36 design 6.0): the quiz file, the quiz check's state and
// the newest record, so a reload shows the last answers selected. Reads only, so no lesson lock.

export type QuizReadResult = { kind: "view"; view: QuizViewData } | { kind: "failed" };

export type ReadQuizView = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
) => Promise<QuizReadResult>;

export function createQuizRead(deps: QuizSendDeps): ReadQuizView {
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
      const view = await deps.db().transaction(async (tx) => {
        const facts = await loadLessonFacts(tx, key);
        const evaluation = evaluateLesson({
          checks: target.lesson.checks,
          shippedKinds,
          // Only feeds derivedOutcome, which the view does not read.
          hasProgressRow: true,
          ...facts,
        });
        const progress = evaluation.checks.find((candidate) => candidate.checkId === check.id);
        if (progress === undefined) throw new QuizCheckNotEvaluatedError(check.id);
        return quizViewData(quiz, check, progress, await readNewestQuizRecord(tx, key, check.id));
      });
      return { kind: "view", view };
    } catch (error: unknown) {
      deps.log(`web: quiz read failed ${checkFailureFields(error)}`);
      return { kind: "failed" };
    }
  };
}
