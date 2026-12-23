import path from "node:path";
import { type QuizFile, requiredCorrect } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  environmentCreatingStatus,
  environmentPaneTabLabel,
  environmentStartingStatus,
  lessonInProgressLabel,
  lessonPaneTabLabel,
  moduleNavigationLabel,
  openCourseLabel,
  practiceGatedReason,
  prerequisiteNotePrefix,
  quizNextLabel,
  quizPassedTitle,
  quizQuestionHeading,
  quizRetryLabel,
  quizScoreLine,
  quizSendLabel,
  railLessonStatusText,
  stepNextLabel,
  stepTitle,
  taskBlockLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E, isSwitchOn } from "../playwright.config";
import {
  ACTION_TIMEOUT_MS,
  CHECK_RUN_TIMEOUT_MS,
  runButton,
  switchTab,
  TWO_PANES_MIN_WIDTH,
  waitUntilRunnable,
} from "./check-run-page";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourses, repoLessons } from "./course";
import {
  createConfirmedUser,
  type TestUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";
import { passQuiz } from "./quiz-pass";
import { runningStatusPattern } from "./running-status";
import { ENVIRONMENT_START_TIMEOUT_MS, environmentStatus } from "./terminal-page";
import { setTheme, storeTheme, type Theme } from "./theme";

// Screenshots of the lesson step pages for the design conformance check of #531
// (design/pages/lesson-theory, lesson-quiz, lesson-practice), written to
// <E2E_DESIGN_SHOTS_DIR>/<page>/app-<state>-<width>-<theme>.png beside the prototype's proto-*
// shots, all light but the quiz step's failed state, which is also written dark (#608): the theory
// step of lesson 01 and of lesson 02 with its prerequisite; the quiz step's question, failed and
// review states on lesson 01, the exam screen of mock exam A and the course's last step (mock exam
// B's quiz, "Открыть курс"); the practice step of lesson 01 gated, starting, running and, with
// E2E_TERMINAL=1, after a check run. Full-page shots: the step pages scroll as a document. Not
// shot: the quiz load error and the environment error, which need an unreadable quiz or a failing
// service. Each test signs up a fresh user, because the states send answers and start workspaces,
// so it runs only on a disposable stack.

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
  /** The rail row's visible name: the lesson's number and title. */
  railName: string;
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
    railName: `${found.node.number}. ${found.node.lesson.title}`,
  };
}

const [firstCourse] = await repoCourses();
if (firstCourse === undefined) throw new Error("course/ holds no course");
const intro = await shotLesson(firstCourse.id, "intro-models-effort");
const mockExamA = await shotLesson("seven-twenty", "ccd-mock-exam-a");
const mockExamB = await shotLesson("seven-twenty", "ccd-mock-exam-b");
const PREREQUISITE_LESSON_ID = "intro-agent-loop";
const introLesson = await repoLesson(intro.lessonId);
const prerequisiteLesson = await repoLesson(PREREQUISITE_LESSON_ID);
if (prerequisiteLesson.view.prerequisites.length === 0) {
  throw new Error(`${PREREQUISITE_LESSON_ID} has no prerequisite to shoot`);
}

async function repoLesson(lessonId: string): Promise<RepoLesson> {
  const found = (await repoLessons()).find((lesson) => lesson.view.id === lessonId);
  if (found === undefined) throw new Error(`the first course has no visible lesson ${lessonId}`);
  return found;
}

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

/**
 * The lesson's row in the step rail, named with the status `statusLabel` the row announces. Hidden
 * elements count, because below the rail's breakpoint the rail is in the DOM but not displayed.
 */
function railRow(page: Page, lesson: ShotLesson, statusLabel: string): Locator {
  return page
    .getByRole("navigation", { name: moduleNavigationLabel, includeHidden: true })
    .getByRole("link", {
      name: `${lesson.railName}${railLessonStatusText(statusLabel)}`,
      exact: true,
      includeHidden: true,
    });
}

/** Expects `element`'s computed background to be `token`'s colour, read from a page probe. */
async function expectBackground(element: Locator, token: "--primary"): Promise<void> {
  const colours = await element.evaluate((drawn, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    drawn.after(probe);
    const read = {
      fill: getComputedStyle(drawn).backgroundColor,
      token: getComputedStyle(probe).color,
    };
    probe.remove();
    return read;
  }, token);
  expect(colours.fill, `the background is ${token}`).toBe(colours.token);
}

