import { randomUUID } from "node:crypto";
import { createDb, type Database, users } from "@academy/db";
import { type APIResponse, expect, type Locator, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { skipLinkLabel } from "../lib/copy";
import { baseURL } from "../playwright.config";
import { RequestFailedError } from "./request-error";

export const SESSION_COOKIE = "better-auth.session_token";

export class MissingSeedCredentialsError extends Error {
  constructor(variable: string) {
    super(`${variable} is not set: export it or put it in the root .env (the seeded user, README)`);
    this.name = "MissingSeedCredentialsError";
  }
}

/** The seeded user's credentials (SEED_EMAIL / SEED_PASSWORD), the same values `pnpm seed` used. */
export function credentials(): { email: string; password: string } {
  const email = process.env.SEED_EMAIL;
  const password = process.env.SEED_PASSWORD;
  if (email === undefined || email === "") throw new MissingSeedCredentialsError("SEED_EMAIL");
  if (password === undefined || password === "") {
    throw new MissingSeedCredentialsError("SEED_PASSWORD");
  }
  return { email, password };
}

let bucket = 0;

/**
 * Gives this test its own Better Auth rate-limit bucket (always on): the sign-in limit (3 attempts per
 * 10 s per address) and the get-session read every page load makes are both counted per address. Every
 * request to /api/auth/ carries an X-Forwarded-For unique to the test, which Better Auth trusts when it
 * is the only value (ADR-0008 residual risks). Returns the address, for the test's own API requests.
 */
export async function useOwnBucket(page: Page): Promise<string> {
  bucket += 1;
  const address = `10.29.${process.pid % 200}.${bucket % 250}`;
  await page.route("**/api/auth/**", async (route) => {
    await route.continue({
      headers: { ...route.request().headers(), "x-forwarded-for": address },
    });
  });
  return address;
}

export class MissingDatabaseUrlError extends Error {
  constructor() {
    super("DATABASE_URL is not set: the account specs read and confirm users (CI sets it)");
    this.name = "MissingDatabaseUrlError";
  }
}

/** Runs `use` with a connection to the stack's database (DATABASE_URL), closed afterwards. */
export async function withDatabase<T>(use: (db: Database) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url === "") throw new MissingDatabaseUrlError();
  const handle = createDb(url);
  try {
    return await use(handle.db);
  } finally {
    await handle.close();
  }
}

export interface TestUser {
  name: string;
  email: string;
  password: string;
}

/** A fresh address of the reserved example.com domain, so specs never meet another run's user. */
export function newTestUser(): TestUser {
  const id = randomUUID();
  return { name: "Anna", email: `e2e-${id}@example.com`, password: `e2e-password-${id}` };
}

function authHeaders(address: string): Record<string, string> {
  return { origin: new URL(baseURL).origin, "x-forwarded-for": address };
}

/** Marks the user's address confirmed by SQL, as the mailed link would (#223 design 8.3). */
export async function confirmEmail(email: string): Promise<void> {
  await withDatabase((db) =>
    db.update(users).set({ emailVerified: true }).where(eq(users.email, email)),
  );
}

/** Signs `user` in through the API; the session cookie lands in the page's context. */
export async function signInByApi(page: Page, address: string, user: TestUser): Promise<void> {
  const options = {
    data: { email: user.email, password: user.password },
    headers: authHeaders(address),
  };
  let response: APIResponse;
  try {
    response = await page.request.post("/api/auth/sign-in/email", options);
  } catch (error: unknown) {
    throw new RequestFailedError(
      {
        method: "POST",
        url: "/api/auth/sign-in/email",
        failure: `threw (sign-in of ${user.email})`,
      },
      error,
    );
  }
  expect(response.status(), `sign-in status of ${user.email}`).toBe(200);
}

/**
 * Signs a new user up through the API, confirms the address by SQL and, unless `isSignedIn` is false, signs it in
 * into the page's context. Only on a disposable stack: it writes a user into the stack's database.
 */
