import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  expect,
  type Locator,
  type Page,
  type Request,
  type Route,
  type ViewportSize,
} from "@playwright/test";
import type { StartCheckResult } from "../lib/check-run/start-entry";
import {
  checkRegionHeading,
  checksPassedStatus,
  environmentPaneTabLabel,
  environmentStoppedSuffix,
  lessonPaneTabLabel,
  lessonTabsLabel,
  paneSwitchLabel,
  runChecksLabel,
} from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourse } from "./course";
import { firstLineOf, RequestFailedError } from "./request-error";
import { escapeRegExp } from "./running-status";
import {
  ENVIRONMENT_START_TIMEOUT_MS,
  expectOutputRow,
  pathOf,
  runInTerminal,
  terminalRows,
} from "./terminal-page";

// Check bar helpers: check-run.spec.ts presses "run the checks" on the check-run lesson (#420), lesson.spec.ts shares
// the AC13 check. Not a spec file itself.

/** The lesson's check may take its 30 s `timeoutSec`; the rest is the run's setup and clean-up around it. */
export const CHECK_RUN_TIMEOUT_MS = 60_000;
/** Next runs a page's server actions one at a time, so a read can wait for the ones ahead of it. */
export const ACTION_TIMEOUT_MS = 15_000;
/**
 * The end text of a failing run. The same for a format error, which the untouched starter gives where python3 exists,
 * and for a counted failure, which every run gives where it does not; the ninth counted failure adds a note to it.
 * The counts are literals: the lesson counts its command check and its quiz, and the quiz is passed before the runs,
 * because the practice gate needs it (ADR-0015), so a failing run ends on one passed of two. The run budget and the
 * reference answers still rely on one run check, so another counted check has to turn these specs red.
 */
export const FAILED_RUN_TEXT = checksPassedStatus(1, 2);

export function checkRegion(page: Page): Locator {
  return page.getByRole("region", { name: checkRegionHeading, exact: true });
}

export function statusLine(page: Page): Locator {
  return checkRegion(page).getByRole("status");
}

export function runButton(page: Page): Locator {
  return checkRegion(page).getByRole("button", { name: runChecksLabel, exact: true });
}

/**
 * Waits until a press would start a run. The server render has the button disabled, so this also waits for hydration
 * and for the environment; a run another test left going is waited out.
 */
export async function waitUntilRunnable(page: Page): Promise<void> {
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true", {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
}

export async function openCheckLesson(page: Page, lesson: RepoLesson): Promise<void> {
  await page.goto(pathOf(lesson));
  await waitUntilRunnable(page);
}

/**
 * Presses "run the checks" and waits for the failing run's end. The press disables the button and the end enables it
 * again, so the same text left on the line by an earlier run does not count as this run's end.
 */
export async function failRun(page: Page): Promise<void> {
  await runButton(page).click();
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true", {
    timeout: CHECK_RUN_TIMEOUT_MS,
  });
  await expect(statusLine(page)).toHaveText(FAILED_RUN_TEXT);
}

/** The four sizes of design/pages/lesson/acceptance.md AC13. */
export const AC13_SIZES: readonly ViewportSize[] = [
  { width: 375, height: 667 },
  { width: 320, height: 500 },
  { width: 320, height: 200 },
  { width: 1280, height: 800 },
];
/** 64rem: below it the lesson page shows one pane at a time (globals.css). */
export const TWO_PANES_MIN_WIDTH = 1024;
/** acceptance.md AC1: at this width `scrollWidth` equals the viewport width in every state. */
export const AC1_WIDTH = 320;
/** The learner's work dir (services/workspace/src/identity.ts WORK_DIR) and where tests move it. */
export const WORK_DIR = "/workspace/home/work";
export const WORK_DIR_AWAY = "/workspace/home/work-away";

/**
 * The shown pane's switch tab `name` (the hidden pane's switch is out of the accessibility tree). Matches `name`
 * exactly or `name` plus the stopped suffix: once the environment stops, PaneSwitch appends the suffix to the
 * environment tab's accessible name, and a test measuring a stopped environment still switches panes by the label.
 */
export function switchTab(page: Page, name: string): Locator {
  return page.getByRole("tablist", { name: paneSwitchLabel }).getByRole("tab", {
    name: new RegExp(`^${escapeRegExp(name)}(?: ${escapeRegExp(environmentStoppedSuffix)})?$`),
  });
}

