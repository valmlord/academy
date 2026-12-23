import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import {
  checkRunningStatus,
  checkStatusWords,
  checkStreamFailedStatus,
  failedAttemptsCounter,
  lessonPassedStatus,
  openResultsLabel,
  reconnectLabel,
  sessionExpiredMessage,
  signInAgainFirstReason,
  signInAgainLabel,
  waitForCheckReason,
} from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { passRunDecision } from "../lib/pass-run-gate";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  ACTION_TIMEOUT_MS,
  CHECK_RUN_TIMEOUT_MS,
  checkRegion,
  countCheckStateReads,
  expectRunButtonHitAtEverySize,
  FAILED_RUN_TEXT,
  failRun,
  hasWorkspacePython3,
  holdCheckStreams,
  openCheckLesson,
  recordStatusLine,
  runButton,
  setTabHidden,
  shownTexts,
  shownTextValues,
  showUntilReadApplied,
  statusLine,
  waitForRunEnd,
  waitUntilRunnable,
  writeReferenceAnswers,
} from "./check-run-page";
import { repoCourse } from "./course";
import { createConfirmedUser, signInByApi, type TestUser, useOwnBucket } from "./fixtures";
import { passQuiz } from "./quiz-pass";
import {
  pathOf,
  terminalLessons,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";

// Check runs end to end (#420): a failing and a passing run, and the re-reads of a tab that becomes visible
// (design/flows/checks.md B9, B11, B15). The spec creates users, adds attempts and starts workspaces, so it runs only
// on a disposable stack. It runs as a fresh user per worker whose quiz it passes first, because the practice gate
// needs the pass (ADR-0015), so a second run on the same stack meets new users and is safe. The visibility tests
// override `document.hidden` and dispatch the event (setTabHidden): they prove the page's listener, not the browser.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
// In order in one worker, because the command check stays passed once the last test passed it. Not "serial", which would
// skip every test after a failed one: after a failure the next worker runs beforeAll again for a user of its own. The
// failing runs number five: where the grader cannot start each one counts, and the ninth would change the end text.
test.describe.configure({ mode: "default" });
// A workspace start (the 120 s PUT timeout) plus the runs.
test.setTimeout(240_000);
test.use({ storageState: { cookies: [], origins: [] } });

const { checkRun: lesson } = await terminalLessons();
// The lesson also has a quiz row since #36; the run's row is the command check's.
const commandCheckId = await commandCheckIdOf(lesson.view.id);

async function commandCheckIdOf(lessonId: string): Promise<string> {
  const found = findLesson(await repoCourse(), lessonId);
  const check = found?.node.lesson.checks.find((candidate) => candidate.kind === "command");
  if (check === undefined) throw new Error(`lesson ${lessonId} has no visible command check`);
  return check.id;
}

// Half of the default CHECK_STATUS_TEXT_GAP_MS (150): the recorder sees renders, and a stall before the first of two
// shortens the time between them. status-gap.test.ts pins the exact gap.
const MIN_OBSERVED_GAP_MS = 75;

let user: TestUser | undefined;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const page = await context.newPage();
    const address = await useOwnBucket(page);
    const created = await createConfirmedUser(page, address, { isSignedIn: false });
    await passQuiz(created.email, lesson);
    user = created;
  } finally {
    await context.close();
  }
});

// In the page's context, so failRunInAnotherTab's second page shares the session cookie.
test.beforeEach(async ({ page }) => {
  const address = await useOwnBucket(page);
  if (user === undefined) throw new Error("beforeAll created no user for this worker");
  await signInByApi(page, address, user);
});

/** Runs a failing check to its end in a second tab, which takes the terminal over, and closes it. */
async function failRunInAnotherTab(context: BrowserContext): Promise<void> {
  const other = await context.newPage();
  try {
    await useOwnBucket(other);
    await openCheckLesson(other, lesson);
    await failRun(other);
  } finally {
    await other.close();
  }
}

