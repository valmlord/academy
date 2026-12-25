import { checkClosures, lessonProgress, users } from "@academy/db";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { requiredCorrect } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import {
  environmentRegionHeading,
  lessonPassedMark,
  moduleNavigationLabel,
  quizNavItemLabel,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedMark,
  quizPassedResultLine,
  quizPreviousLabel,
  quizQuestionHeading,
  quizRetryLabel,
  quizReviewSwitchLabel,
  quizReviewWrongLabel,
  quizScoreLine,
  stepLinkLabels,
  stepNextLabel,
  taskBlockLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import type { QuizCheck } from "../lib/quiz/grade";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { ACTION_TIMEOUT_MS } from "./check-run-page";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourse, repoCourses, repoLessons } from "./course";
import {
  createConfirmedUser,
  type TestUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";
import { FragmentScanner, forbiddenFragments, fragmentsOf } from "./leak-fragments";
import { dialogStepLink, openRailModuleDialog, railModuleRow } from "./module-dialog";
import {
  answerQuiz,
  checkButton,
  checkQuestion,
  optionControls,
  ordinaryHeading,
  pressAsSecondClick,
  restartButton,
  rightPick,
  wrongPick,
} from "./ordinary-quiz-page";
import { failQuizOnce } from "./quiz-pass";
import { storePassedRun } from "./stored-run";

// Quiz checks in the browser: the PQ tests (#782) on the quiz step of the course's first quiz lesson, an
// ordinary quiz checked question by question; Q7 on the exam screen of a mock exam and Q8 on the quiz step
// of a quiz-only lesson of seven-twenty (#521 design 11, #531, #563). Each test signs up a fresh user,
// because a checked quiz writes progress that the seeded user's other specs must never see (leak.spec.ts
// reads its pages). Creates users in the stack's database, so only on a disposable stack. The design shots
// are step-shots.spec.ts. CI requires every PQ test by its title prefix (.github/workflows/ci.yml).

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });

const LESSON_ID = "intro-models-effort";

interface QuizLesson {
  courseId: string;
  quiz: QuizFile;
  check: QuizCheck;
  required: number;
}

async function quizLesson(): Promise<QuizLesson> {
  const course = await repoCourse();
  const found = findLesson(course, LESSON_ID);
  const check = found?.node.lesson.checks.find((candidate) => candidate.kind === "quiz");
  if (found === undefined || check?.kind !== "quiz") {
    throw new Error(`lesson ${LESSON_ID} has no visible quiz check`);
  }
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  return {
    courseId: course.id,
    quiz,
    check,
    required: requiredCorrect(check.passScore, quiz.questions.length),
  };
}

const lesson = await quizLesson();
// Only the explanation fragments the leak guard forbids: a fragment the learner also sees elsewhere (this
// lesson's theory.md repeats one) is allowed on the page before a send.
const { fragments: forbidden } = await forbiddenFragments();
const forbiddenSet = new Set(forbidden);
const repoLesson = await readRepoLesson();

async function readRepoLesson(): Promise<RepoLesson> {
  const found = (await repoLessons()).find((candidate) => candidate.view.id === LESSON_ID);
  if (found === undefined) throw new Error(`no visible lesson ${LESSON_ID}`);
  return found;
}

/** The forbidden explanation fragments of the questions `indexes` (0-based), which must each have some. */
function explanationsOf(indexes: readonly number[]): FragmentScanner {
  const fragments = indexes.flatMap((index) => {
    const own = fragmentsOf(lesson.quiz.questions[index]?.explanation ?? "").filter((fragment) =>
      forbiddenSet.has(fragment),
    );
    if (own.length === 0) {
      throw new Error(
        `question ${index + 1} of ${LESSON_ID} has no forbidden fragment to scan for`,
      );
    }
    return own;
  });
  return new FragmentScanner(fragments);
}

const QUIZ_PATH = lessonStepPath(lesson.courseId, LESSON_ID, "quiz");

async function signUp(page: Page): Promise<TestUser> {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  return createConfirmedUser(page, address);
}

/** Opens the quiz step and waits until its question can be answered. */
async function openQuestion(page: Page): Promise<void> {
  await page.goto(QUIZ_PATH);
  await waitForHydration(checkButton(page), "quiz hydrated");
}

