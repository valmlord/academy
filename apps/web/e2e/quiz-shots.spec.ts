import path from "node:path";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  quizAnswerAndExplanationLabel,
  quizFlagLabel,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedTitle,
  quizQuestionHeading,
  quizReviewAllLabel,
  quizSendLabel,
  quizSummaryHeading,
  quizToSummaryLabel,
  takeQuizLabel,
  theoryTabLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { lessonPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { REPO_COURSE_ROOT, repoCourses } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { storeTheme } from "./theme";

// Screenshots of the quiz for the design conformance check of #521 (design section 11): ten states per width
// and theme (60 shots), written to <E2E_DESIGN_SHOTS_DIR>/quiz/app-<state>-<width>-<theme>.png beside the
// prototype's proto-* shots. Eight are one viewport tall; passed-cards and review-all-cards grow the viewport until
// the lesson pane holds the whole review, so every review card shows whole. The main e2e run runs these tests too;
// a file of its own only keeps them out of the design-shots run's stats. Each test signs up a fresh user, because
// the states send answers, so it runs only on a disposable stack.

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
}

async function shotLesson(courseId: string, lessonId: string): Promise<ShotLesson> {
  const course = (await repoCourses()).find((candidate) => candidate.id === courseId);
  const found = course === undefined ? undefined : findLesson(course, lessonId);
  if (found === undefined) throw new Error(`${courseId} has no visible lesson ${lessonId}`);
  return {
    courseId,
    lessonId,
    quiz: await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir),
  };
}

const [firstCourse] = await repoCourses();
if (firstCourse === undefined) throw new Error("course/ holds no course");
const intro = await shotLesson(firstCourse.id, "intro-models-effort");
const mockExam = await shotLesson("seven-twenty", "ccd-mock-exam-a");

const WIDTHS = [375, 1280, 1440] as const;
const THEMES = ["light", "dark"] as const;
const SHOT_HEIGHT = 800;
// Mock exam A: question 13 is opened from the navigator with 7 and 13 flagged (design section 11).
const EXAM_FLAGGED = [7, 13] as const;

type Theme = (typeof THEMES)[number];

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

/** Answers questions `from`..`to` (1-based) with `pick`, pressing "Далее" or "К отправке" after each. */
async function answerRange(
  page: Page,
  lesson: ShotLesson,
  pick: (number: number) => string[],
  from: number,
  to: number,
): Promise<void> {
  const total = lesson.quiz.questions.length;
  for (let number = from; number <= to; number += 1) {
    await expect(heading(page, lesson, number)).toBeVisible();
    for (const optionId of pick(number)) await choose(page, lesson, number, optionId);
    await footerButton(page, number === total ? quizToSummaryLabel : quizNextLabel).click();
  }
}

function rightPick(lesson: ShotLesson): (number: number) => string[] {
  return (number) => [...(lesson.quiz.questions[number - 1]?.correct ?? [])];
}

function wrongPick(lesson: ShotLesson): (number: number) => string[] {
  return (number) => {
    const item = lesson.quiz.questions[number - 1];
    const wrong = item?.options.find((option) => !item.correct.includes(option.id));
    if (wrong === undefined)
      throw new Error(`${lesson.lessonId} question ${number} has no wrong option`);
    return [wrong.id];
  };
}

/** Right answers except question 1, so a pass carries one wrong question. */
function oneWrongPick(lesson: ShotLesson): (number: number) => string[] {
  return (number) => (number === 1 ? wrongPick(lesson)(1) : rightPick(lesson)(number));
}

async function openLesson(page: Page, lesson: ShotLesson, tab: string): Promise<void> {
  await page.goto(`${lessonPath(lesson.courseId, lesson.lessonId)}?tab=${tab}`);
}

async function openQuiz(page: Page, lesson: ShotLesson): Promise<void> {
  await openLesson(page, lesson, "quiz");
  await waitForHydration(footerButton(page, quizNextLabel), "quiz hydrated before the shots");
}

/** The navigator's button for question `number` (1-based); its name changes with the answer and the flag. */
function navigatorItem(page: Page, number: number): Locator {
  // Exact: the blocked send's error summary is a group whose name contains the navigator title as a substring.
  return page
    .getByRole("group", { name: quizNavigatorTitle, exact: true })
    .getByRole("button")
    .nth(number - 1);
}

/** The lesson pane's own scroller: the page itself never scrolls, so a full-page shot is one viewport tall. */
function lessonScrollArea(page: Page): Locator {
  return page.locator('[data-pane="lesson"] > [data-slot="scroll-area"]');
}

/** Grows the viewport by what the lesson pane hides until the pane holds all of its content. */
async function growToLessonPane(page: Page, width: number): Promise<void> {
  await expect
    .poll(async () => {
      const hidden = await lessonScrollArea(page).evaluate(
        (area) => area.scrollHeight - area.clientHeight,
      );
      const height = page.viewportSize()?.height ?? SHOT_HEIGHT;
      if (hidden > 0) await page.setViewportSize({ width, height: height + hidden });
      return hidden;
    }, "the lesson pane holds its whole content")
    .toBeLessThanOrEqual(0);
}