function runButtonHit(page: Page): Promise<{ isAtCentre: boolean; isInViewport: boolean }> {
  return runButton(page).evaluate((button) => {
    const box = button.getBoundingClientRect();
    const centre = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      isAtCentre: centre !== null && button.contains(centre),
      isInViewport:
        box.top >= 0 &&
        box.left >= 0 &&
        box.bottom <= window.innerHeight &&
        box.right <= window.innerWidth,
    };
  });
}

/** Polls, because a status above the bar, such as the agent key note, can grow between the focus and a read (#442). */
export async function expectRunButtonInView(page: Page, message: string): Promise<void> {
  await expect
    .poll(() => runButtonHit(page), { message })
    .toEqual({ isAtCentre: true, isInViewport: true });
}

/**
 * AC13 on a page whose viewport already has `size`: the focused run button is the element at its own centre and inside
 * the viewport, with each pane shown in one-pane mode. Leaves focus on the run button.
 */
export async function expectRunButtonHit(
  page: Page,
  size: ViewportSize,
  state: string,
): Promise<void> {
  const isOnePane = size.width < TWO_PANES_MIN_WIDTH;
  const paneTabs = isOnePane ? [lessonPaneTabLabel, environmentPaneTabLabel] : [null];
  for (const paneTab of paneTabs) {
    if (paneTab !== null) await switchTab(page, paneTab).click();
    await runButton(page).focus();

    await expectRunButtonInView(
      page,
      `${state}, ${size.width}x${size.height}, ${paneTab ?? "two panes"}`,
    );
  }
}

/**
 * AC1 at a one-pane size: the page has no horizontal scroll with either pane shown. Lesson pane first, so the
 * environment pane is left shown, as after `expectRunButtonHit`; leaves focus on the run button.
 */
async function expectNoPageOverflowInEachPane(
  page: Page,
  size: ViewportSize,
  state: string,
): Promise<void> {
  for (const paneTab of [lessonPaneTabLabel, environmentPaneTabLabel]) {
    await switchTab(page, paneTab).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
        message: `${state}, ${size.width}x${size.height}, ${paneTab} (AC1)`,
      })
      .toBe(size.width);
  }
  await runButton(page).focus();
}

/**
 * AC13 in the page's present state, without a reload, and AC1 at 320 px. Puts the viewport back; leaves focus on the
 * run button and, in one-pane mode, the environment pane selected.
 */
export async function expectRunButtonHitAtEverySize(page: Page, state: string): Promise<void> {
  const sizeBefore = page.viewportSize();
  for (const size of AC13_SIZES) {
    await page.setViewportSize(size);
    await expectRunButtonHit(page, size, state);
    if (size.width === AC1_WIDTH) await expectNoPageOverflowInEachPane(page, size, state);
  }
  if (sizeBefore !== null) await page.setViewportSize(sizeBefore);
}

/**
 * The check list neither scrolls inside itself nor ends past the window: a row word wider than its column grows the
 * list's `scrollWidth`, because overflow is visible all the way up.
 */
export async function expectCheckListInsideWindow(page: Page, message: string): Promise<void> {
  const overflow = await page.locator("ul:has(> li > [data-check-row])").evaluate((list) => ({
    inside: list.scrollWidth - list.clientWidth,
    isPastTheWindow: list.getBoundingClientRect().right > window.innerWidth,
  }));
  expect(overflow, message).toEqual({ inside: 0, isPastTheWindow: false });
}

export interface LessonTabState {
  /** The `id` of the selected lesson tab's trigger. */
  selectedTabId: string | null;
  /** The page URL's `?tab=`. */
  tabParam: string | null;
}

/**
 * AC18's two parts: the selected lesson tab and `?tab=`. The tab is read by its trigger id, not its text, which gains
 * hidden words while a run goes; through a CSS locator, because one-pane mode can hide the lesson pane and a role
 * locator skips hidden elements.
 */
export async function lessonTabState(page: Page): Promise<LessonTabState> {
  const selected = page.locator(
    `[role="tablist"][aria-label="${lessonTabsLabel}"] [role="tab"][aria-selected="true"]`,
  );
  return {
    selectedTabId: await selected.getAttribute("id"),
    tabParam: new URL(page.url()).searchParams.get("tab"),
  };
}

/**
 * `true` overrides `document.hidden`, `false` removes the override; each call then dispatches `visibilitychange`. No
 * way tried in Playwright 1.64.1's Chromium made `document.hidden` true, so this proves the page's listener and not
 * that a browser fires the event.
 */
export async function setTabHidden(page: Page, isHidden: boolean): Promise<void> {
  await page.evaluate((isTabHidden) => {
    if (isTabHidden) {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    } else {
      Reflect.deleteProperty(document, "hidden");
    }
    document.dispatchEvent(new Event("visibilitychange"));
  }, isHidden);
}

