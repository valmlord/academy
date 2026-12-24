import { randomUUID } from "node:crypto";
import { users } from "@academy/db";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { eq } from "drizzle-orm";
import { readCourseById } from "../lib/course/courses";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { createQuestionCheck, type QuestionCheckResult } from "../lib/quiz/check-question";
import type { QuizDeps } from "../lib/quiz/request";
import { createQuizSend } from "../lib/quiz/send";
import type { QuizViewData } from "../lib/quiz/view-data";
import type { SessionData } from "../lib/session-reader";
import type { ReadSession } from "../lib/workspace/environment";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourses } from "./course";
import { withDatabase } from "./fixtures";
import { type OptionPick, rightPick, wrongPick } from "./ordinary-quiz-page";

// Quiz attempts through the app's own server functions rather than the quiz UI: the rules, the records and the
// lesson outcome are the ones a learner's answers run. An ordinary quiz is checked question by question, an exam is
// sent whole. It writes to the stack's database (DATABASE_URL), so only on a disposable stack.

/** An attempt did not end the way the caller made it for. */
export class QuizOutcomeError extends Error {
  constructor(
    readonly lessonId: string,
    readonly expected: string,
    readonly result: string,
  ) {
    super(`the quiz of lesson ${lessonId} should be ${expected}, got ${result}`);
    this.name = "QuizOutcomeError";
  }
}

/** The course or the database lacks what an attempt needs: the visible lesson, a question or the user. */
export class QuizPassSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizPassSetupError";
  }
}

export interface QuizLessonRef {
  courseId: string;
  lessonId: string;
}

// A session ends far beyond any test; the server functions read only the user.
const SESSION_LIFETIME_MS = 60 * 60 * 1000;

/**
 * Passes the lesson's ordinary quiz in one new attempt of the user `email`, who must have none open. Returns only when
 * the last answer finished it as passed.
 */
export async function passQuiz(email: string, lesson: RepoLesson): Promise<void> {
  await finishOrdinaryQuiz(email, lesson, rightPick, true);
}

/**
 * Fails the lesson's ordinary quiz in one new attempt of the user `email`, who must have none open: a wrong option for
 * every question. It may be called again for the next failed attempt.
 */
export async function failQuizOnce(email: string, lesson: RepoLesson): Promise<void> {
  await finishOrdinaryQuiz(email, lesson, wrongPick, false);
}

/** Checks only question 1, right, in a new attempt: what another tab of the same learner would leave behind. */
export async function checkFirstQuestion(email: string, lesson: RepoLesson): Promise<void> {
  const ref = refOf(lesson);
  await withQuizUser(email, ref, async ({ quiz, deps, readSession }) => {
    const [question] = quiz.questions;
    if (question === undefined) throw new QuizPassSetupError(`${ref.lessonId} has no question 1`);
    const result = await createQuestionCheck(deps)(readSession, ref.courseId, ref.lessonId, {
      attemptId: randomUUID(),
      questionId: question.id,
      optionIds: rightPick(question, 0),
    });
    if (result.kind !== "answered") {
      throw new QuizOutcomeError(ref.lessonId, "answered on question 1", describeCheck(result));
    }
  });
}

/** Sends a whole exam as attempt `attemptNumber` with `pick` for every question; returns the state it is then in. */
export async function sendExam(
  email: string,
  ref: QuizLessonRef,
  attemptNumber: number,
  pick: OptionPick,
): Promise<QuizViewData["state"]> {
  return withQuizUser(email, ref, async ({ quiz, deps, readSession }) => {
    const answers = Object.fromEntries(
      quiz.questions.map((question, index) => [question.id, pick(question, index)]),
    );
    const result = await createQuizSend(deps)(readSession, ref.courseId, ref.lessonId, {
      attemptNumber,
      answers,
    });
    if (result.kind !== "answered") {
      throw new QuizOutcomeError(ref.lessonId, `answered on send ${attemptNumber}`, result.kind);
    }
    return result.view.state;
  });
}

function refOf(lesson: RepoLesson): QuizLessonRef {
  return { courseId: lesson.view.courseId, lessonId: lesson.view.id };
}

function describeCheck(result: QuestionCheckResult): string {
  if (result.kind === "refused") return `refused: ${result.reason}`;
  if (result.kind !== "answered") return result.kind;
  const { result: finished } = result.view;
  if (finished === null) return "answered with no result yet";
  return `answered with a ${finished.isPassed ? "passed" : "failed"} result`;
}

async function finishOrdinaryQuiz(
  email: string,
  lesson: RepoLesson,
  pick: OptionPick,
  isPassExpected: boolean,
): Promise<void> {
  const ref = refOf(lesson);
  await withQuizUser(email, ref, async ({ quiz, deps, readSession }) => {
    const check = createQuestionCheck(deps);
    const attemptId = randomUUID();
    let last: QuestionCheckResult | null = null;
    for (const [index, question] of quiz.questions.entries()) {
      last = await check(readSession, ref.courseId, ref.lessonId, {
        attemptId,
        questionId: question.id,
        optionIds: pick(question, index),
      });
      if (last.kind !== "answered") break;
    }
    if (last?.kind !== "answered" || last.view.result?.isPassed !== isPassExpected) {
      throw new QuizOutcomeError(
        ref.lessonId,
        isPassExpected ? "finished and passed" : "finished and failed",
        last === null ? "no question" : describeCheck(last),
      );
    }
  });
}

interface QuizUser {
  quiz: QuizFile;
  deps: QuizDeps;
  readSession: ReadSession;
}

async function withQuizUser<T>(
  email: string,
  { courseId, lessonId }: QuizLessonRef,
  run: (context: QuizUser) => Promise<T>,
): Promise<T> {
  const course = (await repoCourses()).find((candidate) => candidate.id === courseId);
  const found = course === undefined ? undefined : findLesson(course, lessonId);
  if (found === undefined) {
    throw new QuizPassSetupError(`lesson ${lessonId} of course ${courseId} is not visible`);
  }
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  return withDatabase(async (db) => {
    const [user] = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.email, email));
    if (user === undefined) throw new QuizPassSetupError(`no user has the address ${email}`);
    const session: SessionData = {
      user,
      session: { expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS) },
    };
    const deps: QuizDeps = {
      getCourseById: (id) => readCourseById({ fs: nodeCourseFs, root: () => REPO_COURSE_ROOT }, id),
      getQuizFile: (lessonDir) => readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, lessonDir),
      db: () => db,
      log: (line) => console.error(line),
    };
    return run({ quiz, deps, readSession: async () => session });
  });
}