/** A button of the exam question's footer, not the navigator's. */
function footerButton(page: Page, name: string): Locator {
  return page.locator(".quiz-footer").getByRole("button", { name });
}

interface ModuleProgress {
  passed: number;
  total: number;
}

/** The "N / M" of the rail. */
function railProgress(page: Page, { passed, total }: ModuleProgress): Locator {
  return page
    .getByRole("navigation", { name: moduleNavigationLabel })
    .getByText(`${passed} / ${total}`, { exact: true });
}

async function readRailProgress(page: Page): Promise<ModuleProgress> {
  const text = await page
    .getByRole("navigation", { name: moduleNavigationLabel })
    .getByText(/^\d+ \/ \d+$/)
    .innerText();
  const [passed, total] = text.split(" / ").map(Number);
  if (passed === undefined || total === undefined) throw new Error(`the rail reads "${text}"`);
  return { passed, total };
}

/** The rail after the lesson completed. It follows a background refresh, hence the action budget (#608). */
async function expectLessonCompletedInRail(page: Page, before: ModuleProgress): Promise<void> {
  await expect(railModuleRow(page)).toHaveAccessibleName(
    `${moduleNavigationLabel} ${stepLinkLabels.quiz}${lessonPassedMark}`,
    { timeout: ACTION_TIMEOUT_MS },
  );
  await expect(railProgress(page, { ...before, passed: before.passed + 1 })).toBeVisible({
    timeout: ACTION_TIMEOUT_MS,
  });
}

// The limit ordinary quizzes closed at before #782.
const OLD_LIMIT = 3;
const TOTAL = lesson.quiz.questions.length;

/** The result of an attempt with `correctCount` right answers, which holds focus when it arrives. */
function resultGroup(page: Page, correctCount: number): Locator {
  const lineOf = correctCount >= lesson.required ? quizPassedResultLine : quizScoreLine;
  return page.getByRole("group", {
    name: lineOf(correctCount, TOTAL, lesson.required),
    exact: true,
  });
}

test("PQ-pass: one wrong answer still passes, with a verdict on every question, the review after the last and the quiz passed in the module dialog", async ({
  page,
}) => {
  await signUp(page);
  await openQuestion(page);

  // The second click of a double click, sent once the verdict stands, must not skip it.
  const verdict = await checkQuestion(page, lesson.quiz, 0, wrongPick);
  await pressAsSecondClick(page, verdict);
  await expect(verdict).toBeFocused();
  await expect(ordinaryHeading(page, lesson.quiz, 0)).toBeVisible();
  await verdict.click();

  // checkQuestion inside waits for each question's own verdict on the focused button.
  await answerQuiz(page, lesson.quiz, rightPick, 1);

  await expect(resultGroup(page, TOTAL - 1)).toBeFocused();
  await expect(
    page
      .getByRole("group", { name: quizReviewSwitchLabel })
      .getByRole("radio", { name: quizReviewWrongLabel(1) }),
  ).toHaveAttribute("aria-checked", "true");
  // The wrong answer's explanation comes with the pass: the positive control of PQ-reload's scan.
  expect(explanationsOf([0]).scan(await page.content()).size).toBeGreaterThan(0);
  // The dot commits with the background refresh that follows the last check: one page render that can
  // queue behind a server action already running, so it gets the action budget (#608).
  const dialog = await openRailModuleDialog(page);
  await expect(dialogStepLink(dialog, lesson.courseId, LESSON_ID, "quiz")).toHaveAccessibleName(
    `${stepLinkLabels.quiz}${quizPassedMark}`,
    { timeout: ACTION_TIMEOUT_MS },
  );
});

