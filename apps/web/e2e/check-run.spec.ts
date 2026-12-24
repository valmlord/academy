import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
  type WebSocketRoute,
} from "@playwright/test";
import { STREAM_OUTCOME_MS } from "../lib/check-bar/machine";
import type { StartCheckResult } from "../lib/check-run/start-entry";
import {
  checkMaintenanceStatus,
  checkResultPendingReason,
  checkRunnerErrorStatus,
  checkRunningStatus,
  checkStatusWords,
  checkStreamFailedStatus,
  checkStreamLostStatus,
  checksRunningTabSuffix,
  checksTabLabel,
  failedAttemptsCounter,
  lessonPassedStatus,
  openResultsLabel,
  reconnectLabel,
  sessionExpiredMessage,
  signInAgainFirstReason,
  signInAgainLabel,
  startEnvironmentFirstReason,
  toEnvironmentLabel,
  waitForCheckReason,
} from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { passRunDecision } from "../lib/pass-run-gate";
import { CLOSE_CODE } from "../lib/terminal/protocol";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  ACTION_TIMEOUT_MS,
  answerNextStart,
  CHECK_RUN_TIMEOUT_MS,
  CHECK_STREAM_URL,
  checkRegion,
  countCheckStateReads,
  expectCheckListInsideWindow,
  expectRunButtonHitAtEverySize,
  FAILED_RUN_TEXT,
  failRun,
  hasWorkspacePython3,
  holdCheckStreams,
  lessonTabState,
  openCheckLesson,
  recordStatusLine,
  runButton,
  setTabHidden,
  shownTexts,
  shownTextValues,
  showUntilReadApplied,
  statusLine,
  WORK_DIR,
  WORK_DIR_AWAY,
  waitForRunEnd,
  waitUntilRunnable,
  writeReferenceAnswers,
} from "./check-run-page";
import { repoCourse } from "./course";
import { createConfirmedUser, signInByApi, type TestUser, useOwnBucket } from "./fixtures";
import { passQuiz } from "./quiz-pass";
import {
  environmentRegion,
  expectOutputRow,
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
// The check bar state tests (#467) also move the work dir of the lesson's workspace away and back, close the page's
// terminal socket, and answer one start with the maintenance refusal.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
// In order in one worker, because the command check stays passed once the last test passed it. Not "serial", which would
// skip every test after a failed one: after a failure the next worker runs beforeAll again for a user of its own. The
// failing runs number six: where the grader cannot start each one counts, and the ninth would change the end text.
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
// The start's refusal while a restart or reset holds the lesson's maintenance mark (lib/check-run/start.ts).
const MAINTENANCE_ANSWER = {
  kind: "start-failed",
  reason: "environment-maintenance",
} satisfies StartCheckResult;
// 5 s past the stub's route.fetch timeout (ACTION_TIMEOUT_MS), so a fetch timeout is recorded as a stub error first.
// The extra time covers the body check before the fetch and response.text() and route.fulfill after it.
const STUB_OUTCOME_TIMEOUT_MS = ACTION_TIMEOUT_MS + 5_000;

interface CheckRow {
  row: Locator;
  panel: Locator;
}

/** Opens the checks tab with the results button and finds the row of the lesson's command check. */
async function showCheckRow(page: Page): Promise<CheckRow> {
  await checkRegion(page).getByRole("button", { name: openResultsLabel }).click();
  const rowSelector = `[data-check-row='${commandCheckId}']`;
  const row = page.locator(rowSelector);
  await expect(row).toBeVisible();
  return { row, panel: page.locator(`${rowSelector} + div`) };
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
  const { row, panel } = await showCheckRow(page);
  // The failure opened the row by itself (AC132).
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toBeVisible();
  await expect(row).toContainText(FAILED_ROW_WORD);
  await expect(panel.locator("> :last-child")).toHaveText(COUNTER);
  await expectCheckListInsideWindow(page, "the open row at 320 px (AC1)");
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
  // The name as the browser computes it, which jsdom cannot check: no space before the hidden words (#464).
  await expect(
    page.getByRole("tab", { name: `${checksTabLabel}${checksRunningTabSuffix}`, exact: true }),
  ).toBeVisible();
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

test("E-check-reconnecting: the run button stays in view while the page reconnects, and a 401 answering the reconnect press keeps summary 3 and the selected tab (AC13, AC1, AC18, B35)", async ({
  page,
}) => {
  const streams = await holdCheckStreams(page);
  await page.goto(`${pathOf(lesson)}?tab=checks`);
  await waitUntilRunnable(page);
  await runButton(page).click();
  await expect(statusLine(page)).toHaveText(checkStreamLostStatus, {
    timeout: STREAM_OUTCOME_MS + ACTION_TIMEOUT_MS,
  });
  await expectRunButtonHitAtEverySize(page, "summary 2, reconnecting");
  // Summary 2 lasts until the tries give up and does not come back without a press, so the line still reading it
  // proves the measurement ran in it.
  await expect(statusLine(page), "still summary 2 after the measurement").toHaveText(
    checkStreamLostStatus,
  );
  streams.refuse();
  await expect(statusLine(page)).toHaveText(checkStreamFailedStatus, {
    timeout: ACTION_TIMEOUT_MS,
  });
  const reconnect = checkRegion(page).getByRole("button", { name: reconnectLabel });
  await expect(reconnect).toBeVisible();
  await streams.stop();
  await page.route(CHECK_STREAM_URL, (route) => route.fulfill({ status: 401 }));
  const tabs = await lessonTabState(page);
  expect(tabs.tabParam).toBe("checks");

  await reconnect.click();

  // The alert first: the press shows summary 2 for a moment, and the session-expired alert comes from the 401's
  // expiry, so the line read after it is the line after the 401.
  await expect(page.locator('[data-notifications] > [role="alert"]')).toContainText(
    sessionExpiredMessage,
    { timeout: ACTION_TIMEOUT_MS },
  );
  await expect(reconnect).toHaveCount(0);
  await expect(statusLine(page)).toHaveText(checkStreamFailedStatus);
  await expect(runButton(page)).toHaveAccessibleDescription(checkResultPendingReason);
  expect(
    await lessonTabState(page),
    "the reconnect press keeps the selected tab and ?tab= (AC18)",
  ).toEqual(tabs);
  await expectRunButtonHitAtEverySize(page, "a 401 in summary 3");
});

test("E-check-runner-error: a run whose work dir is gone ends as a runner error and keeps the selected tab, and a stopped environment after it offers the to-environment button (AC13, AC1, AC18)", async ({
  page,
}) => {
  const routes: WebSocketRoute[] = [];
  const servers: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/api\/terminal\/socket/, (route) => {
    routes.push(route);
    servers.push(route.connectToServer());
  });
  await page.goto(`${pathOf(lesson)}?tab=task`);
  await waitUntilRunnable(page);
  await waitForShell(page);
  // The check's setup finds no work dir and the check errors before its grader starts, so the run is not counted.
  await expectOutputRow(
    page,
    `mv ${WORK_DIR} ${WORK_DIR_AWAY} && echo work-moved-away`,
    "work-moved-away",
  );
  const tabsBeforeRun = await lessonTabState(page);
  expect(tabsBeforeRun.tabParam).toBe("task");

  await runButton(page).click();

  await expect(statusLine(page)).toHaveText(checkRunnerErrorStatus, {
    timeout: CHECK_RUN_TIMEOUT_MS,
  });
  expect(
    await lessonTabState(page),
    "the run button through a whole run keeps the selected tab and ?tab= (AC18)",
  ).toEqual(tabsBeforeRun);
  await expect(checkRegion(page).getByRole("button", { name: openResultsLabel })).toBeVisible();
  // Before the size sweep: the terminal sends its resize 100 ms after the sweep restores the viewport, and the shell's
  // redraw on that resize can overwrite the output row of a command typed right after it.
  await expectOutputRow(
    page,
    `mv ${WORK_DIR_AWAY} ${WORK_DIR} && echo work-moved-back`,
    "work-moved-back",
  );
  await expectRunButtonHitAtEverySize(page, "summary 4, a runner error");

  // A renewal may have opened a later socket, so the last pair is the live one. The page reads the 4002 as the
  // environment stopped; the shell survives a close from the client side.
  const pageSide = routes.at(-1);
  const serverSide = servers.at(-1);
  if (pageSide === undefined || serverSide === undefined)
    throw new Error("no routed terminal socket");
  await pageSide.close({ code: CLOSE_CODE.environmentStopped });
  await serverSide.close();
  const toEnvironment = checkRegion(page).getByRole("button", { name: toEnvironmentLabel });
  await expect(toEnvironment).toBeVisible();
  await expect(runButton(page)).toHaveAccessibleDescription(startEnvironmentFirstReason);
  await expect(statusLine(page)).toHaveText(checkRunnerErrorStatus);
  await expectRunButtonHitAtEverySize(page, "the to-environment button after a run");
  const tabsBeforeToEnvironment = await lessonTabState(page);
  expect(tabsBeforeToEnvironment.tabParam).toBe("task");

  await toEnvironment.click();

  await expect(environmentRegion(page).locator("[data-status-action]")).toBeFocused();
  expect(
    await lessonTabState(page),
    "the to-environment press keeps the selected tab and ?tab= (AC18)",
  ).toEqual(tabsBeforeToEnvironment);
});

test("E-check-maintenance: a press answered environment-maintenance shows summary 8 only and keeps the selected tab and the run button in view (AC13, AC1, AC18, B32)", async ({
  page,
}) => {
  // The stub answers the start, so nothing here depends on when a restart's maintenance mark is released (#673). The
  // server half, a start refused while the mark is set, is covered by check-run-start.int.test.ts,
  // check-start-action.int.test.ts and environment-lock.int.test.ts.
  const stub = await answerNextStart(page, lesson, MAINTENANCE_ANSWER);
  await page.goto(`${pathOf(lesson)}?tab=task`);
  await waitUntilRunnable(page);
  // A connecting terminal already counts as runnable; only the shell's output proves that the attach, and the agent
  // key read a fresh attach issues, were issued, so the settle below waits for their answers too.
  await waitForShell(page);
  await stub.settle();
  await recordStatusLine(page);
  const tabs = await lessonTabState(page);
  expect(tabs.tabParam).toBe("task");
  // Right before the click, which issues the start in the press, so the start is the first action after the arm.
  stub.arm();

  await runButton(page).click();

  // Waits on an answer or an error, so a failed stub reaches the errors assert below, whose output names it. A failed
  // abort adds a second error, hence greater than 0 rather than 1.
  await expect
    .poll(() => stub.handled() + stub.errors.length, {
      message: "the stub answered or failed the armed start",
      timeout: STUB_OUTCOME_TIMEOUT_MS,
    })
    .toBeGreaterThan(0);
  // String() prints "StartStubError: <message>"; a wrapped throw's message holds the first line of its text.
  expect(stub.errors.map(String), "the start stub recorded no error").toEqual([]);
  expect(stub.handled(), "the armed start was answered by the stub once").toBe(1);
  // A granted start would have shown checkRunningStatus first.
  await expect(statusLine(page)).toHaveText(checkMaintenanceStatus, {
    timeout: ACTION_TIMEOUT_MS,
  });
  expect(await shownTextValues(page)).toEqual([checkMaintenanceStatus]);
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect(checkRegion(page).getByRole("button", { name: openResultsLabel })).toBeVisible();
  expect(
    await lessonTabState(page),
    "the run button press refused for maintenance keeps the selected tab and ?tab= (AC18)",
  ).toEqual(tabs);
  await expectRunButtonHitAtEverySize(page, "summary 8, a start refused for maintenance");
  await page.unrouteAll({ behavior: "ignoreErrors" });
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
  await expectRunButtonHitAtEverySize(page, "summary 5, the lesson passed");
  // Only here is a grader message certain: this test runs where python3 runs the grader.
  const { row, panel } = await showCheckRow(page);
  // Earlier tests of this worker's user leave a result that is not a pass, which opened the row on load, and a
  // pass never closes it (AC132), while this test run alone can find it closed. The status line already shows the passed text, so
  // no further result can change the attribute after it is read.
  if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
  await expect(panel).toBeVisible();
  await expect(row).toContainText(checkStatusWords.passed);
  await expect(panel.locator("pre")).toHaveText(/\S/);
  await expect(panel.locator("> :last-child")).toHaveText(COUNTER);
});
