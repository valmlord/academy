import { randomUUID } from "node:crypto";
import { attempts, checkResults, enrollments, lessonProgress, users } from "@academy/db";
import { expect, type Locator, type Page, type TestInfo, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { findLesson } from "../lib/course/view";
import type { DbTransaction } from "../lib/progress/facts";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { AC1_WIDTH, runButton, TWO_PANES_MIN_WIDTH } from "./check-run-page";
import { repoCourse } from "./course";
import {
  createConfirmedUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";
import { pathOf, terminalLessons } from "./terminal-page";
import { setTheme } from "./theme";

// The attempt history of the practice step (design/pages/lesson/acceptance.md AC57-AC60, AC63 rows 1, 2, 3 and 5).
// The attempts are written by SQL through DATABASE_URL, so only on a disposable stack. The expected texts are
// literals from the acceptance notes' Copy table, not imports of copy constants, so the spec does not depend on the
// module whose strings it checks.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });
// UTC+10 all year (no DST), so each seeded UTC time below falls on the next local day: a date formatted in UTC reads
// 14 March, one formatted in the browser's zone 15 March.
test.use({ timezoneId: "Asia/Vladivostok" });

/** The lesson does not have the checks the seeded attempts rest on, or the fresh user was not found once. */
class AttemptHistorySetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttemptHistorySetupError";
  }
}

const { checkRun: lesson } = await terminalLessons();
const practicePath = pathOf(lesson);
const found = findLesson(await repoCourse(), lesson.view.id);
if (found === undefined)
  throw new AttemptHistorySetupError(`lesson ${lesson.view.id} is not visible`);
const lessonChecks = found.node.lesson.checks;
const runChecks = lessonChecks.filter((check) => check.kind !== "quiz");
const quizzes = lessonChecks.filter((check) => check.kind === "quiz");
const [runCheck] = runChecks;
const [quiz] = quizzes;
// The summaries below count one result per run: the lesson's one run check.
if (
  runChecks.length !== 1 ||
  runCheck === undefined ||
  quizzes.length !== 1 ||
  quiz === undefined
) {
  throw new AttemptHistorySetupError(
    `lesson ${lesson.view.id} needs exactly one run check and one quiz, has ${runChecks.length} run checks and ${quizzes.length} quizzes`,
  );
}
const seededRunCheck = { id: runCheck.id, kind: runCheck.kind };
const seededQuiz = { id: quiz.id, kind: quiz.kind };

const HISTORY_HEADING = "История попыток";
const RUNNER_ERROR_SUMMARY = "Сбой проверки, попытка не засчитана";
const NOT_PASSED_WORD = "Не пройдено";
// Grader message of the failed run, shown verbatim in its attempt panel.
const FAILED_RUN_MESSAGE = "AH seeded message: the estimate of the second session is off";
// Stored as a quiz answer; AH-1 asserts that the page does not carry it.
const QUIZ_ANSWER_SENTINEL = "ah-quiz-answer-sentinel-713";

// A past year, so every date shows its year whatever year the run happens in. Local times are Vladivostok's.
const RUN_1_STARTED_AT = "2025-03-14T15:30:00Z";
const RUN_1_LOCAL = "15 марта 2025, 01:30";
const QUIZ_SENT_AT = "2025-03-14T15:40:00Z";
const RUN_3_STARTED_AT = "2025-03-14T15:50:00Z";
const RUN_3_LOCAL = "15 марта 2025, 01:50";
const RUN_4_STARTED_AT = "2025-03-14T16:00:00Z";
const RUN_4_LOCAL = "15 марта 2025, 02:00";
const ATTEMPT_DURATION_MS = 60_000;
// Four practice page loads, each hydrating while the page starts its environment.
const DEEP_LINK_TIMEOUT_MS = 90_000;

interface SeededHistory {
  /** № 1: failed, one failed result with a message. */
  failedRunId: string;
  /** № 3: a run that included no check and ended in error, so it has no result. */
  plainRunId: string;
  /** № 4: passed. */
  passedRunId: string;
}