// The words of a failed run on the row: a format error where the workspace has python3, a counted failure where the
// grader cannot start. The counter's number differs the same way; the limit is the lesson's.
const FAILED_ROW_WORD = new RegExp(`${checkStatusWords.failed}|${checkStatusWords.formatError}`);
const COUNTER = new RegExp(`^${failedAttemptsCounter(0, 10).replace("0", "\\d+")}$`);

interface OpenRow {
  row: Locator;
  panel: Locator;
}

/** Opens the checks tab with the results button, then the row of the lesson's command check. */
async function openCheckRow(page: Page): Promise<OpenRow> {
  await checkRegion(page).getByRole("button", { name: openResultsLabel }).click();
  const rowSelector = `[data-check-row='${commandCheckId}']`;
  const row = page.locator(rowSelector);
  const panel = page.locator(`${rowSelector} + div`);
  // First: a missing panel counts as hidden, and the click would wait for the row until the test's timeout.
  await expect(row).toBeVisible();
  await expect(panel).toBeHidden();
  await row.click();
  await expect(panel).toBeVisible();
  return { row, panel };
}

test("E-check-fail: a failing run ends with its count, the results button and a next run (AC7, AC13)", async ({
  page,
}) => {
  await openCheckLesson(page, lesson);
  await recordStatusLine(page);

  await failRun(page);

  expect(await shownTextValues(page)).toEqual([checkRunningStatus, FAILED_RUN_TEXT]);
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect(checkRegion(page).getByRole("button", { name: openResultsLabel })).toBeVisible();
  await expectRunButtonHitAtEverySize(page, "after a failing run");

  await page.setViewportSize({ width: 320, height: 500 });
  const { row, panel } = await openCheckRow(page);
  await expect(row).toContainText(FAILED_ROW_WORD);
  await expect(panel.locator("> :last-child")).toHaveText(COUNTER);
  const overflow = await page.locator("ul:has(> li > [data-check-row])").evaluate((list) => ({
    inside: list.scrollWidth - list.clientWidth,
    isPastTheWindow: list.getBoundingClientRect().right > window.innerWidth,
  }));
  expect(overflow, "the open row at 320 px (AC1)").toEqual({ inside: 0, isPastTheWindow: false });
});

test("E-check-unchanged: a tab shown again with no new run says nothing (B11)", async ({
  page,
}) => {
  const reads = await countCheckStateReads(page, lesson);
  await openCheckLesson(page, lesson);
  await recordStatusLine(page);

  await showUntilReadApplied(page, reads);

  expect(await shownTextValues(page)).toEqual([]);
  // The last poll may have left an idle or a check-state read in flight; its route must not fail the finished test.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("E-check-other-tab: a tab shown after another tab's run says that run's end (B9)", async ({
  page,
  context,
}) => {
  await openCheckLesson(page, lesson);
  await recordStatusLine(page);
  await setTabHidden(page, true);
  await failRunInAnotherTab(context);
  expect(await shownTextValues(page), "nothing while hidden").toEqual([]);

  await setTabHidden(page, false);

  await expect(statusLine(page)).toHaveText(FAILED_RUN_TEXT, { timeout: ACTION_TIMEOUT_MS });
  expect(await shownTextValues(page)).toEqual([FAILED_RUN_TEXT]);
});

test("E-check-equal: an end text equal to the one shown is emptied, then set again", async ({
  page,
  context,
}) => {
  await openCheckLesson(page, lesson);
  await failRun(page);
  await recordStatusLine(page);
  await setTabHidden(page, true);
  await failRunInAnotherTab(context);

  await setTabHidden(page, false);

  await expect
    .poll(() => shownTextValues(page), { timeout: ACTION_TIMEOUT_MS })
    .toEqual(["", FAILED_RUN_TEXT]);
  const [emptied, restored] = await shownTexts(page);
  if (emptied === undefined || restored === undefined) throw new Error("two texts were recorded");
  expect(restored.at - emptied.at).toBeGreaterThanOrEqual(MIN_OBSERVED_GAP_MS);
});