for (const width of WIDTHS) {
  test(`step-shots ${width}: writes the quiz step states and the last step, the failed state in dark too`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const write = async (page: Page, state: string, theme: Theme = "light"): Promise<void> => {
      if (shotsDir === undefined) throw new NoShotsDirError();
      const html = page.locator("html");
      if (theme === "dark") await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
      else await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
      await page.screenshot({
        path: path.join(shotsDir, "lesson-quiz", `app-${state}-${width}-${theme}.png`),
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
      const retry = result.getByRole("button", { name: quizRetryLabel });
      await expect(retry).toBeVisible();
      // The shot proves state row failed (acceptance.md:114) only once the background refresh that
      // follows the result has drawn the row in progress (#608).
      await expect(railRow(page, intro, lessonInProgressLabel)).toBeAttached({
        timeout: ACTION_TIMEOUT_MS,
      });
      await write(page, "failed");

      // Buttons drop their fill transition under reduced motion, so the dark shot and the probe
      // cannot catch a fill still on its way from the light colour.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setTheme(page, "dark");
      await expectBackground(retry, "--primary");
      await write(page, "failed", "dark");
    });

    await run(async (page) => {
      await openQuizStep(page, intro);
      await answerAll(page, intro, (number) =>
        number === 1 ? wrongPick(intro, number) : rightPick(intro, number),
      );
      await sendAndWait(page, page.getByRole("group", { name: quizPassedTitle }));
      // State row review (acceptance.md:115), drawn by the same refresh.
      await expect(railRow(page, intro, lessonInProgressLabel)).toBeAttached({
        timeout: ACTION_TIMEOUT_MS,
      });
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

/** Writes the full-page shot of `page` as `<page>/app-<state>-<width>-light.png`. */
async function writeShot(
  page: Page,
  pageSlug: string,
  state: string,
  width: number,
): Promise<void> {
  if (shotsDir === undefined) throw new NoShotsDirError();
  await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
  await page.screenshot({
    path: path.join(shotsDir, pageSlug, `app-${state}-${width}-light.png`),
    fullPage: true,
  });
}

function theoryHeading(page: Page, lesson: RepoLesson): Locator {
  return page.getByRole("heading", {
    level: 1,
    name: stepTitle("theory", lesson.view.title),
    exact: true,
  });
}

for (const width of WIDTHS) {
  test(`step-shots ${width} light: writes the theory step states`, async ({ browser }) => {
    await withFreshUser(browser, width, async (page) => {
      await page.goto(lessonStepPath(intro.courseId, intro.lessonId, "theory"));
      await expect(theoryHeading(page, introLesson)).toBeVisible();
      await writeShot(page, "lesson-theory", "default", width);

      await page.goto(lessonStepPath(intro.courseId, PREREQUISITE_LESSON_ID, "theory"));
      await expect(page.locator("main").getByText(prerequisiteNotePrefix)).toBeVisible();
      await writeShot(page, "lesson-theory", "prerequisite", width);
    });
  });

  test(`step-shots ${width} light: writes the practice step states`, async ({ browser }) => {
    test.setTimeout(ENVIRONMENT_START_TIMEOUT_MS + CHECK_RUN_TIMEOUT_MS + 60_000);
    const practicePath = lessonStepPath(intro.courseId, intro.lessonId, "practice");
    await withFreshUser(browser, width, async (page, user) => {
      await page.goto(practicePath);
      await expect(page.getByText(practiceGatedReason, { exact: true })).toBeVisible();
      await writeShot(page, "lesson-practice", "gated", width);

      await passQuiz(user.email, introLesson);
      await page.goto(practicePath);
      await inEnvironmentPane(page, width, () =>
        expect(environmentStatus(page)).toHaveText(
          new RegExp(`^(${environmentCreatingStatus}|${environmentStartingStatus})`),
        ),
      );
      await writeShot(page, "lesson-practice", "starting", width);

      await inEnvironmentPane(page, width, () =>
        expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
          timeout: ENVIRONMENT_START_TIMEOUT_MS,
        }),
      );
      await writeShot(page, "lesson-practice", "default", width);

      // A run grades in the workspace, which plain runs keep out of (D12).
      if (!isSwitchOn("E2E_TERMINAL")) return;
      await waitUntilRunnable(page);
      await runButton(page).click();
      await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
      await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true", {
        timeout: CHECK_RUN_TIMEOUT_MS,
      });
      await writeShot(page, "lesson-practice", "result", width);
    });
  });
}

/**
 * Runs `read` with the environment pane shown. Below 64rem one pane shows at a time and the lesson pane is the
 * one on arrival, so the environment's status is out of the accessibility tree until the pane switch shows it;
 * the prototype's starting, default and result states show the lesson pane at 375, so the switch goes back to
 * it before the shot.
 */
async function inEnvironmentPane(
  page: Page,
  width: number,
  read: () => Promise<void>,
): Promise<void> {
  if (width >= TWO_PANES_MIN_WIDTH) {
    await read();
    return;
  }
  const environmentSwitch = switchTab(page, environmentPaneTabLabel);
  await waitForHydration(environmentSwitch, "practice step hydrated before the pane switch");
  await environmentSwitch.click();
  await read();
  await switchTab(page, lessonPaneTabLabel).click();
  await expect(switchTab(page, lessonPaneTabLabel)).toHaveAttribute("aria-selected", "true");
}

async function withFreshUser(
  browser: Browser,
  width: number,
  steps: (page: Page, user: TestUser) => Promise<void>,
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
    const user = await createConfirmedUser(page, address);
    await steps(page, user);
  } finally {
    await context.close();
  }
}
