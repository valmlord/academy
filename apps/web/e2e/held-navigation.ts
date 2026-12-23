import type { BrowserContext, Page, Request } from "@playwright/test";
import { READ_HOLD_COOKIE } from "../lib/e2e-read-hold";
import { baseURL } from "../playwright.config";

// Holds of a navigation for the specs: a failing full prefetch of its target in the browser (#426), and the dashboard
// read on the server (ADR-0008 item 9 as amended by #359, compose.e2e-hold.yaml). A module, not part of a spec: a spec
// that imports another spec runs that spec's tests too.

// Long enough for F6 or a full-page screenshot in the loading state; the server accepts at most READ_HOLD_MAX_MS
// (lib/e2e-read-hold.ts, #359).
export const LOADING_STATE_HOLD_MS = 5_000;

// A wait for the content after a held read allows the hold plus this: the slowest click-to-content #334's research
// saw, read not held and under load, was 896 ms.
export const HOLD_RELEASE_MARGIN_MS = 5_000;

// Test timeout of a spec that holds the read. With Playwright's default 5 s per expect, and up to 1 s of idle after
// each hydration wait (fixtures.ts IDLE_WAIT_TIMEOUT_MS), the bounded waits sum to 37 s in the #309 focus test and to
// at most 48 s in an AC68 handover (the lesson page reached by a client navigation; 21 to 32 s by a document load),
// above Playwright's default 30 s. On top come the waits with no bound at all: playwright.config.ts sets neither
// actionTimeout nor navigationTimeout, and Playwright's default for both is 0 (no limit). Every call in these specs
// and their helpers whose timeout defaults to 0, or that takes no timeout, has no bound of its own, such as goto,
// clicks and key presses, waitForURL, page.evaluate and locator.evaluate; this test timeout is what ends them.
export const HELD_TEST_TIMEOUT_MS = 60_000;

// AC68: the dashboard read is held 3 s after the request reaches it.
export const HANDOVER_READ_HOLD_MS = 3_000;

// The full prefetch of a page, not the segment prefetch (next-router-segment-prefetch: /_tree).
function isFullPrefetch(request: Request): boolean {
  const headers = request.headers();
  return (
    headers.rsc === "1" &&
    headers["next-router-prefetch"] === "1" &&
    headers["next-router-segment-prefetch"] === undefined
  );
}

// A navigation's own RSC request: rsc 1 and no next-router-prefetch. Next's prefetches send that header: 1 on the
// loading-boundary prefetch (what isFullPrefetch matches) and on the /_tree and segment data prefetches, 2 or 3 on the
// PPR-runtime and runtime-shell ones. A FetchStrategy.Full prefetch sends rsc 1 and no header (Next 16.4.5
// segment-cache/cache.js:1680-1683), so headers cannot tell it from a navigation; only prefetch={true}, a FULL
// router.prefetch, or a hover or touch on a Link with unstable_dynamicOnHover while experimental.dynamicOnHover is
// set (components/links.js:243-245) sends one, and the app uses none of them.
export function isNavigationRequest(request: Request): boolean {
  const headers = request.headers();
  return headers.rsc === "1" && headers["next-router-prefetch"] === undefined;
}

// Set right before the press, so only requests sent after it carry it; the context is the test's own.
export async function holdDashboardRead(context: BrowserContext, ms: number): Promise<void> {
  await context.addCookies([{ name: READ_HOLD_COOKIE, value: String(ms), url: baseURL }]);
}

export interface HeldPrefetch {
  isHeld(): boolean;
}

// #426: holds the full prefetch of `path` and fails it when the navigation's own request for `path` goes out, so a
// click made while it is held meets a prefetch in flight that then fails. Register it before goto.
export async function failFullPrefetchAtNavigation(
  page: Page,
  path: string,
): Promise<HeldPrefetch> {
  let isHeld = false;
  let navigate = (): void => {};
  const navigated = new Promise<void>((resolve) => {
    navigate = resolve;
  });
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const request = route.request();
      if (isFullPrefetch(request)) {
        isHeld = true;
        await navigated;
        isHeld = false;
        await route.abort("connectionreset");
        return;
      }
      if (isNavigationRequest(request)) navigate();
      await route.continue();
    },
  );
  return { isHeld: () => isHeld };
}
