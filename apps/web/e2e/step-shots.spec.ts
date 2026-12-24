import path from "node:path";
import { quizOpenAttempts, users } from "@academy/db";
import { type QuizFile, requiredCorrect } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import {
  environmentCreatingStatus,
  environmentPaneTabLabel,
  environmentStartingStatus,
  lessonInProgressLabel,
  lessonPaneTabLabel,
  moduleNavigationLabel,
  openCourseLabel,
  prerequisiteNotePrefix,
  quizCheckErrorText,
  quizCheckingLabel,
  quizCheckRefusals,
  quizClosedTitle,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedResultLine,
  quizPassedTitle,
  quizRestartAfterSendReason,
  quizRestartErrorText,
  quizScoreLine,
  quizSummaryHeading,
  quizToSummaryLabel,
  railLessonStatusText,
  signInAgainFirstReason,
  stepNextLabel,
  stepTitle,
  taskBlockLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E, isSwitchOn } from "../playwright.config";
import { type ActionHold, holdPressedAction, holdServerActions } from "./action-hold";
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
  withDatabase,
} from "./fixtures";
import {
  answerQuiz,
  checkButton,
  checkQuestion,
  chooseOptions,
  type OptionPick,
  ordinaryHeading,
  pickWrongAt,
  restartButton,
  rightPick,
  wrongPick,
} from "./ordinary-quiz-page";
import { checkFirstQuestion, passQuiz, sendExam } from "./quiz-pass";
import { runningStatusPattern } from "./running-status";
import { ENVIRONMENT_START_TIMEOUT_MS, environmentStatus } from "./terminal-page";
import { setTheme, storeTheme, type Theme } from "./theme";

// Screenshots of the lesson step pages for the design conformance check of #531
// (design/pages/lesson-theory, lesson-quiz, lesson-practice), written to
// <E2E_DESIGN_SHOTS_DIR>/<page>/app-<state>-<width>-<theme>.png beside the prototype's proto-*
// shots, all light but the quiz step's failed state, which is also written dark (#608): the theory
// step of lesson 01 and of lesson 02 with its prerequisite; the quiz step's question, failed and
// review states on lesson 01, the exam screen of mock exam A and the course's last step (mock exam
// B's quiz, "Открыть курс"), and, at 375 and 1440 in both themes, every state of an ordinary and of an
// exam quiz (#782, ordinary-* and exam-*); the practice step of lesson 01 starting, running and, with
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
const quizOnly = await shotLesson("seven-twenty", "ccd-exam-format");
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
// Two wrong answers of six fail a quiz that needs five.
const FAILED_WRONG_INDEXES = [0, 1];

async function openExam(page: Page, lesson: ShotLesson): Promise<void> {
  await page.goto(lessonStepPath(lesson.courseId, lesson.lessonId, "quiz"));
  const next = page.locator(".quiz-footer").getByRole("button", { name: quizNextLabel });
  await waitForHydration(next, "exam hydrated before the shots");
}

async function openOrdinaryQuiz(page: Page, lesson: ShotLesson): Promise<void> {
  await page.goto(lessonStepPath(lesson.courseId, lesson.lessonId, "quiz"));
  await waitForHydration(checkButton(page), "quiz step hydrated before the shots");
}

/** The result of an ordinary attempt with `correctCount` right answers. */
function resultGroup(page: Page, lesson: ShotLesson, correctCount: number): Locator {
  const lineOf = correctCount >= lesson.required ? quizPassedResultLine : quizScoreLine;
  return page.getByRole("group", {
    name: lineOf(correctCount, lesson.quiz.questions.length, lesson.required),
    exact: true,
  });
}

/**
 * Answers the quiz and goes on to its result from the keyboard. A keyboard press makes the focus move to the
 * result match `:focus-visible`, so the shot shows its ring as the prototype's do.
 */
