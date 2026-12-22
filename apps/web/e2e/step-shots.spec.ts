import path from "node:path";
import { type QuizFile, requiredCorrect } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  openCourseLabel,
  quizNextLabel,
  quizPassedTitle,
  quizQuestionHeading,
  quizRetryLabel,
  quizScoreLine,
  quizSendLabel,
  stepNextLabel,
  taskBlockLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { REPO_COURSE_ROOT, repoCourses } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { storeTheme } from "./theme";

// Screenshots of the lesson step pages for the design conformance check of #531
// (design/pages/lesson-quiz), written to
// <E2E_DESIGN_SHOTS_DIR>/<page>/app-<state>-<width>-light.png beside the prototype's proto-* shots:
// the quiz step's question, failed and review states on lesson 01, the exam screen of mock exam A
// and the course's last step (mock exam B's quiz, "Открыть курс"). Full-page shots: the step pages
// scroll as a document. Not shot: the quiz load error, which needs an unreadable quiz. Each test
// signs up a fresh user, because the states send answers, so it runs only on a disposable stack.
// The theory and practice states join in later commits of #531.

class NoShotsDirError extends Error {
  constructor() {
    super("E2E_DESIGN_SHOTS_DIR is not an absolute path");
    this.name = "NoShotsDirError";
  }
}

const shotsVariable = process.env.E2E_DESIGN_SHOTS_DIR;
const shotsDir =
  shotsVariable !== undefined && path.isAbsolute(shotsVariable) ? shotsVariable : undefined;
test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.skip(shotsDir === undefined, "needs an absolute directory: E2E_DESIGN_SHOTS_DIR=<dir>");

interface ShotLesson {
  courseId: string;
  lessonId: string;
  quiz: QuizFile;
  required: number;
}

async function shotLesson(courseId: string, lessonId: string): Promise<ShotLesson> {
  const course = (await repoCourses()).find((candidate) => candidate.id === courseId);
  const found = course === undefined ? undefined : findLesson(course, lessonId);
  const check = found?.node.lesson.checks.find((candidate) => candidate.kind === "quiz");
  if (found === undefined || check?.kind !== "quiz") {
    throw new Error(`${courseId} has no visible quiz lesson ${lessonId}`);
  }
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  return {
    courseId,
    lessonId,
    quiz,
    required: requiredCorrect(check.passScore, quiz.questions.length),
  };
}

const [firstCourse] = await repoCourses();
if (firstCourse === undefined) throw new Error("course/ holds no course");
const intro = await shotLesson(firstCourse.id, "intro-models-effort");
const mockExamA = await shotLesson("seven-twenty", "ccd-mock-exam-a");
const mockExamB = await shotLesson("seven-twenty", "ccd-mock-exam-b");

const WIDTHS = [375, 1280] as const;
const SHOT_HEIGHT = 800;
// acceptance.md `failed`: "Верно 4 из 6", so questions 1 and 2 are answered wrong.
const FAILED_WRONG = new Set([1, 2]);

function heading(page: Page, lesson: ShotLesson, number: number): Locator {
  return page.getByRole("heading", {
    level: 3,
    name: quizQuestionHeading(number, lesson.quiz.questions.length),
  });
}

function footerButton(page: Page, name: string): Locator {
  return page.locator(".quiz-footer").getByRole("button", { name });
}

/** Chooses `optionId` on the question shown, question `number` (1-based). */
async function choose(
  page: Page,
  lesson: ShotLesson,
  number: number,
  optionId: string,
): Promise<void> {
  const item = lesson.quiz.questions[number - 1];
  if (item === undefined) throw new Error(`${lesson.lessonId} has no question ${number}`);
  const role = item.type === "multiple" ? "checkbox" : "radio";
  const index = item.options.findIndex((option) => option.id === optionId);
  await page.locator(".question-card").getByRole(role).nth(index).click();
}

