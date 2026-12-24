import { expect, type Page, type Route } from "@playwright/test";

// One server action of a page, held on its way to the server, then let through or cut off.

export interface ActionHold {
  /** Holds the next server action the page posts, and only that one. */
  arm(): void;
  held: Route[];
  release(): Promise<void>;
  /** Ends every held request with a network failure: the action's promise rejects in the page. */
  abort(): Promise<void>;
}

/**
 * Only the first action after `arm()` is held: the idle read and the agent key read must not wait behind the
 * test's hold. Every other request falls back, so `useOwnBucket` still applies. `release()` never unroutes:
 * `page.unroute` hands a held route on, and a `continue()` after it throws "Route is already handled!".
 */
export async function holdServerActions(page: Page): Promise<ActionHold> {
  const held: Route[] = [];
  let isArmed = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (isArmed && request.method() === "POST" && request.headers()["next-action"] !== undefined) {
      isArmed = false;
      held.push(route);
      return;
    }
    await route.fallback();
  });
  const settle = async (end: (route: Route) => Promise<void>): Promise<void> => {
    isArmed = false;
    // Settled, not awaited one by one: a route whose page is gone can no longer be handled.
    await Promise.allSettled(held.splice(0).map(end));
  };
  return {
    arm: () => {
      isArmed = true;
    },
    held,
    release: () => settle((route) => route.continue()),
    abort: () => settle((route) => route.abort()),
  };
}

/**
 * Presses with the hold armed and waits until the pressed action is held. `isIntended` reads the action's
 * body, because the page posts others by itself (the idle read) and one of them may come first.
 */
export async function holdPressedAction(
  hold: ActionHold,
  press: () => Promise<void>,
  isIntended: (body: string) => boolean,
  what: string,
): Promise<void> {
  hold.arm();
  await press();
  await expect.poll(() => hold.held.length, { message: `${what}: no action was held` }).toBe(1);
  const body = hold.held[0]?.request().postData() ?? "";
  expect(isIntended(body), `${what}: another action was held, with the body ${body}`).toBe(true);
}