async function answerToResult(
  page: Page,
  lesson: ShotLesson,
  pick: OptionPick,
  correctCount: number,
): Promise<void> {
  const last = lesson.quiz.questions.length - 1;
  for (let index = 0; index < last; index += 1) {
    await (await checkQuestion(page, lesson.quiz, index, pick)).click();
  }
  await checkQuestion(page, lesson.quiz, last, pick);
  await page.keyboard.press("Enter");
  await expect(resultGroup(page, lesson, correctCount)).toBeFocused();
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
      await openOrdinaryQuiz(page, intro);
      await expect(page.getByRole("heading", { level: 2, name: taskBlockLabel })).toHaveCount(0);
      await write(page, "question");

      const correctCount = intro.quiz.questions.length - FAILED_WRONG_INDEXES.length;
      await answerToResult(page, intro, pickWrongAt(...FAILED_WRONG_INDEXES), correctCount);
      await expect(restartButton(page)).toBeVisible();
      // The shot proves the row in progress only once the background refresh that follows the result
      // has drawn it (#608).
      await expect(railRow(page, intro, lessonInProgressLabel)).toBeAttached({
        timeout: ACTION_TIMEOUT_MS,
      });
      await write(page, "failed");

      // Buttons drop their fill transition under reduced motion, so the dark shot cannot catch a fill
      // still on its way from the light colour.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setTheme(page, "dark");
      await write(page, "failed", "dark");
    });

    await run(async (page) => {
      await openOrdinaryQuiz(page, intro);
      await answerToResult(page, intro, pickWrongAt(0), intro.quiz.questions.length - 1);
      await expect(railRow(page, intro, lessonInProgressLabel)).toBeAttached({
        timeout: ACTION_TIMEOUT_MS,
      });
      await write(page, "review");
    });

    await run(async (page) => {
      await openExam(page, mockExamA);
      await expect(
        page.getByRole("heading", { level: 2, name: taskBlockLabel }).getByRole("button"),
      ).toHaveAttribute("aria-expanded", "true");
      await write(page, "exam");
    });

    await run(async (page) => {
      await openExam(page, mockExamB);
      await expect(page.getByRole("link", { name: openCourseLabel }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: stepNextLabel, exact: true })).toHaveCount(0);
      await write(page, "last-step");
    });
  });
}

const QUIZ_WIDTHS = [375, 1440] as const;
const QUIZ_THEMES: readonly Theme[] = ["light", "dark"];
// The first `single` question answered wrong and the first `multiple` one, and enough to fail.
const FIRST_SINGLE_WRONG = 1;
const FIRST_MULTIPLE = intro.quiz.questions.findIndex((question) => question.type === "multiple");
if (intro.quiz.questions[FIRST_SINGLE_WRONG]?.type !== "single" || FIRST_MULTIPLE < 2) {
  throw new Error(`${intro.lessonId} needs a single question 2 and a multiple question after it`);
}

/** Chooses the right answer of question `index` and holds the check its press sends. */
async function holdCheck(page: Page, hold: ActionHold, index: number): Promise<void> {
  const question = intro.quiz.questions[index];
  if (question === undefined) throw new Error(`${intro.lessonId} has no question ${index + 1}`);
  await expect(ordinaryHeading(page, intro.quiz, index)).toBeVisible();
  await chooseOptions(page, question, rightPick(question, index));
  await holdPressedAction(
    hold,
    () => checkButton(page).click(),
    (body) => body.includes(`"questionId":"${question.id}"`),
    `the check of question ${index + 1}`,
  );
}

function messageOnPage(page: Page, text: string): Locator {
  // Not the live region, whose hidden text is the same.
  return page.locator("p:not([role='status'])", { hasText: text }).filter({ visible: true });
}

/** Makes the open attempt look as if it was started on another version of the quiz. */
async function changeStoredQuizHash(email: string): Promise<void> {
  await withDatabase(async (db) => {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (user === undefined) throw new Error(`no user has the address ${email}`);
    const changed = await db
      .update(quizOpenAttempts)
      .set({ quizHash: "another-version" })
      .where(eq(quizOpenAttempts.userId, user.id))
      .returning({ attemptId: quizOpenAttempts.attemptId });
    expect(changed, "the user has one open attempt to change").toHaveLength(1);
  });
}