async function userIdOf(tx: DbTransaction, email: string): Promise<string> {
  const rows = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) {
    throw new AttemptHistorySetupError(
      `the user ${email} was found ${rows.length} times, not once`,
    );
  }
  return row.id;
}

async function insertFinishedAttempt(
  tx: DbTransaction,
  values: {
    userId: string;
    status: "passed" | "failed" | "error";
    startedAt: string;
    includedChecks: readonly { id: string; kind: string }[];
  },
): Promise<string> {
  const startedAt = new Date(values.startedAt);
  const [attempt] = await tx
    .insert(attempts)
    .values({
      userId: values.userId,
      courseId: lesson.view.courseId,
      lessonId: lesson.view.id,
      status: values.status,
      startedAt,
      finishedAt: new Date(startedAt.getTime() + ATTEMPT_DURATION_MS),
      includedCheckIds: values.includedChecks.map((check) => check.id),
      includedCheckKinds: values.includedChecks.map((check) => check.kind),
    })
    .returning({ id: attempts.id });
  if (attempt === undefined) {
    throw new AttemptHistorySetupError(`the ${values.status} attempt was not inserted`);
  }
  return attempt.id;
}

/**
 * Enrolls the user, stores the lesson in progress and four finished attempt records in one transaction: run 1
 * (failed), a quiz record (the second record, never listed), run 3 (no check, error) and run 4 (passed). The runs
 * open the practice step (ADR-0015 2(d)).
 */
async function seedHistory(email: string): Promise<SeededHistory> {
  const { courseId, id: lessonId } = lesson.view;
  const included = [seededRunCheck];
  return withDatabase((db) =>
    db.transaction(async (tx) => {
      const userId = await userIdOf(tx, email);
      await tx.insert(enrollments).values({ userId, courseId });
      await tx.insert(lessonProgress).values({ userId, courseId, lessonId, status: "in-progress" });
      const failedRunId = await insertFinishedAttempt(tx, {
        userId,
        status: "failed",
        startedAt: RUN_1_STARTED_AT,
        includedChecks: included,
      });
      await tx.insert(checkResults).values({
        attemptId: failedRunId,
        checkId: seededRunCheck.id,
        checkKind: seededRunCheck.kind,
        status: "failed",
        message: FAILED_RUN_MESSAGE,
      });
      const quizRecordId = await insertFinishedAttempt(tx, {
        userId,
        status: "failed",
        startedAt: QUIZ_SENT_AT,
        includedChecks: [seededQuiz],
      });
      await tx.insert(checkResults).values({
        attemptId: quizRecordId,
        checkId: seededQuiz.id,
        checkKind: seededQuiz.kind,
        status: "failed",
        score: 0,
        details: {
          attemptNumber: 1,
          answers: { "seeded-question": [QUIZ_ANSWER_SENTINEL] },
          correctCount: 0,
          questionCount: 1,
        },
      });
      const plainRunId = await insertFinishedAttempt(tx, {
        userId,
        status: "error",
        startedAt: RUN_3_STARTED_AT,
        includedChecks: [],
      });
      const passedRunId = await insertFinishedAttempt(tx, {
        userId,
        status: "passed",
        startedAt: RUN_4_STARTED_AT,
        includedChecks: included,
      });
      await tx.insert(checkResults).values({
        attemptId: passedRunId,
        checkId: seededRunCheck.id,
        checkKind: seededRunCheck.kind,
        status: "passed",
      });
      return { failedRunId, plainRunId, passedRunId };
    }),
  );
}

/** Stores a run going now, the fifth record, started after every seeded one. */
async function seedRunningRun(email: string): Promise<string> {
  return withDatabase((db) =>
    db.transaction(async (tx) => {
      const userId = await userIdOf(tx, email);
      const [attempt] = await tx
        .insert(attempts)
        .values({
          userId,
          courseId: lesson.view.courseId,
          lessonId: lesson.view.id,
          status: "running",
          includedCheckIds: [seededRunCheck.id],
          includedCheckKinds: [seededRunCheck.kind],
        })
        .returning({ id: attempts.id });
      if (attempt === undefined)
        throw new AttemptHistorySetupError("the running run was not inserted");
      return attempt.id;
    }),
  );
}

function historyHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 3, name: HISTORY_HEADING, exact: true });
}

/** The list's own items; an open attempt panel holds a list of its own. */
function historyItems(page: Page): Locator {
  return page.getByRole("list", { name: HISTORY_HEADING, exact: true }).locator(":scope > li");
}

function attemptTarget(page: Page, attemptId: string): Locator {
  return page.locator(`[id="history-attempt-${attemptId}"]`);
}

function expandedAttempts(page: Page): Locator {
  return page.locator('[id^="history-attempt-"][aria-expanded="true"]');
}

/** Opens the checks tab and waits until the page hydrated, so its mount effects have run. */
async function openChecksTab(page: Page, query: string): Promise<void> {
  const target = `${practicePath}?tab=checks${query}`;
  const response = await page.goto(target);
  expect(response?.status(), `status of ${target}`).toBe(200);
  await waitForHydration(runButton(page), "the practice page hydrated");
}

test("AH-1: lists the seeded runs newest first with numbers that skip the quiz record, local dates and no horizontal scroll at 320 px (AC1, AC57-AC60)", async ({
  page,
}) => {
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  const seeded = await seedHistory(user.email);
  trackLoadFailures(page);

  await openChecksTab(page, "");

  // The first history assertion: every step above holds without the history too.
  await expect(historyHeading(page)).toBeVisible();
  const items = historyItems(page);
  await expect(items).toHaveCount(3);
  await expect(
    items.nth(0).getByRole("button", {
      name: `№ 4. ${RUN_4_LOCAL}. Пройдено проверок: 1 из 1`,
      exact: true,
    }),
  ).toHaveAttribute("id", `history-attempt-${seeded.passedRunId}`);
  await expect(items.nth(1)).toHaveAttribute("id", `history-attempt-${seeded.plainRunId}`);
  await expect(items.nth(1)).toHaveAttribute("tabindex", "-1");
  await expect(items.nth(1)).toHaveText(`№ 3. ${RUN_3_LOCAL}. ${RUNNER_ERROR_SUMMARY}`);
  await expect(items.nth(1).getByRole("button")).toHaveCount(0);
  await expect(
    items.nth(2).getByRole("button", {
      name: `№ 1. ${RUN_1_LOCAL}. Пройдено проверок: 0 из 1`,
      exact: true,
    }),
  ).toHaveAttribute("id", `history-attempt-${seeded.failedRunId}`);
  const icons = ["success", "warning", "destructive"];
  for (const [index, status] of icons.entries()) {
    await expect(items.nth(index).locator("[data-status]").first()).toHaveAttribute(
      "data-status",
      status,
    );
  }
  expect(await page.content(), "the page carries no quiz answer").not.toContain(
    QUIZ_ANSWER_SENTINEL,
  );

  await page.setViewportSize({ width: AC1_WIDTH, height: 500 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
      message: `scrollWidth at ${AC1_WIDTH}x500`,
    })
    .toBe(AC1_WIDTH);
});

