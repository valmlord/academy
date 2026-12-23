import { type APIRequestContext, type APIResponse, expect, test } from "@playwright/test";
import {
  emailLabel,
  passwordLabel,
  signedOutNote,
  signInLabel,
  signInTitle,
  signOutLabel,
} from "../lib/copy";
import {
  credentials,
  SESSION_COOKIE,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";
import { RequestFailedError } from "./request-error";

// A fresh, signed-out context, so this test signs in through the UI and its own session is the one
// it ends; the request fixture then carries no cookie of the project's storage state either.
test.use({ storageState: { cookies: [], origins: [] } });

function pathAndQuery(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
}

class UnexpectedSessionBodyError extends Error {
  constructor(shape: string) {
    super(`get-session answered ${shape} where null or a session was expected`);
    this.name = "UnexpectedSessionBodyError";
  }
}

/** The shape of a body that is neither null nor a session, never a value of it. */
function shapeOf(body: unknown): string {
  if (Array.isArray(body)) return "an array";
  if (typeof body === "object") return "an object without a string user.email";
  return `a ${typeof body}`;
}

/**
 * The email of the user Better Auth finds a session for with this cookie value, or null: the
 * server's view, not the browser's. Only the email, because the get-session body holds
 * `session.token` and an assertion diff prints what it receives.
 */
async function sessionEmailFor(
  request: APIRequestContext,
  cookieValue: string,
): Promise<string | null> {
  const options = { headers: { cookie: `${SESSION_COOKIE}=${cookieValue}` } };
  let response: APIResponse;
  try {
    response = await request.get("/api/auth/get-session", options);
  } catch (error: unknown) {
    throw new RequestFailedError(
      {
        method: "GET",
        url: "/api/auth/get-session",
        failure: "threw (the session of a saved cookie value)",
      },
      error,
    );
  }
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  if (body === null) return null;
  const user = typeof body === "object" && "user" in body ? body.user : undefined;
  if (
    typeof user === "object" &&
    user !== null &&
    "email" in user &&
    typeof user.email === "string"
  ) {
    return user.email;
  }
  throw new UnexpectedSessionBodyError(shapeOf(body));
}

test("signing out ends the session on the server and lands on sign-in with the note (AC11, F3)", async ({
  page,
  context,
  request,
}) => {
  const { email, password } = credentials();
  await useOwnBucket(page);
  trackLoadFailures(page);
  await page.goto("/sign-in");
  await waitForHydration(
    page.getByLabel(emailLabel, { exact: true }),
    "sign-in form hydrated before input",
  );
  await page.getByLabel(emailLabel, { exact: true }).fill(email);
  await page.getByLabel(passwordLabel, { exact: true }).fill(password);
  await page.getByRole("button", { name: signInLabel }).click();
  await expect.poll(() => pathAndQuery(page.url())).toBe("/");
  // page.url() reads "/" when the new document is committed, which can be before its client
  // scripts have run (#180). The Enter below reaches the Radix trigger's handler only once the
  // button hydrated; the load event also fires when a script failed (#201), so it named no cause.
  const userButton = page.getByRole("button", { name: email, exact: true });
  await waitForHydration(userButton, "hydrated before the user menu");
  const old = (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE)?.value;
  if (old === undefined) throw new Error(`no ${SESSION_COOKIE} cookie after sign-in`);
  // Positive control: the saved value is a valid session, so the null at the end means revoked.
  expect(
    await sessionEmailFor(request, old),
    "the saved cookie value is a live session before sign-out",
  ).toBe(email);

  await userButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toContainText(email);
  await page.keyboard.press("Escape");
  await expect(userButton).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: signOutLabel }).click();

  await expect.poll(() => pathAndQuery(page.url())).toBe("/sign-in?signed-out=1");
  await expect(page.getByText(signedOutNote)).toBeVisible();
  await page.goto("/");
  expect(pathAndQuery(page.url())).toBe("/sign-in?next=%2F");
  await expect(page.getByRole("heading", { level: 1, name: signInTitle })).toBeVisible();
  const cookieNames = (await context.cookies()).map((cookie) => cookie.name);
  expect(cookieNames).not.toContain(SESSION_COOKIE);
  expect(
    await sessionEmailFor(request, old),
    "the saved cookie value finds no session after sign-out",
  ).toBeNull();
});
