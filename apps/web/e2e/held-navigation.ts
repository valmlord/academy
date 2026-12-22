import type { BrowserContext, Page, Request } from "@playwright/test";
import { READ_HOLD_COOKIE } from "../lib/e2e-read-hold";
import { baseURL } from "../playwright.config";

// Holds of a navigation for the specs: the full prefetch of its target in the browser, and the dashboard read on the
// server (ADR-0008 item 9 as amended by #359, compose.e2e-hold.yaml). "Boundary prefetch" is #270's name for the full prefetch of / (it carried loading.tsx's
// boundary then; #334 removed that file). A module, not part of a spec: a spec that imports another spec runs that
// spec's tests too.

// Long enough for F6 or a full-page screenshot in the loading state; the server accepts at most READ_HOLD_MAX_MS
// (lib/e2e-read-hold.ts, #359).
export const LOADING_STATE_HOLD_MS = 5_000;

// A wait for the content after a held read allows the hold plus this: the slowest click-to-content #334's research
// saw, read not held and under load, was 896 ms.
export const HOLD_RELEASE_MARGIN_MS = 5_000;

// Test timeout of a spec that holds the read: the bounded waits sum to 36 s in the #309 focus test and to 40 s in an
// AC68 handover reached by a client navigation (25 s by a document load), above Playwright's default 30 s. On top
// come the waits with no timeout of their own (the config sets no navigation timeout): goto in both, the prefetch
// wait in the first, waitForURL in a client arrival.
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

// The request #270 S1 timed its race against, and the one AC68's cases end or hold (#334).
function isBoundaryPrefetchOfRoot(request: Request): boolean {
  return new URL(request.url()).pathname === "/" && isFullPrefetch(request);
}

// Resolves when the boundary prefetch of / has ended, finished or failed: in #270's spike it most often ended as
// net::ERR_ABORTED. Call it before goto: there it ended before the hydration wait returned. A spec that awaits it
// before the press takes AC68's "prefetch ended" path, the one #334 measured with the read held (loading state from
// the first chunk).
export function boundaryPrefetchOfRootEnded(page: Page): Promise<void> {
  return Promise.race([
    page.waitForEvent("requestfinished", isBoundaryPrefetchOfRoot),
    page.waitForEvent("requestfailed", isBoundaryPrefetchOfRoot),
  ]).then(() => undefined);
}

// Set right before the press, so only requests sent after it carry it; the context is the test's own.
export async function holdDashboardRead(context: BrowserContext, ms: number): Promise<void> {
  await context.addCookies([{ name: READ_HOLD_COOKIE, value: String(ms), url: baseURL }]);
}

export interface BoundaryPrefetches {
  started(): number;
  inFlight(): number;
}

// Counts the page's boundary prefetches of /; register it before goto.
export function trackBoundaryPrefetchesOfRoot(page: Page): BoundaryPrefetches {
  let started = 0;
  let ended = 0;
  page.on("request", (request) => {
    if (isBoundaryPrefetchOfRoot(request)) started += 1;
  });
  const end = (request: Request): void => {
    if (isBoundaryPrefetchOfRoot(request)) ended += 1;
  };
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  return { started: () => started, inFlight: () => started - ended };
}

// AC68's early case as #334 read it (#350): the boundary prefetch of / has not ended at the activation and ends when
// the activation's own request goes out. Released 1 s after the click instead, Next 16.4.5 waits for it before
// committing (render-tree.js:671-690): on main at 283d6e6 the first dashboard frame came after 1 s, past LD3, in
// 18 of 18 runs (#449). With prefetch={false} on both top bar links no prefetch of / was sent, so nothing was held,
// and that frame came by 102 ms in 18 of 18 runs (#449). The links keep their prefetch: AC68's cases by a document
// load need one to end or hold.
export async function holdBoundaryPrefetchOfRootUntilNavigation(
  page: Page,
): Promise<{ release(): void }> {
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/",
    async (route) => {
      const request = route.request();
      if (isBoundaryPrefetchOfRoot(request)) await released;
      else if (isNavigationRequest(request)) release();
      await route.continue();
    },
  );
  return { release };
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