for (const width of QUIZ_WIDTHS) {
  for (const theme of QUIZ_THEMES) {
    const run = (
      browser: Browser,
      steps: (page: Page, user: TestUser) => Promise<void>,
    ): Promise<void> =>
      withFreshUser(
        browser,
        width,
        async (page, user) => {
          // So no shot catches a fill on its way to the verdict's colour.
          await page.emulateMedia({ reducedMotion: "reduce" });
          await steps(page, user);
        },
        theme,
      );
    const write = async (page: Page, state: string): Promise<void> => {
      if (shotsDir === undefined) throw new NoShotsDirError();
      await page.screenshot({
        path: path.join(shotsDir, "lesson-quiz", `app-${state}-${width}-${theme}.png`),
        fullPage: true,
      });
    };

    test(`step-shots ${width} ${theme}: writes every state of an ordinary quiz`, async ({
      browser,
    }) => {
      test.setTimeout(240_000);
      const { questions } = intro.quiz;
      const last = questions.length - 1;

      await run(browser, async (page) => {
        await openOrdinaryQuiz(page, intro);
        const hold = await holdServerActions(page);
        await write(page, "ordinary-question");
        await holdCheck(page, hold, 0);
        await expect(page.getByRole("button", { name: quizCheckingLabel })).toBeVisible();
        await write(page, "ordinary-checking");
        await hold.abort();
        await expect(messageOnPage(page, quizCheckErrorText)).toBeVisible();
        await write(page, "ordinary-check-error");

        // The choice was kept, so a second press checks it.
        await checkButton(page).click();
        const verdict = page.locator(".quiz-question [data-verdict='right'][data-slot='button']");
        await expect(verdict).toBeFocused();
        await write(page, "ordinary-right");
        await verdict.click();
        for (let index = FIRST_SINGLE_WRONG; index <= last; index += 1) {
          const isWrong = index === FIRST_SINGLE_WRONG || index === FIRST_MULTIPLE;
          const checked = await checkQuestion(
            page,
            intro.quiz,
            index,
            isWrong ? wrongPick : rightPick,
          );
          if (index === FIRST_SINGLE_WRONG) await write(page, "ordinary-wrong-single");
          if (index === FIRST_MULTIPLE) await write(page, "ordinary-wrong-multiple");
          if (index === last) await write(page, "ordinary-last-checked");
          await checked.click();
        }
        await expect(resultGroup(page, intro, questions.length - 2)).toBeFocused();
        await expect(railRow(page, intro, lessonInProgressLabel)).toBeAttached({
          timeout: ACTION_TIMEOUT_MS,
        });
        await write(page, "ordinary-failed");

        await holdPressedAction(
          hold,
          () => restartButton(page).click(),
          (body) => body.includes('"attemptId"') && !body.includes('"questionId"'),
          "the restart",
        );
        await hold.abort();
        await expect(messageOnPage(page, quizRestartErrorText)).toBeVisible();
        await write(page, "ordinary-restart-failed");

        await restartButton(page).click();
        await expect(ordinaryHeading(page, intro.quiz, 0)).toBeFocused();
        const [first] = questions;
        if (first === undefined) throw new Error(`${intro.lessonId} has no question 1`);
        await chooseOptions(page, first, rightPick(first, 0));
        await write(page, "ordinary-choice");
        await answerQuizFromChoice(page);
        await expect(resultGroup(page, intro, questions.length - 1)).toBeFocused();
        await write(page, "ordinary-passed");
      });

      await run(browser, async (page, user) => {
        await passQuiz(user.email, introLesson);
        await openPassedQuiz(page);
        await restartButton(page).click();
        await expect(ordinaryHeading(page, intro.quiz, 0)).toBeFocused();
        const verdict = await checkQuestion(page, intro.quiz, 0, rightPick);
        await write(page, "ordinary-retake");
        await verdict.click();
        await changeStoredQuizHash(user.email);
        await chooseAndCheck(page, 1);
        await expect(messageOnPage(page, quizCheckRefusals["quiz-changed"])).toBeVisible();
        await expect(ordinaryHeading(page, intro.quiz, 0)).toBeVisible();
        await write(page, "ordinary-quiz-changed");
      });

      await run(browser, async (page, user) => {
        await openOrdinaryQuiz(page, intro);
        await checkFirstQuestion(user.email, introLesson);
        await chooseAndCheck(page, 0);
        await expect(messageOnPage(page, quizCheckRefusals["other-tab"])).toBeVisible();
        await expect(ordinaryHeading(page, intro.quiz, 1)).toBeVisible();
        await write(page, "ordinary-other-tab");

        await page.context().clearCookies();
        await chooseAndCheck(page, 1);
        await expect(messageOnPage(page, signInAgainFirstReason)).toBeVisible();
        await write(page, "ordinary-session-expired");
      });

      await run(browser, async (page) => {
        await openOrdinaryQuiz(page, quizOnly);
        await expect(page.getByRole("heading", { level: 2, name: taskBlockLabel })).toBeVisible();
        await write(page, "ordinary-quiz-only");
      });
    });

    test(`step-shots ${width} ${theme}: writes every state of an exam`, async ({ browser }) => {
      test.setTimeout(240_000);

      await run(browser, async (page, user) => {
        await openExam(page, mockExamA);
        await expect(restartButton(page)).toHaveAccessibleDescription(quizRestartAfterSendReason);
        await write(page, "exam-start");
        await toExamSummary(page);
        await write(page, "exam-summary");

        expect(await sendExam(user.email, mockExamA, 1, wrongPick)).toBe("open");
        await openExam(page, mockExamA);
        await expect(restartButton(page)).not.toHaveAttribute("aria-disabled", "true");
        await toExamSummary(page);
        await write(page, "exam-failed");

        expect(await sendExam(user.email, mockExamA, 2, wrongPick)).toBe("open");
        expect(await sendExam(user.email, mockExamA, 3, wrongPick)).toBe("closed");
        await page.reload();
        await expect(page.getByRole("group", { name: quizClosedTitle })).toBeVisible();
        await write(page, "exam-closed");
      });

      await run(browser, async (page, user) => {
        expect(await sendExam(user.email, mockExamA, 1, rightPick)).toBe("passed");
        await page.goto(lessonStepPath(mockExamA.courseId, mockExamA.lessonId, "quiz"));
        await expect(page.getByRole("group", { name: quizPassedTitle })).toBeVisible();
        await write(page, "exam-passed");
      });
    });
  }
}

