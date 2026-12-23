import type { Page, Request } from "@playwright/test";
import { baseURL } from "../playwright.config";

// Counts of the requests a page sends for one path, for the #646 prefetch checks. A module, not part of a spec: a
// spec that imports another spec runs that spec's tests too.

export interface RequestWatch {
  count(): number;
  /** One line per request seen, for the message of a failed count. */
  lines(): string[];
}

// The window #449 waited after each hover and touch before it read the requests.
export const PREFETCH_SETTLE_MS = 1_500;

// Test timeout of a prefetch check. With Playwright's default 5 s per expect, and up to 1 s of idle after each
// hydration wait (fixtures.ts IDLE_WAIT_TIMEOUT_MS), the bounded waits of home-links-prefetch.spec.ts are: the link's
// hydration 6, in the Sheet tests also the menu button's hydration 6 and the dialog 5, the control poll after the
// load 5, the settle 1.5, the action on the link to / with its settle (hover 1.5, touch 1.5 + 1.5 = 3), the action
// on the control link (hover 0, touch 1.5), the control poll after it 5 and the settle 1.5. Worst case, the touch
// Sheet test: 6 + 6 + 5 + 5 + 1.5 + 3 + 1.5 + 5 + 1.5 = 34.5 s, above Playwright's default 30 s (hover Sheet 31.5;
// header and sidebar touch 23.5, hover 20.5). On top come the waits with no bound at all: playwright.config.ts sets
// neither actionTimeout nor navigationTimeout, and Playwright's default for both is 0 (no limit). Every call in these
// tests and their helpers whose timeout defaults to 0, or that takes no timeout, has no bound of its own, such as
// goto, hovers and clicks, the clock and CDP session calls, or the stage's docker calls in PF-retry
// (course-states.spec.ts); this test timeout is what ends them.
export const PREFETCH_CHECK_TIMEOUT_MS = 60_000;

const APP_ORIGIN = new URL(baseURL).origin;

function isAppRequestFor(request: Request, path: string): boolean {
  const url = new URL(request.url());
  return url.origin === APP_ORIGIN && url.pathname === path;
}

/**
 * Every request for `path`, whatever its headers. A spec that never navigates to `path` sees only prefetches here:
 * of every next-router-prefetch value, and of Next's Full strategy, which sends no such header
 * (held-navigation.ts, isNavigationRequest).
 */
export function isRequestForPath(path: string): (request: Request) => boolean {
  return (request) => isAppRequestFor(request, path);
}

/** A request for `path` that carries next-router-prefetch, whatever its value. */
export function isPrefetchOfPath(path: string): (request: Request) => boolean {
  return (request) =>
    isAppRequestFor(request, path) && request.headers()["next-router-prefetch"] !== undefined;
}

/** Register it before goto, so the document load's requests count too. */
export function watchRequests(page: Page, matches: (request: Request) => boolean): RequestWatch {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (!matches(request)) return;
    const headers = request.headers();
    seen.push(
      `${request.method()} ${request.url()} next-router-prefetch=${headers["next-router-prefetch"] ?? "-"} next-router-segment-prefetch=${headers["next-router-segment-prefetch"] ?? "-"}`,
    );
  });
  return { count: () => seen.length, lines: () => [...seen] };
}