const RESTART_WIDTHS = [375, 1440] as const;
for (const width of RESTART_WIDTHS) {
  const place = width === 375 ? "the rail's block in the step header" : "the rail";
  test(`PQ-restart-${width}: after a failed attempt "Пройти заново" in ${place} starts question 1, and the next attempt passes`, async ({
    browser,
  }) => {
    await freshPage(browser, width, QUIZ_PATH, async (page) => {
      await waitForHydration(checkButton(page), `${width} quiz hydrated`);
      await answerQuiz(page, lesson.quiz, wrongPick);
      await expect(resultGroup(page, 0)).toBeFocused();
      const inRail = page
        .getByRole("navigation", { name: moduleNavigationLabel })
        .getByRole("button", { name: quizRetryLabel, exact: true });
      await expect(inRail).toHaveCount(width === 375 ? 0 : 1);

      if (width === 375) {
        // The step end's link: a double click on the last button can land its second click there.
        const next = page.getByRole("link", { name: stepNextLabel, exact: true }).last();
        await pressAsSecondClick(page, next);
      }

      await restartButton(page).click();

      await expect(ordinaryHeading(page, lesson.quiz, 0)).toBeFocused();
      await pressAsSecondClick(page, restartButton(page));
      await expect(ordinaryHeading(page, lesson.quiz, 0)).toBeFocused();
      await expect(page).toHaveURL(QUIZ_PATH);
      const [firstQuestion] = lesson.quiz.questions;
      if (firstQuestion === undefined) throw new Error(`${LESSON_ID} has no question 1`);
      await expect(optionControls(page, firstQuestion, true)).toHaveCount(0);
      await answerQuiz(page, lesson.quiz, rightPick);
      await expect(resultGroup(page, TOTAL)).toBeFocused();
    });
  });
}

test("PQ-reload: a reload in the middle shows the first unchecked question, keeps the checked answers and holds no explanation not yet earned", async ({
  page,
}) => {
  const WRONG_INDEX = 1;
  // Question 1 is answered right, so its explanation is allowed in the page.
  const unearned = explanationsOf(
    lesson.quiz.questions.map((_question, index) => index).filter((index) => index > 0),
  );
  await signUp(page);
  await openQuestion(page);
  expect([...unearned.scan(await page.content())]).toEqual([]);
  await (await checkQuestion(page, lesson.quiz, 0, rightPick)).click();
  await (await checkQuestion(page, lesson.quiz, WRONG_INDEX, wrongPick)).click();

  await page.reload();

  await expect(ordinaryHeading(page, lesson.quiz, WRONG_INDEX + 1)).toBeVisible();
  expect([...unearned.scan(await page.content())]).toEqual([]);
  // The count proves the kept answers: one right and one wrong before the reload, the rest right.
  await waitForHydration(checkButton(page), "quiz hydrated after the reload");
  await answerQuiz(page, lesson.quiz, rightPick, WRONG_INDEX + 1);
  await expect(resultGroup(page, TOTAL - 1)).toBeFocused();
});

test("PQ-unlimited: three failed attempts leave the quiz open", async ({ page }) => {
  const user = await signUp(page);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await failQuizOnce(user.email, repoLesson);
  }

  await page.goto(QUIZ_PATH);

  await expect(resultGroup(page, 0)).toBeVisible();
  await waitForHydration(restartButton(page), "restart row hydrated");
  await restartButton(page).click();
  await expect(ordinaryHeading(page, lesson.quiz, 0)).toBeFocused();
  await checkQuestion(page, lesson.quiz, 0, rightPick);
});

test("PQ-order: with the practice passed first, passing the quiz completes the lesson", async ({
  page,
}) => {
  const user = await signUp(page);
  await storePassedRun(user.email, repoLesson);
  await openQuestion(page);
  const before = await readRailProgress(page);

  await answerQuiz(page, lesson.quiz, rightPick);

  await expect(resultGroup(page, TOTAL)).toBeFocused();
  await expectLessonCompletedInRail(page, before);
});

test("PQ-healed: a quiz closed by the old limit opens, passes and completes the lesson", async ({
  page,
}) => {
  const user = await signUp(page);
  for (let attempt = 1; attempt <= OLD_LIMIT; attempt += 1) {
    await failQuizOnce(user.email, repoLesson);
  }
  // Without a passed run the lesson could not complete.
  await storePassedRun(user.email, repoLesson);
  await closeQuiz(user.email);

  await page.goto(QUIZ_PATH);
  await waitForHydration(restartButton(page), "restart row hydrated");
  const before = await readRailProgress(page);
  await restartButton(page).click();
  await answerQuiz(page, lesson.quiz, rightPick);

  await expect(resultGroup(page, TOTAL)).toBeFocused();
  await expectLessonCompletedInRail(page, before);
});

