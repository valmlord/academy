import type { Page, Request } from "@playwright/test";

// A client navigation to / held in the browser, so a spec can act while the dashboard's loading fallback
// shows. A module, not part of a spec: a spec that imports another spec runs that spec's tests too.

function isBoundaryPrefetchOfRoot(request: Request): boolean {
  const headers = request.headers();
  // Not the segment prefetch (next-router-segment-prefetch: /_tree): with only it ended, no fallback (#270 S1 race).
  return (
    new URL(request.url()).pathname === "/" &&
    headers.rsc === "1" &&
    headers["next-router-prefetch"] === "1" &&
    headers["next-router-segment-prefetch"] === undefined
  );
}

// Only the RSC request of the click (header `rsc: 1`, no `next-router-prefetch`) is held, after the prefetch of /
// that carries the loading boundary has ended. In a spike (Next 16.4.3, #270 S1 race) the fallback was drawn in every
// run where that prefetch ended before the click's request started, and the banner over an empty page in every run
// where it ended after. Call it before goto, because that prefetch ended before the hydration wait returned; it takes
// requestfailed as an end, because the fetch most often ended as net::ERR_ABORTED, fallback runs included.
export function boundaryPrefetchOfRootEnded(page: Page): Promise<void> {
  return Promise.race([
    page.waitForEvent("requestfinished", isBoundaryPrefetchOfRoot),
    page.waitForEvent("requestfailed", isBoundaryPrefetchOfRoot),
  ]).then(() => undefined);
}

export interface HeldNavigation {
  release(): void;
}

// Holds every RSC request of / that is not a prefetch (header `rsc: 1`, no `next-router-prefetch`) until release();
// any other request of / continues at once.
export async function holdClientNavigationToRoot(page: Page): Promise<HeldNavigation> {
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/",
    async (route) => {
      const headers = route.request().headers();
      if (headers.rsc === "1" && headers["next-router-prefetch"] === undefined) await released;
      await route.continue();
    },
  );
  return { release };
}
