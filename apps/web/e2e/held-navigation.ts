import type { BrowserContext, Page, Request } from "@playwright/test";
import { READ_HOLD_COOKIE } from "../lib/e2e-read-hold";
import { baseURL } from "../playwright.config";

// Holds of a navigation to / for the specs: the dashboard read on the server (ADR-0008 item 9 as amended by #359,
// compose.e2e-hold.yaml). "Boundary prefetch" is #270's name for the full prefetch of / (it carried loading.tsx's
// boundary then; #334 removed that file). A module, not part of a spec: a spec that imports another spec runs that
// spec's tests too.

// Long enough for F6 or a full-page screenshot in the loading state; the server accepts at most READ_HOLD_MAX_MS
// (lib/e2e-read-hold.ts, #359).
export const LOADING_STATE_HOLD_MS = 5_000;

// A wait for the content after a held read allows the hold plus this: the slowest click-to-content #334's research
// saw, read not held and under load, was 896 ms.
export const HOLD_RELEASE_MARGIN_MS = 5_000;

// Test timeout of a spec that holds the read: the #309 focus test's bounded waits sum to 36 s, plus goto and the
// prefetch wait, above Playwright's default 30 s.
export const HELD_TEST_TIMEOUT_MS = 60_000;

function isBoundaryPrefetchOfRoot(request: Request): boolean {
  const headers = request.headers();
  // The full prefetch of /, not the segment prefetch (next-router-segment-prefetch: /_tree): the request #270 S1
  // timed its race against.
  return (
    new URL(request.url()).pathname === "/" &&
    headers.rsc === "1" &&
    headers["next-router-prefetch"] === "1" &&
    headers["next-router-segment-prefetch"] === undefined
  );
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
