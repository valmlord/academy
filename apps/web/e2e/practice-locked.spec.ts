import { setTimeout as sleep } from "node:timers/promises";
import { attempts, users } from "@academy/db";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { checkRunningStatus, openQuizLabel, practiceGatedReason, stepTitle } from "../lib/copy";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  ACTION_TIMEOUT_MS,
  checkRegion,
  runButton,
  statusLine,
  waitUntilRunnable,
} from "./check-run-page";
import { createConfirmedUser, type TestUser, useOwnBucket, withDatabase } from "./fixtures";
import { type HeldRefresh, holdRefresh, STAY_WINDOW_MS } from "./held-refresh";
import { passQuiz } from "./quiz-pass";
import { RequestFailedError } from "./request-error";
import { runningStatusPattern } from "./running-status";
import {
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentStatus,
  pathOf,
  terminalLessons,
} from "./terminal-page";

// The practice gate relocked under an open practice page (design/pages/lesson-practice AC9, #563): a check start
// refused `practice-locked` sets no status line text and refreshes the page, presses during that refresh start
// nothing (PL1), and a refresh that finds the gate open again keeps a working surface (PL2). Each test signs up a
// fresh user, passes its quiz, opens the practice step, and then deletes that user's attempts of the lesson, which
// locks the gate again. It writes to the stack's database and starts a workspace, so only on a disposable stack.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
// A workspace start (the 120 s PUT timeout) plus the check presses, as check-run.spec.ts.
test.setTimeout(240_000);
test.use({ storageState: { cookies: [], origins: [] } });

const { checkRun: lesson } = await terminalLessons();
const practicePath = pathOf(lesson);
// Only startCheck answers with this field (lib/check-run/start.ts); openTerminal's refusal is
// `{ kind: "practice-locked" }` with no reason, so a terminal refusal is not counted.
const LOCKED_START_MARK = '"reason":"practice-locked"';
// Must cover the round trip of a start POST that Next sends only after the refresh commits: up to 3.10 s was
// measured on the e2e stack, which left the earlier 5 s less than 2 s of margin. The repo's action-queue budget is used.
const QUEUED_ACTION_WINDOW_MS = ACTION_TIMEOUT_MS;
const CHECK_INTERVAL_MS = 100;
// Consecutive checks with no action in flight before the page counts as settled. More than one, because the idle
// watcher's first read is sent from a passive effect a moment after the running status commits.
const QUIET_TICKS = 5;
// The tracker passes on every server action of the page, startEnvironment included, so route.fetch's 30 s default
// would abort a workspace start that the 120 s PUT timeout still allows.
const ACTION_FETCH_TIMEOUT_MS = ENVIRONMENT_START_TIMEOUT_MS;

/** The relock found no user row for the test user's address, so there is no attempt it could delete. */
class RelockSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RelockSetupError";
  }
}

interface PracticeActions {
  /** Server action answers that refused a check start as practice-locked. */
  count(): number;
  /** Server actions of the practice page sent and not yet answered to it. */
  inFlight(): number;
  /**
   * Errors from passing an action through the route; an answer not read could hide a refusal. Line 1 of each only:
   * the request carries the test user's session cookie, which the full error prints in its call log.
   */
  unreadable: RequestFailedError[];
}

/**
 * Tracks the practice page's server actions (header `next-action`, posted to the page's own URL); every other request
 * of the path falls back to the next route. Chromium keeps no body for a server action's answer, so the calls go
 * through a route that fetches the answer, reads it and passes it on.
 */
async function trackPracticeActions(page: Page): Promise<PracticeActions> {
  let count = 0;
  let inFlight = 0;
  const unreadable: RequestFailedError[] = [];
  await page.route(
    (url) => url.pathname === practicePath,
    async (route) => {
      if (route.request().headers()["next-action"] === undefined) {
        await route.fallback();
        return;
      }
      inFlight += 1;
      try {
        const response = await route.fetch({ timeout: ACTION_FETCH_TIMEOUT_MS });
        const body = await response.text();
        // Counted before the fulfill, so the count is never behind what the page reacts to.
        if (body.includes(LOCKED_START_MARK)) count += 1;
        await route.fulfill({ response, body });
      } catch (error: unknown) {
        const request = route.request();
        unreadable.push(
          new RequestFailedError(
            { method: request.method(), url: request.url(), failure: "could not be passed on" },
            error,
          ),
        );
        // Aborted, not continued: the request may already have reached the server once, and a second startCheck
        // would be a second attempt.
        await route
          .abort()
          .catch((abortError: unknown) =>
            unreadable.push(
              new RequestFailedError(
                { method: request.method(), url: request.url(), failure: "could not be aborted" },
                abortError,
              ),
            ),
          );
      } finally {
        inFlight -= 1;
      }
    },
  );
  return { count: () => count, inFlight: () => inFlight, unreadable };
}

async function isRunButtonDisabled(page: Page): Promise<boolean> {
  return (await runButton(page).getAttribute("aria-disabled")) === "true";
}

interface UnlockedPractice {
  user: TestUser;
  actions: PracticeActions;
}

/**
 * Waits until the terminal is running and no server action has been in flight for `QUIET_TICKS` checks in a row. The
 * running status means openTerminal answered a ticket, so a relock after it cannot refuse the terminal, and the idle
 * watcher's first read was issued. After the quiet checks nothing is scheduled before the press: the idle watcher's
 * next read is `clamp(warnInMs, 1 s, 5 min)` away, 5 min with the stack's default 30/5 minutes, and the ticket
 * renewal comes `renewInMs` (the relay's 900 s maximum minus 60 s) after the open.
 */