export async function createConfirmedUser(
  page: Page,
  address: string,
  { isSignedIn = true }: { isSignedIn?: boolean } = {},
): Promise<TestUser> {
  const user = newTestUser();
  const options = {
    data: { ...user, callbackURL: "/sign-in?verified=1" },
    headers: authHeaders(address),
  };
  let response: APIResponse;
  try {
    response = await page.request.post("/api/auth/sign-up/email", options);
  } catch (error: unknown) {
    throw new RequestFailedError(
      {
        method: "POST",
        url: "/api/auth/sign-up/email",
        failure: `threw (sign-up of ${user.email})`,
      },
      error,
    );
  }
  expect(response.status(), `sign-up status of ${user.email}`).toBe(200);
  await confirmEmail(user.email);
  if (isSignedIn) await signInByApi(page, address, user);
  return user;
}

type LoadFailures = { scripts: string[]; pageErrors: string[] };
const loadFailures = new WeakMap<Page, LoadFailures>();

/**
 * Records the page's failed script requests and page errors (a ChunkLoadError lands there), so a hydration
 * wait that fails can name the client chunk that never ran. Call it before the page's first navigation.
 */
export function trackLoadFailures(page: Page): void {
  if (loadFailures.has(page)) return;
  const failures: LoadFailures = { scripts: [], pageErrors: [] };
  loadFailures.set(page, failures);
  page.on("requestfailed", (request) => {
    if (request.resourceType() !== "script") return;
    failures.scripts.push(`${request.url()} ${request.failure()?.errorText ?? "no error text"}`);
  });
  page.on("pageerror", (error) => failures.pageErrors.push(error.message));
}

// Headless Chromium may grant no idle period at all on a page that stays still, so a bare requestIdleCallback
// waited out the whole test timeout (#531 S-draft, 3 of 4 runs). With the timeout the callback runs at the latest
// about a second after the request. React's scheduler runs a commit's passive effects in a task queued right after
// the commit, so they have run by then unless the main thread stayed busy for that whole second.
const IDLE_WAIT_TIMEOUT_MS = 1_000;

/**
 * Waits until `target` matches exactly one element React hydrated (an own __reactFiber$ key, an internal
 * detail), then one idle period so the commit's passive effects (key listeners, Radix tab stops) have run, or
 * IDLE_WAIT_TIMEOUT_MS if the browser grants none.
 * evaluateAll neither waits nor throws on zero or several matches, so the poll always gets a verdict. The
 * failures are "in this test" because they include requests a later navigation aborted.
 */
export async function waitForHydration(target: Locator, what: string): Promise<void> {
  const verdict = async (): Promise<string> => {
    const isHydrated = await target.evaluateAll((nodes) =>
      nodes.map((node) => Object.keys(node).some((key) => key.startsWith("__reactFiber$"))),
    );
    if (isHydrated.length === 1 && isHydrated[0] === true) return "hydrated";
    const notHydrated = `not hydrated (${isHydrated.length} matching elements)`;
    const failures = loadFailures.get(target.page());
    if (failures === undefined) return `${notHydrated}; page not tracked`;
    return `${notHydrated}; failed script requests in this test: ${JSON.stringify(failures.scripts)}; page errors: ${JSON.stringify(failures.pageErrors)}`;
  };
  await expect.poll(verdict, { message: what }).toBe("hydrated");
  await target
    .page()
    .evaluate(
      (timeout) => new Promise<void>((done) => requestIdleCallback(() => done(), { timeout })),
      IDLE_WAIT_TIMEOUT_MS,
    );
}

/**
 * Presses the skip link, the page's first Tab stop, and checks that its entry has the browser's null state: an
 * entry made before hydration gets Next's state at hydration, and a Back to it would pass by Next's restore.
 */
export async function pressSkipLink(page: Page): Promise<void> {
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: skipLinkLabel })).toBeFocused();
  await page.keyboard.press("Enter");
  expect(
    await page.evaluate(() => ({ hash: window.location.hash, state: window.history.state })),
    "the skip link's entry",
  ).toEqual({ hash: "#main", state: null });
}