const SHOWN_TEXTS_KEY = "__e2eCheckStatusTexts";

export interface ShownText {
  text: string;
  /** `performance.now()` of the page when the text was rendered. */
  at: number;
}

function isShownText(value: unknown): value is ShownText {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "text") === "string" &&
    typeof Reflect.get(value, "at") === "number"
  );
}

/** Records every text the check status line changes to from now on; a second call starts over. */
export async function recordStatusLine(page: Page): Promise<void> {
  await statusLine(page).evaluate((line, key) => {
    const shown: { text: string; at: number }[] = [];
    Reflect.set(window, key, shown);
    let last = line.textContent ?? "";
    new MutationObserver(() => {
      const text = line.textContent ?? "";
      if (text === last) return;
      last = text;
      shown.push({ text, at: performance.now() });
    }).observe(line, { childList: true, characterData: true, subtree: true });
  }, SHOWN_TEXTS_KEY);
}

export async function shownTexts(page: Page): Promise<ShownText[]> {
  const shown = await page.evaluate((key): unknown => Reflect.get(window, key), SHOWN_TEXTS_KEY);
  if (!Array.isArray(shown) || !shown.every(isShownText)) {
    throw new Error("the check status line was not recorded");
  }
  return shown;
}

export async function shownTextValues(page: Page): Promise<string[]> {
  return (await shownTexts(page)).map(({ text }) => text);
}

export interface CheckStateReads {
  /** Check-state reads answered to the page so far. */
  count: number;
}

// Only the check state carries this key among the lesson page's server action answers.
const CHECK_STATE_KEY = "latestFinishedAttempt";

/**
 * Counts the check-state reads the page gets. Chromium keeps no body for a server action's answer, so the calls
 * (header `next-action`, posted to the page's own URL) go through a route that passes them on.
 */
export async function countCheckStateReads(
  page: Page,
  lesson: RepoLesson,
): Promise<CheckStateReads> {
  const reads: CheckStateReads = { count: 0 };
  await page.route(
    (url) => url.pathname === pathOf(lesson),
    (route) => forwardCheckStateRead(route, reads),
  );
  return reads;
}

/** The parts of a route `forwardCheckStateRead` uses, so a unit test can pass a route without a page. */
export type CheckStateRoute = Pick<Route, "fetch" | "fulfill" | "fallback"> & {
  request(): Pick<Request, "headers" | "method" | "url">;
};

/**
 * Passes a server action on and counts it when its answer is a check-state read. A failure is rethrown at once, so the
 * test fails on it rather than on a read that never came; the request carries the test user's session cookie, so only
 * a `RequestFailedError` leaves.
 */
export async function forwardCheckStateRead(
  route: CheckStateRoute,
  reads: CheckStateReads,
): Promise<void> {
  const request = route.request();
  if (request.headers()["next-action"] === undefined) {
    await route.fallback();
    return;
  }
  try {
    const response = await route.fetch();
    const body = await response.text();
    await route.fulfill({ response, body });
    if (body.includes(CHECK_STATE_KEY)) reads.count += 1;
  } catch (error: unknown) {
    throw new RequestFailedError(
      { method: request.method(), url: request.url(), failure: "could not be passed on" },
      error,
    );
  }
}

/**
 * Shows the tab until two more check-state reads were answered. The page issues no visibility read while one is
 * pending, so the second answer proves that the first one was applied.
 */
export async function showUntilReadApplied(page: Page, reads: CheckStateReads): Promise<void> {
  const before = reads.count;
  await expect
    .poll(
      async () => {
        await setTabHidden(page, true);
        await setTabHidden(page, false);
        return reads.count - before;
      },
      { message: "check-state reads after the tab was shown", timeout: ACTION_TIMEOUT_MS },
    )
    .toBeGreaterThanOrEqual(2);
}

/**
 * A check of the start stub failed, or route.fetch, response.text() or route.fulfill threw (wrapped, with the first
 * line of the throw's text in the message), so the stub aborted the armed server action instead of passing it on.
 * A throw of that abort is wrapped the same way.
 */
export class StartStubError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StartStubError";
  }
}

// Outside the lesson slug grammar `[a-z0-9]+(?:-[a-z0-9]+)*` (lesson-schema), so no lesson can ever carry this id and
// the forwarded action can never reach a real lesson. For the start, lookupWorkspaceKey answers `failed` before any
// write or launch.
const UNKNOWN_LESSON_ID = "E2E_no_such_lesson";
// `satisfies`, so a renamed result kind breaks typecheck rather than the e2e.
const HARMLESS_ANSWER = { kind: "failed" } satisfies StartCheckResult;
const CHECK_INTERVAL_MS = 100;
// Consecutive checks with no action in flight before the page counts as settled, as in practice-locked.spec.ts.
const QUIET_TICKS = 5;