/** Leaves the quiz of LESSON_ID as the code before #782 did after its last allowed failure. */
async function closeQuiz(email: string): Promise<void> {
  await withDatabase((db) =>
    db.transaction(async (tx) => {
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (user === undefined) throw new Error(`no user has the address ${email}`);
      const key = { userId: user.id, courseId: lesson.courseId, lessonId: LESSON_ID };
      await tx.insert(checkClosures).values({
        ...key,
        checkId: lesson.check.id,
        checkKind: lesson.check.kind,
        attemptLimit: OLD_LIMIT,
        failedCount: OLD_LIMIT,
      });
      const updated = await tx
        .update(lessonProgress)
        .set({ status: "not-passed" })
        .where(
          and(
            eq(lessonProgress.userId, key.userId),
            eq(lessonProgress.courseId, key.courseId),
            eq(lessonProgress.lessonId, key.lessonId),
          ),
        )
        .returning({ lessonId: lessonProgress.lessonId });
      expect(updated, "the failed attempts left one progress row to close").toHaveLength(1);
    }),
  );
}

// Q7 (AC126, A525-6): on the exam screen of a mock exam's quiz step, after "Следующий вопрос",
// "Предыдущий вопрос" and a navigator question button, each pressed with the window scrolled to the
// page end, the strip sits at the top of the window and the focused heading shows whole below it;
// the navigator stacks under the question at both widths. The control is focused without a scroll
// and pressed with the keyboard, because a Playwright click would first scroll it into view by its
// own rule and hide what the reveal did.

const STRIP_VIEWPORT_HEIGHT = 800;
const STRIP_WIDTHS = [375, 1440] as const;
const SEVEN_TWENTY_ID = "seven-twenty";
const MOCK_EXAM_ID = "ccd-mock-exam-a";
const QUIZ_ONLY_LESSON_ID = "ccd-exam-format";

/** A fresh context at `width` x 800 with a fresh confirmed user, on `url`. */
async function freshPage(
  browser: Browser,
  width: number,
  url: string,
  run: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height: STRIP_VIEWPORT_HEIGHT },
    storageState: { cookies: [], origins: [] },
  });
  try {
    const page = await context.newPage();
    const address = await useOwnBucket(page);
    trackLoadFailures(page);
    await createConfirmedUser(page, address);
    await page.goto(url);
    await run(page);
  } finally {
    await context.close();
  }
}

/** The quiz of a seven-twenty lesson with no environment, as the quiz step shows it. */
async function sevenTwentyQuiz(lessonId: string): Promise<QuizFile> {
  const course = (await repoCourses()).find((candidate) => candidate.id === SEVEN_TWENTY_ID);
  const found = course === undefined ? undefined : findLesson(course, lessonId);
  if (found === undefined || found.node.lesson.workspace !== undefined) {
    throw new Error(`${SEVEN_TWENTY_ID} has no visible quiz-only lesson ${lessonId}`);
  }
  return readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
}

interface StripPlacement {
  windowBottom: number;
  stripTop: number;
  stripBottom: number;
  headingTop: number;
  headingBottom: number;
}

async function stripPlacement(page: Page): Promise<StripPlacement | null> {
  return page.evaluate(() => {
    const strip = document.querySelector('.quiz-progress[data-sticky="true"]');
    const heading = document.activeElement;
    if (!(strip instanceof HTMLElement) || !(heading instanceof HTMLElement)) return null;
    const stripRect = strip.getBoundingClientRect();
    const headingRect = heading.getBoundingClientRect();
    return {
      windowBottom: window.innerHeight,
      stripTop: stripRect.top,
      stripBottom: stripRect.bottom,
      headingTop: headingRect.top,
      headingBottom: headingRect.bottom,
    };
  });
}