async function chooseAndCheck(page: Page, index: number): Promise<void> {
  const question = intro.quiz.questions[index];
  if (question === undefined) throw new Error(`${intro.lessonId} has no question ${index + 1}`);
  await expect(ordinaryHeading(page, intro.quiz, index)).toBeVisible();
  await chooseOptions(page, question, rightPick(question, index));
  await checkButton(page).click();
}

/** Checks the right choice already made on question 1, then passes with one wrong answer. */
async function answerQuizFromChoice(page: Page): Promise<void> {
  await checkButton(page).click();
  await page.locator(".quiz-question [data-verdict='right'][data-slot='button']").click();
  await answerQuiz(page, intro.quiz, pickWrongAt(FIRST_SINGLE_WRONG), 1);
}

async function openPassedQuiz(page: Page): Promise<void> {
  await page.goto(lessonStepPath(intro.courseId, intro.lessonId, "quiz"));
  await expect(resultGroup(page, intro, intro.quiz.questions.length)).toBeVisible();
  await waitForHydration(restartButton(page), "passed quiz hydrated before the restart");
}

async function toExamSummary(page: Page): Promise<void> {
  await page
    .getByRole("group", { name: quizNavigatorTitle, exact: true })
    .getByRole("button", { name: quizToSummaryLabel })
    .click();
  await expect(page.getByRole("heading", { level: 3, name: quizSummaryHeading })).toBeFocused();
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
  theme: Theme = "light",
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height: SHOT_HEIGHT },
    storageState: { cookies: [], origins: [] },
  });
  try {
    // The app reads the stored choice, never the context's colorScheme (e2e/theme.ts).
    await storeTheme(context, theme);
    const page = await context.newPage();
    const address = await useOwnBucket(page);
    trackLoadFailures(page);
    const user = await createConfirmedUser(page, address);
    await steps(page, user);
  } finally {
    await context.close();
  }
}