export interface StartStub {
  /** Waits until no server action of the page has been in flight on `QUIET_TICKS` checks in a row. */
  settle(): Promise<void>;
  /** The stub takes the next server action of the page; every later one goes through. */
  arm(): void;
  /** Armed server actions answered with the stub's answer. */
  handled(): number;
  /** Why the stub aborted the armed server action, and any error of that abort. */
  errors: unknown[];
}

function isServerAction(request: Request, lesson: RepoLesson): boolean {
  return (
    request.method() === "POST" &&
    new URL(request.url()).pathname === pathOf(lesson) &&
    request.headers()["next-action"] !== undefined
  );
}

/** Listeners, not a route, so the count changes no request and cannot hide or delay one. */
function trackActionsInFlight(page: Page, lesson: RepoLesson): () => number {
  const inFlight = new Set<Request>();
  page.on("request", (request) => {
    if (isServerAction(request, lesson)) inFlight.add(request);
  });
  const settled = (request: Request): void => {
    inFlight.delete(request);
  };
  page.on("requestfinished", settled);
  page.on("requestfailed", settled);
  return () => inFlight.size;
}

async function settleActions(inFlight: () => number): Promise<void> {
  let quietTicks = 0;
  await expect
    .poll(
      () => {
        quietTicks = inFlight() === 0 ? quietTicks + 1 : 0;
        return quietTicks;
      },
      {
        message: "no server action of the page in flight on consecutive checks",
        timeout: ACTION_TIMEOUT_MS,
        intervals: [CHECK_INTERVAL_MS],
      },
    )
    .toBeGreaterThanOrEqual(QUIET_TICKS);
}

/**
 * Guards only against the zero- and three-argument actions: eleven actions of the lesson page take
 * `(courseId, lessonId)`, so this does not tell the start from them.
 */
function isLessonArguments(postData: string | null, lesson: RepoLesson): boolean {
  if (postData === null) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(postData);
  } catch {
    // A body that is not JSON is not the two arguments; the caller names it in its error.
    return false;
  }
  return (
    Array.isArray(parsed) &&
    parsed.length === 2 &&
    parsed[0] === lesson.view.courseId &&
    parsed[1] === lesson.view.id
  );
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

/**
 * Sends the action on for an unknown lesson and puts `answer` in place of the harmless answer it gets, so the reply
 * keeps Next's real framing and headers.
 */
async function answerArmedAction(
  route: Route,
  lesson: RepoLesson,
  answer: StartCheckResult,
): Promise<void> {
  const postData = route.request().postData();
  if (!isLessonArguments(postData, lesson)) {
    throw new StartStubError(
      `the armed server action's body was \`${String(postData)}\`, not the two lesson arguments ` +
        `[${lesson.view.courseId}, ${lesson.view.id}]`,
    );
  }
  const response = await route.fetch({
    postData: JSON.stringify([lesson.view.courseId, UNKNOWN_LESSON_ID]),
    timeout: ACTION_TIMEOUT_MS,
  });
  const text = await response.text();
  const harmless = JSON.stringify(HARMLESS_ANSWER);
  const count = occurrences(text, harmless);
  if (count !== 1) {
    throw new StartStubError(`the fetched answer held ${harmless} ${count} times, not once`);
  }
  // The new body has another length, and fulfill keeps a given content-length instead of counting the body.
  const headers = Object.fromEntries(
    Object.entries(response.headers()).filter(([name]) => name.toLowerCase() !== "content-length"),
  );
  await route.fulfill({
    response,
    body: text.replace(harmless, JSON.stringify(answer)),
    headers,
  });
}

/**
 * Answers the first server action of the lesson page after `arm()` with `answer`, built from the real answer of the
 * same action for an unknown lesson. Call it before `page.goto`, so the tracker sees every action of the page.
 */