/**
 * Presses "Отправить ответы" from the keyboard and waits for `until`. A keyboard press makes the focus move to the
 * error summary or the result block match `:focus-visible`, so the shot shows its inset ring as the prototype's do.
 */
async function sendAndWait(page: Page, until: Locator): Promise<void> {
  await page.getByRole("button", { name: quizSendLabel }).focus();
  await page.keyboard.press("Enter");
  await expect(until).toBeVisible();
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`quiz-shots ${width} ${theme}: writes the ten quiz states`, async ({ browser }) => {
      test.setTimeout(240_000);
      const write = async (page: Page, state: string): Promise<void> => {
        if (shotsDir === undefined) throw new NoShotsDirError();
        // The dark scheme must reach <html> as the `dark` class, or a dark shot would show the light theme.
        if (theme === "dark") await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
        else await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
        await page.screenshot({
          path: path.join(shotsDir, "quiz", `app-${state}-${width}-${theme}.png`),
          fullPage: true,
        });
      };
      /** Writes `state` with the whole lesson pane in view, then returns to the 800px viewport. */
      const writeWhole = async (page: Page, state: string): Promise<void> => {
        await growToLessonPane(page, width);
        await write(page, state);
        await page.setViewportSize({ width, height: SHOT_HEIGHT });
      };
      const run = (steps: (page: Page) => Promise<void>): Promise<void> =>
        withFreshUser(browser, width, theme, steps);

      await run(async (page) => {
        await openQuiz(page, intro);
        await write(page, "question");

        await answerRange(page, intro, rightPick(intro), 1, 3);
        await navigatorItem(page, 2).click();
        await page.getByRole("button", { name: quizFlagLabel }).click();
        await navigatorItem(page, 4).click();
        await expect(heading(page, intro, 4)).toBeFocused();
        await write(page, "partial-flagged");
      });

      await run(async (page) => {
        await openQuiz(page, intro);
        await answerRange(page, intro, rightPick(intro), 1, 1);
        await navigatorItem(page, intro.quiz.questions.length).click();
        await footerButton(page, quizToSummaryLabel).click();
        await sendAndWait(page, page.getByRole("heading", { name: quizSummaryHeading }));
        await expect(page.locator('[data-quiz-focus="error-summary"]')).toBeFocused();
        await write(page, "blocked");

        await navigatorItem(page, 1).click();
        await answerRange(page, intro, wrongPick(intro), 1, intro.quiz.questions.length);
        await sendAndWait(page, page.locator('[data-quiz-focus="result"]'));
        await expect(page.locator('[data-quiz-focus="result"]')).toBeFocused();
        await write(page, "failed");
      });

      await run(async (page) => {
        await openQuiz(page, intro);
        await answerRange(page, intro, oneWrongPick(intro), 1, intro.quiz.questions.length);
        await sendAndWait(page, page.getByRole("group", { name: quizPassedTitle }));
        await expect(page.getByRole("group", { name: quizPassedTitle })).toBeFocused();
        await write(page, "passed");
        // Question 1 is the one wrong answer: its card shows the options and the explanation.
        await expect(page.locator('.question-card[data-correct="false"]')).toHaveCount(1);
        await writeWhole(page, "passed-cards");

        await page
          .getByRole("radio", { name: quizReviewAllLabel(intro.quiz.questions.length) })
          .click();
        await write(page, "review-all");
        await expect(
          page
            .locator('.question-card[data-correct="true"]')
            .first()
            .getByRole("button", { name: quizAnswerAndExplanationLabel }),
        ).toHaveAttribute("aria-expanded", "false");
        await writeWhole(page, "review-all-cards");
      });

      await run(async (page) => {
        await openLesson(page, mockExam, "theory");
        const takeQuiz = page.getByRole("button", { name: takeQuizLabel });
        await waitForHydration(takeQuiz, "quiz-only lesson hydrated before the shot");
        await expect(page.getByRole("tab", { name: theoryTabLabel })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await write(page, "quiz-only-theory");

        await takeQuiz.click();
        await expect(heading(page, mockExam, 1)).toBeVisible();
        for (const number of EXAM_FLAGGED) {
          await navigatorItem(page, number).click();
          await expect(heading(page, mockExam, number)).toBeFocused();
          await page.getByRole("button", { name: quizFlagLabel }).click();
        }
        await write(page, "exam");
      });
    });
  }
}

async function withFreshUser(
  browser: Browser,
  width: number,
  theme: Theme,
  steps: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height: SHOT_HEIGHT },
    storageState: { cookies: [], origins: [] },
  });
  try {
    await storeTheme(context, theme);
    const page = await context.newPage();
    const address = await useOwnBucket(page);
    trackLoadFailures(page);
    await createConfirmedUser(page, address);
    await steps(page);
  } finally {
    await context.close();
  }
}