/** Answers every question with `pick`, pressing "Следующий вопрос" after each but the last. */
async function answerAll(
  page: Page,
  lesson: ShotLesson,
  pick: (number: number) => string[],
): Promise<void> {
  const total = lesson.quiz.questions.length;
  for (let number = 1; number <= total; number += 1) {
    await expect(heading(page, lesson, number)).toBeVisible();
    for (const optionId of pick(number)) await choose(page, lesson, number, optionId);
    if (number < total) await footerButton(page, quizNextLabel).click();
  }
}

function rightPick(lesson: ShotLesson, number: number): string[] {
  return [...(lesson.quiz.questions[number - 1]?.correct ?? [])];
}

function wrongPick(lesson: ShotLesson, number: number): string[] {
  const item = lesson.quiz.questions[number - 1];
  const wrong = item?.options.find((option) => !item.correct.includes(option.id));
  if (wrong === undefined)
    throw new Error(`${lesson.lessonId} question ${number} has no wrong option`);
  return [wrong.id];
}

async function openQuizStep(page: Page, lesson: ShotLesson): Promise<void> {
  await page.goto(lessonStepPath(lesson.courseId, lesson.lessonId, "quiz"));
  await waitForHydration(footerButton(page, quizNextLabel), "quiz step hydrated before the shots");
}

/**
 * Presses "Отправить ответы" from the keyboard and waits for `until`. A keyboard press makes the
 * focus move to the result block match `:focus-visible`, so the shot shows its inset ring as the
 * prototype's do.
 */
async function sendAndWait(page: Page, until: Locator): Promise<void> {
  await page.getByRole("button", { name: quizSendLabel }).focus();
  await page.keyboard.press("Enter");
  await expect(until).toBeFocused();
}

for (const width of WIDTHS) {
  test(`step-shots ${width} light: writes the quiz step states and the last step`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const write = async (page: Page, state: string): Promise<void> => {
      if (shotsDir === undefined) throw new NoShotsDirError();
      await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
      await page.screenshot({
        path: path.join(shotsDir, "lesson-quiz", `app-${state}-${width}-light.png`),
        fullPage: true,
      });
    };
    const run = (steps: (page: Page) => Promise<void>): Promise<void> =>
      withFreshUser(browser, width, steps);

    await run(async (page) => {
      await openQuizStep(page, intro);
      await expect(page.getByRole("heading", { level: 2, name: taskBlockLabel })).toHaveCount(0);
      await write(page, "question");

      const total = intro.quiz.questions.length;
      await answerAll(page, intro, (number) =>
        FAILED_WRONG.has(number) ? wrongPick(intro, number) : rightPick(intro, number),
      );
      const result = page.getByRole("group", {
        name: quizScoreLine(total - FAILED_WRONG.size, total, intro.required),
      });
      await sendAndWait(page, result);
      await expect(result.getByRole("button", { name: quizRetryLabel })).toBeVisible();
      await write(page, "failed");
    });

    await run(async (page) => {
      await openQuizStep(page, intro);
      await answerAll(page, intro, (number) =>
        number === 1 ? wrongPick(intro, number) : rightPick(intro, number),
      );
      await sendAndWait(page, page.getByRole("group", { name: quizPassedTitle }));
      await write(page, "review");
    });

    await run(async (page) => {
      await openQuizStep(page, mockExamA);
      await expect(
        page.getByRole("heading", { level: 2, name: taskBlockLabel }).getByRole("button"),
      ).toHaveAttribute("aria-expanded", "true");
      await write(page, "exam");
    });

    await run(async (page) => {
      await openQuizStep(page, mockExamB);
      await expect(page.getByRole("link", { name: openCourseLabel }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: stepNextLabel, exact: true })).toHaveCount(0);
      await write(page, "last-step");
    });
  });
}

async function withFreshUser(
  browser: Browser,
  width: number,
  steps: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height: SHOT_HEIGHT },
    storageState: { cookies: [], origins: [] },
  });
  try {
    // The app reads the stored choice, never the context's colorScheme (e2e/theme.ts); D1 keeps the shots light.
    await storeTheme(context, "light");
    const page = await context.newPage();
    const address = await useOwnBucket(page);
    trackLoadFailures(page);
    await createConfirmedUser(page, address);
    await steps(page);
  } finally {
    await context.close();
  }
}