async function settle(page: Page, actions: PracticeActions): Promise<void> {
  // A tracker error is reported as itself here rather than as the page state it caused.
  expect(actions.unreadable, "server actions the tracker could not pass on").toEqual([]);
  await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
  let quietTicks = 0;
  await expect
    .poll(
      () => {
        quietTicks = actions.inFlight() === 0 ? quietTicks + 1 : 0;
        return quietTicks;
      },
      {
        message: "no server action in flight on consecutive checks",
        timeout: ACTION_TIMEOUT_MS,
        intervals: [CHECK_INTERVAL_MS],
      },
    )
    .toBeGreaterThanOrEqual(QUIET_TICKS);
  expect(actions.unreadable, "server actions the tracker could not pass on").toEqual([]);
}

/**
 * A fresh user with the quiz passed, on the settled practice step with the environment running. The tracker is
 * registered before the page loads, so it sees every action the page sends.
 */
async function openUnlockedPractice(page: Page): Promise<UnlockedPractice> {
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  await passQuiz(user.email, lesson);
  const actions = await trackPracticeActions(page);
  await page.goto(practicePath);
  await waitUntilRunnable(page);
  await settle(page, actions);
  return { user, actions };
}

/** Deletes `user`'s attempts of the lesson (their check results cascade), which locks the gate again. */
async function relock(user: TestUser): Promise<void> {
  const deleted = await withDatabase(async (db) => {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, user.email));
    if (row === undefined) throw new RelockSetupError(`no user has the address ${user.email}`);
    return db
      .delete(attempts)
      .where(
        and(
          eq(attempts.userId, row.id),
          eq(attempts.courseId, lesson.view.courseId),
          eq(attempts.lessonId, lesson.view.id),
        ),
      )
      .returning({ id: attempts.id });
  });
  expect(deleted.length, "the quiz pass left an attempt to delete").toBeGreaterThan(0);
}

/**
 * Holds the refresh, presses the run button and waits until the refusal arrived and its idle view reached the panel
 * (the button has no aria-disabled).
 */
async function pressRefused(page: Page, actions: PracticeActions): Promise<HeldRefresh> {
  const hold = await holdRefresh(page, practicePath);
  await runButton(page).click();
  // The refresh leaves only after the actions queued ahead of it in Next's single action queue, startCheck included.
  await expect
    .poll(() => [hold.heldCount(), actions.count(), actions.unreadable.length], {
      message: "the refresh was held and one start was refused practice-locked",
      timeout: ACTION_TIMEOUT_MS,
    })
    .toEqual([1, 1, 0]);
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true");
  return hold;
}

function stepHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: stepTitle("practice", lesson.view.title) });
}

test("PL1 a start refused practice-locked sets no text, ignores presses during the refresh and shows the gate", async ({
  page,
}) => {
  const { user, actions } = await openUnlockedPractice(page);
  const textBefore = (await statusLine(page).textContent()) ?? "";
  expect(await isRunButtonDisabled(page)).toBe(false);
  await relock(user);

  const hold = await pressRefused(page, actions);
  await runButton(page).click();
  await runButton(page).click();

  // An unguarded press publishes `starting` at once, which disables the button, while its POST waits in Next's
  // action queue behind the held refresh; the text stays as before the press either way.
  for (let elapsed = 0; elapsed <= STAY_WINDOW_MS; elapsed += CHECK_INTERVAL_MS) {
    expect(await statusLine(page).textContent()).toBe(textBefore);
    expect(await isRunButtonDisabled(page)).toBe(false);
    await sleep(CHECK_INTERVAL_MS);
  }

  hold.release();

  await expect(page.getByText(practiceGatedReason, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: openQuizLabel })).toBeVisible();
  await expect(checkRegion(page)).toHaveCount(0);
  await expect(stepHeading(page)).toBeFocused();
  // Queued presses would leave only now, each answered with another refusal, and a queued second refresh would be
  // held and counted. heldCount counts refreshes only: Link prefetches of the practice path (the rail's practice step
  // self link, prefetched again after every refresh) are excluded on purpose by isRefreshOf, because they are not a
  // second refresh and the correct code sends them.
  for (let elapsed = 0; elapsed <= QUEUED_ACTION_WINDOW_MS; elapsed += CHECK_INTERVAL_MS) {
    expect(actions.count()).toBe(1);
    expect(hold.heldCount()).toBe(1);
    await sleep(CHECK_INTERVAL_MS);
  }
  expect(actions.unreadable).toEqual([]);
  // The idle watcher or the rail's prefetch may still be in flight; its route must not fail the finished test.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("PL2 a refresh that finds the gate open again keeps the surface, and the next press starts a run", async ({
  page,
}) => {
  const { user, actions } = await openUnlockedPractice(page);
  await relock(user);
  const hold = await pressRefused(page, actions);

  // Through the database helper, not the page, so the held refresh is untouched.
  await passQuiz(user.email, lesson);
  hold.release();

  await expect(stepHeading(page)).toBeFocused();
  await expect(runButton(page)).toBeVisible();
  await expect(page.getByText(practiceGatedReason, { exact: true })).toHaveCount(0);
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await runButton(page).click();
  await expect(statusLine(page)).toHaveText(checkRunningStatus);
  // The started run's state reads may still be in flight; their route must not fail the finished test.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