test("E-check-gave-up: a tab that lost its result finds it when shown and keeps focus in the bar (B15, B9, AC13)", async ({
  page,
}) => {
  const streams = await holdCheckStreams(page);
  await openCheckLesson(page, lesson);
  await runButton(page).click();
  await expect(statusLine(page)).toHaveText(checkRunningStatus, { timeout: ACTION_TIMEOUT_MS });
  // With no answer on its stream the page shows the run going, whatever the run does: "running" for 10 s, then
  // "reconnecting" for its tries. The reason read after the check is the same in both.
  await expectRunButtonHitAtEverySize(page, "a run going");
  await expect(runButton(page)).toHaveAccessibleDescription(waitForCheckReason);
  streams.refuse();
  await expect(statusLine(page)).toHaveText(checkStreamFailedStatus, {
    timeout: ACTION_TIMEOUT_MS,
  });
  await expectRunButtonHitAtEverySize(page, "the result lost");
  const [streamUrl] = streams.urls;
  if (streamUrl === undefined) throw new Error("the page opened no result stream");
  const reconnect = checkRegion(page).getByRole("button", { name: reconnectLabel });
  // Focused, not clicked: a click moves focus by itself (B16) and would prove nothing.
  await reconnect.focus();
  await expect(reconnect).toBeFocused();
  await setTabHidden(page, true);
  await waitForRunEnd(page, streamUrl);
  await recordStatusLine(page);
  await streams.stop();

  await setTabHidden(page, false);

  await expect(statusLine(page)).toHaveText(FAILED_RUN_TEXT, { timeout: ACTION_TIMEOUT_MS });
  expect(await shownTextValues(page)).toEqual([FAILED_RUN_TEXT]);
  await expect(reconnect).toHaveCount(0);
  await expect(runButton(page)).toBeFocused();
});

// #457: without the cookie the proxy lets the action call through and the start action answers it itself. No run
// starts, so the failing-run count the other tests rely on is unchanged.
test("E-check-no-cookie: a press after the session cookie is gone reads as a lost session (B35)", async ({
  page,
  context,
}) => {
  await openCheckLesson(page, lesson);
  await context.clearCookies();

  await runButton(page).click();

  await expect(page.locator('[data-notifications] > [role="alert"]')).toContainText(
    sessionExpiredMessage,
    { timeout: ACTION_TIMEOUT_MS },
  );
  await expect(page.getByRole("link", { name: signInAgainLabel })).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent(pathOf(lesson))}`,
  );
  await expect(runButton(page)).toHaveAccessibleDescription(signInAgainFirstReason);
});

// Last: the command check stays passed, and with the quiz passed in beforeAll so does the lesson. ci.yml finds this
// test by the start of its title.
test("E-check-pass: the reference answers pass the command check", async ({ page }) => {
  trackAttaches(page);
  await page.goto(pathOf(lesson));
  await waitForAttach(page, 0);
  await waitForShell(page);
  const decision = passRunDecision({
    hasPython3: await hasWorkspacePython3(page),
    env: process.env,
  });
  if (!decision.isAllowed) console.log(`check-run pass test skipped: ${decision.reason}`);
  test.skip(!decision.isAllowed, decision.reason);
  // Before the answers exist: a run a failed test left going must not grade them and pass the lesson.
  await waitUntilRunnable(page);
  await writeReferenceAnswers(page, lesson);
  await recordStatusLine(page);

  await runButton(page).click();

  // The quiz was passed in beforeAll, so both counted checks pass and the lesson is passed.
  await expect(statusLine(page)).toHaveText(lessonPassedStatus, { timeout: CHECK_RUN_TIMEOUT_MS });
  expect(await shownTextValues(page)).toEqual([checkRunningStatus, lessonPassedStatus]);
  // Only here is a grader message certain: this test runs where python3 runs the grader.
  const { row, panel } = await openCheckRow(page);
  await expect(row).toContainText(checkStatusWords.passed);
  await expect(panel.locator("pre")).toHaveText(/\S/);
  await expect(panel.locator("> :last-child")).toHaveText(COUNTER);
});
