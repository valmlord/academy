import { setTimeout as sleep } from "node:timers/promises";
import { expect, type Locator, type Page, type Request } from "@playwright/test";
import { retryLabel } from "../lib/copy";
import { isNavigationRequest } from "./held-navigation";

// A page refresh held in the browser (a retry's or the practice gate's), so a spec can move focus or press after the
// trigger and before the answer, and a check that focus stays put over a window. A module, not part of a spec: a
// spec that imports another spec runs that spec's tests too.

// Longer than the move takes once the answer arrived, which the control test measures in the same run: a move
// the guard should have stopped would land inside it too.
export const STAY_WINDOW_MS = 1000;
const FOCUS_CHECK_INTERVAL_MS = 100;

export interface HeldRefresh {
  heldCount(): number;
  release(): void;
}

// The refresh's RSC fetch of `path`; a document load, a script or a POST server action is not it, and a Link
// prefetch of the path is not it either (next-router-prefetch set).
function isRefreshOf(request: Request, path: string): boolean {
  return (
    new URL(request.url()).pathname === path &&
    request.method() === "GET" &&
    request.resourceType() === "fetch" &&
    isNavigationRequest(request)
  );
}

/** Holds every refresh fetch of `path` until release(); any other request of that path goes on at once. */
export async function holdRefresh(page: Page, path: string): Promise<HeldRefresh> {
  let heldCount = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (!isRefreshOf(route.request(), path)) {
        await route.fallback();
        return;
      }
      heldCount += 1;
      await gate;
      await route.continue();
    },
  );
  return { heldCount: () => heldCount, release };
}

// One check per interval, not toBeFocused: that retries until it passes, so it passes on the first poll that
// sees focus there and cannot see a move later in the window; `{ timeout: 0 }` turns its timeout off rather than
// making it a single check.
export async function expectFocusKept(locator: Locator, ms: number): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += FOCUS_CHECK_INTERVAL_MS) {
    expect(await locator.evaluate((element) => element === document.activeElement)).toBe(true);
    await sleep(FOCUS_CHECK_INTERVAL_MS);
  }
  expect(await locator.evaluate((element) => element === document.activeElement)).toBe(true);
}

/** expectFocusKept for a text: one read per interval, so a write that lands inside the window goes red. */
export async function expectTextKept(locator: Locator, text: string, ms: number): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += FOCUS_CHECK_INTERVAL_MS) {
    expect(await locator.textContent()).toBe(text);
    await sleep(FOCUS_CHECK_INTERVAL_MS);
  }
  expect(await locator.textContent()).toBe(text);
}

/**
 * Presses the retry button with the answer held and checks the hold caught exactly the refresh of `path`. `answerArrived`
 * settles when the released refresh's status and headers arrive, not when its body ends: Playwright's body-end wait on
 * the response does not reliably resolve after `route.continue()` of a held refresh, so waiting for it can hang the test.
 */
export async function pressRetryHeld(
  page: Page,
  path: string,
  hold: HeldRefresh,
): Promise<{ answerArrived: Promise<void> }> {
  const responseDone = page.waitForResponse((response) => isRefreshOf(response.request(), path));
  await page.getByRole("main").getByRole("button", { name: retryLabel }).click();
  await expect.poll(hold.heldCount).toBe(1);
  const answerArrived = responseDone.then(() => undefined);
  return { answerArrived };
}