for (const { width, height } of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
]) {
  test(`AH-2-${width}: attempt deep link rows 1, 2, 5 and 3 at ${width} px (AC63)`, async ({
    page,
  }) => {
    test.setTimeout(DEEP_LINK_TIMEOUT_MS);
    await page.setViewportSize({ width, height });
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    const seeded = await seedHistory(user.email);
    trackLoadFailures(page);

    // Row 1: an attempt with results is expanded and its button focused.
    await openChecksTab(page, `&attempt=${seeded.failedRunId}`);
    if (width < TWO_PANES_MIN_WIDTH) {
      await expect(page.locator(".lesson-layout")).toHaveAttribute("data-active-pane", "lesson");
    }
    const failedRun = attemptTarget(page, seeded.failedRunId);
    await expect(failedRun, "row 1 focuses the attempt's button").toBeFocused();
    await expect(failedRun).toHaveAttribute("aria-expanded", "true");
    const failedItem = historyItems(page).filter({ has: failedRun });
    await expect(failedItem.getByText(NOT_PASSED_WORD, { exact: true })).toBeVisible();
    await expect(failedItem.getByText(FAILED_RUN_MESSAGE, { exact: true })).toBeVisible();

    // Row 2: an attempt without results is a plain item, focused.
    await openChecksTab(page, `&attempt=${seeded.plainRunId}`);
    await expect(
      attemptTarget(page, seeded.plainRunId),
      "row 2 focuses the plain item",
    ).toBeFocused();

    // Row 5: an id of no attempt of this lesson moves nothing and opens nothing.
    await openChecksTab(page, `&attempt=${randomUUID()}`);
    await expect(historyHeading(page)).toBeVisible();
    expect(
      await page.evaluate(() => document.activeElement === document.body),
      "row 5 leaves focus on body",
    ).toBe(true);
    await expect(expandedAttempts(page)).toHaveCount(0);

    // Row 3: the running attempt's id focuses the history heading.
    const runningRunId = await seedRunningRun(user.email);
    await openChecksTab(page, `&attempt=${runningRunId}`);
    await expect(historyHeading(page), "row 3 focuses the history heading").toBeFocused();
    await expect(expandedAttempts(page)).toHaveCount(0);
  });
}

// Temporary (#713 design 8.1, T1): the app shots of the history states for the Design conformance section, uploaded
// by the history-shots CI step. Reverted before review.
const SHOT_SIZES = [
  { width: 375, height: 812 },
  { width: 1280, height: 800 },
] as const;
// Eight practice page loads in the longest test.
const SHOTS_TIMEOUT_MS = 180_000;

