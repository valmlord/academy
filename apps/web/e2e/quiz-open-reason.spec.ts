import path from "node:path";
import {
  attempts,
  checkClosures,
  checkResults,
  enrollments,
  lessonProgress,
  users,
} from "@academy/db";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { environmentStartingReason, openQuizLabel, quizLeftStatus } from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { checkPanel, runButton, statusLine } from "./check-run-page";
import { repoCourse } from "./course";
import {
  createConfirmedUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";
import { storePassedRun } from "./stored-run";
import { pathOf, terminalLessons } from "./terminal-page";
import { storeTheme } from "./theme";

// The quiz-open reason of the run button (design/pages/lesson/acceptance.md AC21, the #134 paragraph): nothing is left
// to run, the run check is closed and the quiz, which never joins a run, is still open. QO1 covers a passed lesson
// (S12 with the quiz added after completion), QO2 the third case of checks.md "Nothing to run" (in progress). QO3 is
// the other lesson with only the quiz left: its run check is passed, not closed, so the status line sends the learner
// to the quiz (design/pages/lesson-practice AC16) and the button has no quiz reason. The progress rows are written by
// SQL through DATABASE_URL, so only on a disposable stack. JavaScript is off in QO1 to QO3: the page shows its server
// render, where the reason is decided from page load, and starts no workspace.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });

/** The lesson does not have the checks the expected counts rest on, or the fresh user was not found once. */
class QuizOpenSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizOpenSetupError";
  }
}

const { checkRun: lesson } = await terminalLessons();
const practicePath = pathOf(lesson);
// The link to the quiz stands in the output tab only.
const outputTabPath = `${practicePath}?tab=checks`;
const found = findLesson(await repoCourse(), lesson.view.id);
if (found === undefined) throw new QuizOpenSetupError(`lesson ${lesson.view.id} is not visible`);
const lessonChecks = found.node.lesson.checks;
const runChecks = lessonChecks.filter((check) => check.kind !== "quiz");
const quizzes = lessonChecks.filter((check) => check.kind === "quiz");
const [runCheck] = runChecks;
// The status lines below count one check, the run check that can close; the quiz is what is left open.
if (runChecks.length !== 1 || runCheck === undefined || quizzes.length !== 1) {
  throw new QuizOpenSetupError(
    `lesson ${lesson.view.id} needs exactly one run check and one quiz, has ${runChecks.length} run checks and ${quizzes.length} quizzes`,
  );
}
const runCheckLimit = runCheck.attempts?.limit;
if (runCheckLimit === undefined) {
  throw new QuizOpenSetupError(
    `the run check ${runCheck.id} of lesson ${lesson.view.id} has no attempts limit, so it cannot be closed`,
  );
}
const closableRunCheck = { id: runCheck.id, kind: runCheck.kind, limit: runCheckLimit };

const QUIZ_OPEN_REASON = "Все проверки, кроме квиза, завершены";
const PASSED_LINE = "Урок пройден. Пройдено: 0 из 1. Закрытых проверок: 1";
const IN_PROGRESS_LINE = "Пройдено: 0 из 1. Закрытых проверок: 1";
// The failed run of the in-progress variant, back-dated so it never reads as a run going now.
const RUN_STARTED_AGO_MS = 60_000;
const RUN_FINISHED_AGO_MS = 30_000;

type SeedVariant = "passed" | "in-progress";

/**
 * Enrolls the user and stores the lesson as `variant` with the run check closed, in one transaction. The in-progress
 * variant also stores a failed run that included the run check.
 */
async function seedQuizOpen(email: string, variant: SeedVariant): Promise<void> {
  const { courseId, id: lessonId } = lesson.view;
  const { id: checkId, kind: checkKind, limit } = closableRunCheck;
  await withDatabase((db) =>
    db.transaction(async (tx) => {
      const rows = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
      const [row] = rows;
      if (rows.length !== 1 || row === undefined) {
        throw new QuizOpenSetupError(`the user ${email} was found ${rows.length} times, not once`);
      }
      const userId = row.id;
      const now = new Date();
      await tx.insert(enrollments).values({ userId, courseId });
      await tx
        .insert(lessonProgress)
        .values(
          variant === "passed"
            ? { userId, courseId, lessonId, status: "completed", completedAt: now }
            : { userId, courseId, lessonId, status: "in-progress" },
        );
      if (variant === "in-progress") {
        const [attempt] = await tx
          .insert(attempts)
          .values({
            userId,
            courseId,
            lessonId,
            status: "failed",
            startedAt: new Date(now.getTime() - RUN_STARTED_AGO_MS),
            finishedAt: new Date(now.getTime() - RUN_FINISHED_AGO_MS),
            includedCheckIds: [checkId],
            includedCheckKinds: [checkKind],
          })
          .returning({ id: attempts.id });
        if (attempt === undefined) throw new QuizOpenSetupError("the failed run was not inserted");
        await tx
          .insert(checkResults)
          .values({ attemptId: attempt.id, checkId, checkKind, status: "failed" });
      }
      await tx.insert(checkClosures).values({
        userId,
        courseId,
        lessonId,
        checkId,
        checkKind,
        attemptLimit: limit,
        failedCount: limit,
      });
    }),
  );
}

async function expectQuizOpenReason(page: Page): Promise<void> {
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(runButton(page)).toHaveAccessibleDescription(QUIZ_OPEN_REASON);
}

