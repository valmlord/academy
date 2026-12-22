import { users } from "@academy/db";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { eq } from "drizzle-orm";
import { readCourseById } from "../lib/course/courses";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { createQuizSend, type QuizSendResult } from "../lib/quiz/send";
import type { SessionData } from "../lib/session-reader";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourse } from "./course";
import { withDatabase } from "./fixtures";

// A fresh user's first quiz send, through the app's own send on the server path rather than the quiz UI: no exam
// screen is clicked, and the send's rules, record and lesson outcome are the ones a learner's send runs. A pass opens
// the lesson's practice step (ADR-0015). It writes to the stack's database (DATABASE_URL), so only on a disposable
// stack.

/** The first send of a fresh user did not come back with the view the caller sent it for. */
export class QuizSendOutcomeError extends Error {
  constructor(
    readonly lessonId: string,
    readonly expected: string,
    readonly result: string,
  ) {
    super(`the first quiz send of lesson ${lessonId} should be ${expected}, got ${result}`);
    this.name = "QuizSendOutcomeError";
  }
}

/** The course or the database lacks what a send needs: the visible lesson, a wrong option or the user. */
export class QuizPassSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizPassSetupError";
  }
}

// A session ends far beyond any test; the send reads only the user.
const SESSION_LIFETIME_MS = 60 * 60 * 1000;

function describeResult(result: QuizSendResult): string {
  if (result.kind === "answered" || result.kind === "refused") {
    return `${result.kind} with a ${result.view.state} view`;
  }
  return result.kind;
}

type Pick = (question: QuizFile["questions"][number]) => string[];

function wrongPick(question: QuizFile["questions"][number]): string[] {
  const wrong = question.options.find((option) => !question.correct.includes(option.id));
  if (wrong === undefined)
    throw new QuizPassSetupError(`question ${question.id} has no wrong option`);
  return [wrong.id];
}

/**
 * Sends attempt 1 of the lesson's quiz with each question's correct options as the user `email`, which must not have
 * sent this quiz yet. Returns only when the send answered with a passed view.
 */
export async function passQuiz(email: string, lesson: RepoLesson): Promise<void> {
  const result = await sendFirstAttempt(email, lesson, (question) => [...question.correct]);
  if (result.kind !== "answered" || result.view.state !== "passed") {
    throw new QuizSendOutcomeError(lesson.view.id, "answered and passed", describeResult(result));
  }
}

/**
 * Sends attempt 1 with a wrong option for every question as the user `email`, which must not have sent this quiz yet.
 * Returns only when the send answered and the quiz is still open.
 */
export async function failQuizOnce(email: string, lesson: RepoLesson): Promise<void> {
  const result = await sendFirstAttempt(email, lesson, wrongPick);
  if (result.kind !== "answered" || result.view.state !== "open") {
    throw new QuizSendOutcomeError(
      lesson.view.id,
      "answered and still open",
      describeResult(result),
    );
  }
}

async function sendFirstAttempt(
  email: string,
  lesson: RepoLesson,
  pick: Pick,
): Promise<QuizSendResult> {
  const found = findLesson(await repoCourse(), lesson.view.id);
  if (found === undefined) throw new QuizPassSetupError(`lesson ${lesson.view.id} is not visible`);
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  const answers = Object.fromEntries(
    quiz.questions.map((question) => [question.id, pick(question)]),
  );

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
    const send = createQuizSend({
      getCourseById: (courseId) =>
        readCourseById({ fs: nodeCourseFs, root: () => REPO_COURSE_ROOT }, courseId),
      getQuizFile: (lessonDir) => readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, lessonDir),
      db: () => db,
      log: (line) => console.error(line),
    });
    return send(async () => session, lesson.view.courseId, lesson.view.id, {
      attemptNumber: 1,
      answers,
    });
  });
}