/** Writes app-history-<name>-<width>-{light,dark}.png of the loaded page, focus left where the page put it. */
async function shootBothThemes(
  page: Page,
  testInfo: TestInfo,
  name: string,
  width: number,
): Promise<void> {
  await setTheme(page, "light");
  await page.screenshot({
    path: testInfo.outputPath(`app-history-${name}-${width}-light.png`),
    fullPage: true,
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setTheme(page, "dark");
  await page.screenshot({
    path: testInfo.outputPath(`app-history-${name}-${width}-dark.png`),
    fullPage: true,
    animations: "disabled",
  });
  await page.emulateMedia({ reducedMotion: null });
}

/**
 * Enrolls the user, stores the lesson in progress and one passed quiz record, with no run. The passed quiz opens the
 * practice step (ADR-0015 2(a)); a quiz record is never listed, so the history shows an empty form.
 */
async function seedQuizPassedNoRun(email: string): Promise<void> {
  const { courseId, id: lessonId } = lesson.view;
  await withDatabase((db) =>
    db.transaction(async (tx) => {
      const userId = await userIdOf(tx, email);
      await tx.insert(enrollments).values({ userId, courseId });
      await tx.insert(lessonProgress).values({ userId, courseId, lessonId, status: "in-progress" });
      const quizRecordId = await insertFinishedAttempt(tx, {
        userId,
        status: "passed",
        startedAt: QUIZ_SENT_AT,
        includedChecks: [seededQuiz],
      });
      await tx.insert(checkResults).values({
        attemptId: quizRecordId,
        checkId: seededQuiz.id,
        checkKind: seededQuiz.kind,
        status: "passed",
        score: 1,
        details: {
          attemptNumber: 1,
          answers: { "seeded-question": [QUIZ_ANSWER_SENTINEL] },
          correctCount: 1,
          questionCount: 1,
        },
      });
    }),
  );
}

test.describe("AHS shots", () => {
  test("AHS-1: writes app-history-{list,deep-link,plain,running}-{375,1280}-{light,dark}.png", async ({
    page,
  }, testInfo) => {
    test.setTimeout(SHOTS_TIMEOUT_MS);
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    const seeded = await seedHistory(user.email);
    trackLoadFailures(page);

    for (const { width, height } of SHOT_SIZES) {
      await page.setViewportSize({ width, height });
      await openChecksTab(page, "");
      await expect(historyItems(page)).toHaveCount(3);
      await shootBothThemes(page, testInfo, "list", width);

      await openChecksTab(page, `&attempt=${seeded.failedRunId}`);
      await expect(attemptTarget(page, seeded.failedRunId)).toBeFocused();
      await shootBothThemes(page, testInfo, "deep-link", width);

      await openChecksTab(page, `&attempt=${seeded.plainRunId}`);
      await expect(attemptTarget(page, seeded.plainRunId)).toBeFocused();
      await shootBothThemes(page, testInfo, "plain", width);
    }

    // Last: the running run is the newest record and would change the shots above.
    const runningRunId = await seedRunningRun(user.email);
    for (const { width, height } of SHOT_SIZES) {
      await page.setViewportSize({ width, height });
      await openChecksTab(page, `&attempt=${runningRunId}`);
      await expect(historyHeading(page)).toBeFocused();
      await shootBothThemes(page, testInfo, "running", width);
    }
  });

  test("AHS-2: writes app-history-{empty,empty-running}-{375,1280}-{light,dark}.png", async ({
    page,
  }, testInfo) => {
    test.setTimeout(SHOTS_TIMEOUT_MS);
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    await seedQuizPassedNoRun(user.email);
    trackLoadFailures(page);

    for (const { width, height } of SHOT_SIZES) {
      await page.setViewportSize({ width, height });
      await openChecksTab(page, "");
      await expect(historyHeading(page)).toBeVisible();
      await shootBothThemes(page, testInfo, "empty", width);
    }

    const runningRunId = await seedRunningRun(user.email);
    for (const { width, height } of SHOT_SIZES) {
      await page.setViewportSize({ width, height });
      await openChecksTab(page, `&attempt=${runningRunId}`);
      await expect(historyHeading(page)).toBeFocused();
      await shootBothThemes(page, testInfo, "empty-running", width);
    }
  });
});

// Temporary (#713 design 8.1, T2): readAttemptHistory throws on every read in this commit, so the history is in its
// error state. The shots of that state, and row 4 of the deep link table (AC63). Reverted before review.
const HISTORY_ERROR_HEADING = "История попыток недоступна";
const RETRY_LABEL = "Повторить";

function historyErrorHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 3, name: HISTORY_ERROR_HEADING, exact: true });
}

test.describe("AHF", () => {
  test("AHF-1: writes app-history-{error,deep-link-error}-{375,1280}-{light,dark}.png; row 4 focuses the error h3 and a failing retry keeps it there", async ({
    page,
  }, testInfo) => {
    test.setTimeout(SHOTS_TIMEOUT_MS);
    const address = await useOwnBucket(page);
    const user = await createConfirmedUser(page, address);
    const seeded = await seedHistory(user.email);
    trackLoadFailures(page);

    for (const { width, height } of SHOT_SIZES) {
      await page.setViewportSize({ width, height });
      await openChecksTab(page, "");
      await expect(historyErrorHeading(page)).toBeVisible();
      await shootBothThemes(page, testInfo, "error", width);

      // Row 4: an id of a finished attempt while the history cannot be read focuses the error h3.
      await openChecksTab(page, `&attempt=${seeded.passedRunId}`);
      await expect(
        historyErrorHeading(page),
        `row 4 focuses the error h3 at ${width} px`,
      ).toBeFocused();
      await expect(expandedAttempts(page)).toHaveCount(0);
      await shootBothThemes(page, testInfo, "deep-link-error", width);

      // The press focuses the button; focus is back on the h3 only once the failed re-read has resolved.
      await page.getByRole("button", { name: RETRY_LABEL, exact: true }).click();
      await expect(
        historyErrorHeading(page),
        `a failing retry keeps focus on the error h3 at ${width} px`,
      ).toBeFocused();
      await expect(page.getByRole("button", { name: RETRY_LABEL, exact: true })).toBeVisible();
    }
  });
});