test.describe("server render", () => {
  test.use({ javaScriptEnabled: false });

  test("QO1 a passed lesson whose run check is closed and whose quiz is open names the quiz in the run reason (AC21)", async ({
    page,
  }) => {
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    await seedQuizOpen(user.email, "passed");

    const response = await page.goto(practicePath);

    expect(response?.status(), `status of ${practicePath}`).toBe(200);
    // First on purpose: it holds on the base tree too, so a failure below proves the page reached nothing-to-run.
    await expect(statusLine(page)).toHaveText(PASSED_LINE);
    await expectQuizOpenReason(page);
  });

  test("QO2 the third case, in progress with the run check closed and the quiz open, names the quiz in the run reason (AC21)", async ({
    page,
  }) => {
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    await seedQuizOpen(user.email, "in-progress");

    const response = await page.goto(practicePath);

    expect(response?.status(), `status of ${practicePath}`).toBe(200);
    await expect(statusLine(page)).toHaveText(IN_PROGRESS_LINE);
    await expectQuizOpenReason(page);
  });

  test("QO3: a lesson with every run check passed and the quiz open says so on arrival, with a link to the quiz beside the line", async ({
    page,
  }) => {
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    await storePassedRun(user.email, lesson);

    const response = await page.goto(outputTabPath);

    expect(response?.status(), `status of ${outputTabPath}`).toBe(200);
    // The whole text of the live region, so the link is outside it.
    await expect(statusLine(page)).toHaveText(quizLeftStatus);
    await expect(
      checkPanel(page).getByRole("link", { name: openQuizLabel, exact: true }),
    ).toHaveAttribute("href", lessonStepPath(lesson.view.courseId, lesson.view.id, "quiz"));
    // Without JavaScript the environment never reports, so the button has its environment reason and not
    // the quiz one; that a running environment enables it is CB60's.
    await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(runButton(page)).toHaveAccessibleDescription(environmentStartingReason);
  });
});

class NoShotsDirError extends Error {
  constructor() {
    super("E2E_DESIGN_SHOTS_DIR is not an absolute path");
    this.name = "NoShotsDirError";
  }
}

const shotsVariable = process.env.E2E_DESIGN_SHOTS_DIR;
const shotsDir =
  shotsVariable !== undefined && path.isAbsolute(shotsVariable) ? shotsVariable : undefined;
const SHOT_WIDTHS = [375, 1280];
const QUIZ_LEFT_WIDTHS = [375, 1440];
const SHOT_HEIGHT = 800;
const SHOT_THEMES = ["light", "dark"] as const;
// Four page loads in fresh contexts, each hydrating a practice page whose environment starts meanwhile.
const SHOTS_TIMEOUT_MS = 180_000;

// ADR-0006 item 5 evidence for the two lessons with only the quiz left: the AC21 quiz-open state, which the
// prototype does not draw, and the status line with its link (design/pages/lesson-practice `quiz-left`).
test.describe("shots", () => {
  test.skip(shotsDir === undefined, "needs an absolute directory: E2E_DESIGN_SHOTS_DIR=<dir>");

  test("writes lesson/app-quiz-open-{375,1280}-{light,dark}.png of a passed lesson with the quiz open", async ({
    browser,
    context,
    page,
  }) => {
    test.setTimeout(SHOTS_TIMEOUT_MS);
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    await seedQuizOpen(user.email, "passed");

    await shootPractice(
      browser,
      context,
      practicePath,
      SHOT_WIDTHS,
      "lesson/app-quiz-open",
      (shotPage) => expect(runButton(shotPage)).toHaveAccessibleDescription(QUIZ_OPEN_REASON),
    );
  });

  test("writes lesson-practice/app-quiz-left-{375,1440}-{light,dark}.png of a green lesson with the quiz open", async ({
    browser,
    context,
    page,
  }) => {
    test.setTimeout(SHOTS_TIMEOUT_MS);
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    await storePassedRun(user.email, lesson);

    await shootPractice(
      browser,
      context,
      outputTabPath,
      QUIZ_LEFT_WIDTHS,
      "lesson-practice/app-quiz-left",
      async (shotPage) => {
        await expect(statusLine(shotPage)).toHaveText(quizLeftStatus);
        await expect(
          checkPanel(shotPage).getByRole("link", { name: openQuizLabel, exact: true }),
        ).toBeVisible();
      },
    );
  });
});

/** Shoots `target` for the user signed in to `context` once `isReady` holds, at every width and theme. */
async function shootPractice(
  browser: Browser,
  context: BrowserContext,
  target: string,
  widths: readonly number[],
  file: string,
  isReady: (page: Page) => Promise<void>,
): Promise<void> {
  if (shotsDir === undefined) throw new NoShotsDirError();
  // No path: the session cookie stays in memory, never on disk or in the test output.
  const signedIn = await context.storageState();
  for (const width of widths) {
    for (const theme of SHOT_THEMES) {
      const shotContext = await browser.newContext({
        viewport: { width, height: SHOT_HEIGHT },
        storageState: signedIn,
      });
      try {
        await storeTheme(shotContext, theme);
        const shotPage = await shotContext.newPage();
        await useOwnBucket(shotPage);
        trackLoadFailures(shotPage);
        await shotPage.goto(target);
        await waitForHydration(runButton(shotPage), "the run button hydrated before the shot");
        await isReady(shotPage);
        if (theme === "dark") {
          await expect(shotPage.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
        } else {
          await expect(shotPage.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
        }
        await shotPage.screenshot({
          path: path.join(shotsDir, `${file}-${width}-${theme}.png`),
          fullPage: true,
        });
      } finally {
        await shotContext.close();
      }
    }
  }
}