/** Scrolls the window to the page end, focuses `control` without a scroll and presses Enter. */
async function pressFromPageEnd(page: Page, control: Locator, what: string): Promise<void> {
  const scrollY = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    return window.scrollY;
  });
  expect(scrollY, `${what}: the page scrolls before the press`).toBeGreaterThan(0);
  await control.evaluate((element) => {
    if (element instanceof HTMLElement) element.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
}

async function expectHeadingBelowStrip(page: Page, heading: Locator, what: string): Promise<void> {
  await expect(heading, `${what}: the new heading is focused`).toBeFocused();
  const placement = await stripPlacement(page);
  if (placement === null) throw new Error(`${what}: no strip or focused heading`);
  expect(
    Math.abs(placement.stripTop),
    `${what}: the strip sits at the top of the window`,
  ).toBeLessThanOrEqual(1);
  expect(
    placement.headingTop,
    `${what}: the heading starts below the strip`,
  ).toBeGreaterThanOrEqual(placement.stripBottom);
  expect(
    placement.headingBottom,
    `${what}: the heading ends inside the window`,
  ).toBeLessThanOrEqual(placement.windowBottom);
}

const mockExam = await sevenTwentyQuiz(MOCK_EXAM_ID);

for (const width of STRIP_WIDTHS) {
  test(`Q7-${width}: a view change from the page end shows the strip at the top and the heading below it, the navigator stacked`, async ({
    browser,
  }) => {
    const total = mockExam.questions.length;
    const examHeading = (page: Page, index: number): Locator =>
      page.getByRole("heading", { level: 3, name: quizQuestionHeading(index + 1, total) });
    await freshPage(
      browser,
      width,
      lessonStepPath(SEVEN_TWENTY_ID, MOCK_EXAM_ID, "quiz"),
      async (page) => {
        const navigator = page.getByRole("group", { name: quizNavigatorTitle, exact: true });
        await waitForHydration(footerButton(page, quizNextLabel), `${width} exam hydrated`);
        const card = await page.locator("#quiz-question-view").boundingBox();
        const nav = await navigator.boundingBox();
        if (card === null || nav === null)
          throw new Error(`${width}: no question card or navigator box`);
        expect(nav.y, `${width}: the navigator is under the question`).toBeGreaterThanOrEqual(
          card.y + card.height,
        );

        await pressFromPageEnd(page, footerButton(page, quizNextLabel), `${width} next`);
        await expectHeadingBelowStrip(page, examHeading(page, 1), `${width} next`);

        await pressFromPageEnd(page, footerButton(page, quizPreviousLabel), `${width} previous`);
        await expectHeadingBelowStrip(page, examHeading(page, 0), `${width} previous`);

        const lastItem = navigator.getByRole("button", {
          name: quizNavItemLabel(total, false, false),
          exact: true,
        });
        await pressFromPageEnd(page, lastItem, `${width} navigator`);
        await expectHeadingBelowStrip(page, examHeading(page, total - 1), `${width} navigator`);
      },
    );
  });
}

// Q8 (AC131, A525-17): the quiz step of a quiz-only lesson has no environment and shows the open
// "Задание" block above question 1, in the ordinary mode with no navigator. The learner sends
// nothing here, so the page holds no explanation.

const quizOnly = await sevenTwentyQuiz(QUIZ_ONLY_LESSON_ID);
const quizOnlyFragments = quizOnly.questions
  .flatMap((item) => fragmentsOf(item.explanation))
  .filter((fragment) => forbiddenSet.has(fragment));
if (quizOnlyFragments.length === 0) {
  throw new Error(
    `${QUIZ_ONLY_LESSON_ID} has no forbidden explanation fragment: Q8's scan could not fail`,
  );
}
const quizOnlyExplanations = new FragmentScanner(quizOnlyFragments);

for (const width of STRIP_WIDTHS) {
  test(`Q8-${width}: a quiz-only lesson's quiz step has no environment and shows the open task block above question 1`, async ({
    browser,
  }) => {
    await freshPage(
      browser,
      width,
      lessonStepPath(SEVEN_TWENTY_ID, QUIZ_ONLY_LESSON_ID, "quiz"),
      async (page) => {
        const firstHeading = ordinaryHeading(page, quizOnly, 0);
        await waitForHydration(checkButton(page), `${width} quiz step hydrated`);

        await expect(page.getByRole("region", { name: environmentRegionHeading })).toHaveCount(0);
        await expect(
          page.getByRole("group", { name: quizNavigatorTitle, exact: true }),
        ).toHaveCount(0);
        const taskHeading = page.getByRole("heading", { level: 2, name: taskBlockLabel });
        await expect(taskHeading.getByRole("button", { name: taskBlockLabel })).toHaveAttribute(
          "aria-expanded",
          "true",
        );
        await expect(page.locator(".task-block-body")).toBeVisible();
        const taskBox = await taskHeading.boundingBox();
        const questionBox = await firstHeading.boundingBox();
        if (taskBox === null || questionBox === null) {
          throw new Error(`${width}: no task block heading or question 1 heading box`);
        }
        expect(taskBox.y, `${width}: the task block sits above question 1`).toBeLessThan(
          questionBox.y,
        );
        expect([...quizOnlyExplanations.scan(await page.content())]).toEqual([]);
      },
    );
  });
}