export async function answerNextStart(
  page: Page,
  lesson: RepoLesson,
  answer: StartCheckResult,
): Promise<StartStub> {
  const inFlight = trackActionsInFlight(page, lesson);
  let isArmed = false;
  let handled = 0;
  const errors: unknown[] = [];
  await page.route(
    (url) => url.pathname === pathOf(lesson),
    async (route) => {
      if (!isArmed || !isServerAction(route.request(), lesson)) {
        await route.fallback();
        return;
      }
      isArmed = false;
      try {
        await answerArmedAction(route, lesson, answer);
        handled += 1;
      } catch (error: unknown) {
        // Reached by a failed check and by any throw of route.fetch, response.text() or route.fulfill. Aborted, never
        // continued: continuing would send the real start, which would be granted and count an attempt.
        // Only the first line and no `cause`: Playwright's message goes on with a call log of every request and
        // response header, and the armed action's headers carry the test user's session cookie, which must not reach
        // the CI log.
        errors.push(
          error instanceof StartStubError
            ? error
            : new StartStubError(
                `the armed server action could not be fetched or answered: ${firstLineOf(error)}`,
              ),
        );
        await route
          .abort()
          .catch((abortError: unknown) =>
            errors.push(
              new StartStubError(
                `the armed server action could not be aborted: ${firstLineOf(abortError)}`,
              ),
            ),
          );
      }
    },
  );
  return {
    settle: () => settleActions(inFlight),
    arm: () => {
      isArmed = true;
    },
    handled: () => handled,
    errors,
  };
}

export interface HeldStreams {
  /** The events URLs the page asked for. */
  urls: string[];
  /** Answers the held streams, and every later one, with 404. */
  refuse(): void;
  stop(): Promise<void>;
}

/** The events URL of a check run. */
export const CHECK_STREAM_URL = /\/attempts\/[^/]+\/events$/;

/** Leaves every result stream of the page without an answer until `refuse()`; none reaches the server. */
export async function holdCheckStreams(page: Page): Promise<HeldStreams> {
  const urls: string[] = [];
  let refuse: () => void = () => undefined;
  const isRefused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  await page.route(CHECK_STREAM_URL, async (route) => {
    urls.push(route.request().url());
    await isRefused;
    await route.fulfill({ status: 404 });
  });
  return { urls, refuse, stop: () => page.unroute(CHECK_STREAM_URL) };
}

/** Waits for a run's end on its events URL, past the page's own routes. */
export async function waitForRunEnd(page: Page, streamUrl: string): Promise<void> {
  await expect
    .poll(
      async () => {
        // The request carries the page's session cookie; expect.poll rethrows this at once.
        try {
          const response = await page.request.get(streamUrl, { timeout: CHECK_RUN_TIMEOUT_MS });
          return (await response.text()).includes('"type":"end"');
        } catch (error: unknown) {
          throw new RequestFailedError(
            { method: "GET", url: streamUrl, failure: "could not be read" },
            error,
          );
        }
      },
      { message: "the run's end on its stream", timeout: CHECK_RUN_TIMEOUT_MS },
    )
    .toBe(true);
}

/** Asks the workspace's own shell; the typed line holds no row the pattern matches. */
export async function hasWorkspacePython3(page: Page): Promise<boolean> {
  const pattern = /^python3-(\d+)$/;
  await runInTerminal(page, 'echo "python3-$(command -v python3 >/dev/null; echo $?)"');
  let exitCode: string | undefined;
  await expect
    .poll(
      async () => {
        exitCode = (await terminalRows(page))
          .map((row) => pattern.exec(row)?.[1])
          .find((code) => code !== undefined);
        return exitCode;
      },
      { message: "the shell said whether python3 exists", timeout: ACTION_TIMEOUT_MS },
    )
    .toBeDefined();
  return exitCode === "0";
}

/** The lesson's reference answers on one line, read from the repository so that no answer is written into a spec. */
async function referenceAnswers(lesson: RepoLesson): Promise<string> {
  const found = findLesson(await repoCourse(), lesson.view.id);
  if (found === undefined) throw new Error(`lesson ${lesson.view.id} is not visible`);
  const file = path.join(REPO_COURSE_ROOT, found.node.dir, "checks/reference/answers.json");
  const answers: unknown = JSON.parse(await readFile(file, "utf8"));
  return JSON.stringify(answers);
}

/**
 * Types the reference answers into answers.json and waits until the file has their size. A failed test's trace, which
 * CI uploads, holds the typed answers: fine only while the reference file itself is public.
 */
export async function writeReferenceAnswers(page: Page, lesson: RepoLesson): Promise<void> {
  const answers = await referenceAnswers(lesson);
  if (answers.includes("'")) throw new Error("the reference answers hold a single quote");
  const sizeWithNewline = Buffer.byteLength(answers) + 1;
  await runInTerminal(page, `printf '%s\\n' '${answers}' > answers.json`);
  await expectOutputRow(
    page,
    'echo "size-$(($(wc -c < answers.json)))"',
    `size-${sizeWithNewline}`,
  );
}
