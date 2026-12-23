import { randomUUID } from "node:crypto";
import { attempts, checkResults, enrollments, lessonProgress, users } from "@academy/db";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { findLesson } from "../lib/course/view";
import type { DbTransaction } from "../lib/progress/facts";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  AC1_WIDTH,
  ACTION_TIMEOUT_MS,
  runButton,
  setTabHidden,
  TWO_PANES_MIN_WIDTH,
} from "./check-run-page";
import { repoCourse } from "./course";
import {
  createConfirmedUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";
import { pathOf, terminalLessons } from "./terminal-page";

// The attempt history of the practice step (design/pages/lesson/acceptance.md AC57-AC60, AC63 rows 1, 2, 3 and 5,
// AC72). The attempts are written by SQL through DATABASE_URL, so only on a disposable stack. The expected texts are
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
// The quiz line of the seeded quiz record, whose details hold 0 correct of 1 question.
const QUIZ_SCORE_TEXT = "Верно 0 из 1.";

// A past year, so every date shows its year whatever year the run happens in. Local times are Vladivostok's.
const RUN_1_STARTED_AT = "2025-03-14T15:30:00Z";
const RUN_1_LOCAL = "15 марта 2025, 01:30";
const QUIZ_SENT_AT = "2025-03-14T15:40:00Z";
const QUIZ_LOCAL = "15 марта 2025, 01:40";
const RUN_3_STARTED_AT = "2025-03-14T15:50:00Z";
const RUN_3_LOCAL = "15 марта 2025, 01:50";
const RUN_4_STARTED_AT = "2025-03-14T16:00:00Z";
const RUN_4_LOCAL = "15 марта 2025, 02:00";
// AH-3's quiz record, sent after every record seedHistory stores.
const LATE_QUIZ_SENT_AT = "2025-03-14T16:10:00Z";
const LATE_QUIZ_LOCAL = "15 марта 2025, 02:10";
const ATTEMPT_DURATION_MS = 60_000;
// One practice page load hydrating while the page starts its environment: the 90 s this spec gave four loads
// (22.5 s each) rounded down. Sign-up with seeding counts as one more unit.
const PAGE_LOAD_BUDGET_MS = 22_000;
// Sign-up and five practice page loads.
const DEEP_LINK_TIMEOUT_MS = 6 * PAGE_LOAD_BUDGET_MS;

interface SeededHistory {
  /** № 1: failed, one failed result with a message. */
  failedRunId: string;
  /** № 2: a failed quiz send, 0 correct of 1 question. */
  quizRecordId: string;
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

interface QuizRecordValues {
  status: "passed" | "failed";
  startedAt: string;
  correctCount: number;
  questionCount: number;
  attemptNumber: number;
  answers: Record<string, string[]>;
}

/** Stores a quiz send as the app does: an attempt whose only included check is the quiz, and its one result. */
async function insertQuizRecord(
  tx: DbTransaction,
  userId: string,
  values: QuizRecordValues,
): Promise<string> {
  const quizRecordId = await insertFinishedAttempt(tx, {
    userId,
    status: values.status,
    startedAt: values.startedAt,
    includedChecks: [seededQuiz],
  });
  await tx.insert(checkResults).values({
    attemptId: quizRecordId,
    checkId: seededQuiz.id,
    checkKind: seededQuiz.kind,
    status: values.status,
    score: values.correctCount / values.questionCount,
    details: {
      attemptNumber: values.attemptNumber,
      answers: values.answers,
      correctCount: values.correctCount,
      questionCount: values.questionCount,
    },
  });
  return quizRecordId;
}

/** Stores one quiz record for the user in a transaction of its own. */
async function seedQuizRecord(email: string, values: QuizRecordValues): Promise<string> {
  return withDatabase((db) =>
    db.transaction(async (tx) => insertQuizRecord(tx, await userIdOf(tx, email), values)),
  );
}

/**
 * Enrolls the user, stores the lesson in progress and four finished attempt records in one transaction: run 1
 * (failed), a quiz record (listed as № 2), run 3 (no check, error) and run 4 (passed). The runs open the practice
 * step (ADR-0015 2(d)).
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
      const quizRecordId = await insertQuizRecord(tx, userId, {
        status: "failed",
        startedAt: QUIZ_SENT_AT,
        correctCount: 0,
        questionCount: 1,
        attemptNumber: 1,
        answers: { "seeded-question": [QUIZ_ANSWER_SENTINEL] },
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
      return { failedRunId, quizRecordId, plainRunId, passedRunId };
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

test("AH-1: lists the seeded runs newest first with the quiz record among them, local dates and no horizontal scroll at 320 px (AC1, AC57-AC60)", async ({
  page,
}) => {
  // Sign-up with seeding and one page load; the rest runs in the browser.
  test.setTimeout(2 * PAGE_LOAD_BUDGET_MS);
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  const seeded = await seedHistory(user.email);
  trackLoadFailures(page);

  await openChecksTab(page, "");

  // The first history assertion: every step above holds without the history too.
  await expect(historyHeading(page)).toBeVisible();
  const items = historyItems(page);
  await expect(items).toHaveCount(4);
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
  const quizRecord = items.nth(2).getByRole("button", {
    name: `№ 2. ${QUIZ_LOCAL}. Пройдено проверок: 0 из 1`,
    exact: true,
  });
  await expect(quizRecord).toHaveAttribute("id", `history-attempt-${seeded.quizRecordId}`);
  await expect(
    items.nth(3).getByRole("button", {
      name: `№ 1. ${RUN_1_LOCAL}. Пройдено проверок: 0 из 1`,
      exact: true,
    }),
  ).toHaveAttribute("id", `history-attempt-${seeded.failedRunId}`);
  const icons = ["success", "warning", "destructive", "destructive"];
  for (const [index, status] of icons.entries()) {
    await expect(items.nth(index).locator("[data-status]").first()).toHaveAttribute(
      "data-status",
      status,
    );
  }

  // The quiz record's panel shows its score line in place of a grader message.
  await quizRecord.click();
  await expect(items.nth(2).getByText(NOT_PASSED_WORD, { exact: true })).toBeVisible();
  await expect(items.nth(2).getByText(QUIZ_SCORE_TEXT, { exact: true })).toBeVisible();
  await expect(items.nth(2).locator("pre")).toHaveCount(0);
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

    // Row 1 for a quiz record: it has its one result, so it opens like a run.
    await openChecksTab(page, `&attempt=${seeded.quizRecordId}`);
    const quizRecord = attemptTarget(page, seeded.quizRecordId);
    await expect(quizRecord, "row 1 focuses the quiz record's button").toBeFocused();
    await expect(quizRecord).toHaveAttribute("aria-expanded", "true");
    const quizItem = historyItems(page).filter({ has: quizRecord });
    await expect(quizItem.getByText(QUIZ_SCORE_TEXT, { exact: true })).toBeVisible();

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

test("AH-3: a quiz record found by a visibility re-read joins the history at the top (AC72, PR:456)", async ({
  page,
}) => {
  // Sign-up with seeding, one page load, and the visibility read followed by the history read.
  test.setTimeout(2 * PAGE_LOAD_BUDGET_MS + ACTION_TIMEOUT_MS);
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  const seeded = await seedHistory(user.email);
  trackLoadFailures(page);

  await openChecksTab(page, "");
  const items = historyItems(page);
  await expect(
    items.nth(0).getByRole("button", {
      name: `№ 4. ${RUN_4_LOCAL}. Пройдено проверок: 1 из 1`,
      exact: true,
    }),
  ).toHaveAttribute("id", `history-attempt-${seeded.passedRunId}`);

  // Finished after every seeded record, so the newest record changes and the newest finished run does not.
  const lateQuizRecordId = await seedQuizRecord(user.email, {
    status: "passed",
    startedAt: LATE_QUIZ_SENT_AT,
    correctCount: 1,
    questionCount: 1,
    attemptNumber: 2,
    answers: { "seeded-question": ["seeded-answer"] },
  });
  await setTabHidden(page, true);
  await setTabHidden(page, false);

  await expect(
    items.nth(0).getByRole("button", {
      name: `№ 5. ${LATE_QUIZ_LOCAL}. Пройдено проверок: 1 из 1`,
      exact: true,
    }),
  ).toHaveAttribute("id", `history-attempt-${lateQuizRecordId}`, { timeout: ACTION_TIMEOUT_MS });
});
