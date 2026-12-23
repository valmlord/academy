import { expect, type Page, test } from "@playwright/test";
import {
  checkEmailTitle,
  emailLabel,
  linkExpiredMessage,
  nameLabel,
  notConfirmedMessage,
  passwordLabel,
  resendLabel,
  resentMessage,
  signInLabel,
  signUpLabel,
  signUpSentText,
  verifiedNotice,
} from "../lib/copy";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  confirmEmail,
  newTestUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";
import { expectNoHorizontalScrollEverywhere, SWEEP_TIMEOUT_MS } from "./scroll-sweep";

// accounts.md F23-F24 end to end (#223 design 8.3). Creates users in the stack's database, so only on a disposable
// stack; the mailed link is replaced by an SQL confirm, because the spec cannot read the web log.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

async function openHydrated(page: Page, path: string, submitLabel: string): Promise<void> {
  await page.goto(path);
  await waitForHydration(page.getByRole("button", { name: submitLabel }), `${path} hydrated`);
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel(emailLabel, { exact: true }).fill(email);
  await page.getByLabel(passwordLabel, { exact: true }).fill(password);
  await page.getByRole("button", { name: signInLabel }).click();
}

test("signs up, resends the mail, is refused until confirmed, then signs in", async ({ page }) => {
  const user = newTestUser();
  await openHydrated(page, "/sign-up", signUpLabel);

  await page.getByLabel(nameLabel, { exact: true }).fill(user.name);
  await page.getByLabel(emailLabel, { exact: true }).fill(user.email);
  await page.getByLabel(passwordLabel, { exact: true }).fill(user.password);
  await page.getByRole("button", { name: signUpLabel }).click();

  const sent = page.getByRole("group", { name: checkEmailTitle });
  await expect(sent).toBeFocused();
  await expect(sent).toHaveAccessibleDescription(signUpSentText(user.email));
  await page.getByRole("button", { name: resendLabel }).click();
  await expect(page.getByRole("group", { name: resentMessage })).toBeFocused();

  await openHydrated(page, "/sign-in", signInLabel);
  await signIn(page, user.email, user.password);
  const refused = page.getByRole("group", { name: notConfirmedMessage });
  await expect(refused).toBeFocused();
  await expect(refused.getByRole("button", { name: resendLabel })).toBeVisible();

  await confirmEmail(user.email);
  await page.getByLabel(passwordLabel, { exact: true }).fill(user.password);
  await page.getByRole("button", { name: signInLabel }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
});

test("shows the confirmed notice without focus after the mail link", async ({ page }) => {
  await openHydrated(page, "/sign-in?verified=1", signInLabel);

  await expect(page.getByText(verifiedNotice, { exact: true })).toBeVisible();
  await expect(page.getByLabel(emailLabel, { exact: true })).toBeFocused();
});

test("shows the expired-link error instead of the notice when the link carries an error", async ({
  page,
}) => {
  await openHydrated(page, "/sign-in?verified=1&error=TOKEN_EXPIRED", signInLabel);

  await expect(page.getByRole("group", { name: linkExpiredMessage })).toBeFocused();
  await expect(page.getByText(verifiedNotice, { exact: true })).toHaveCount(0);
});

test("has no horizontal scroll at any sweep width in either theme (AC6)", async ({ page }) => {
  test.setTimeout(SWEEP_TIMEOUT_MS);
  await openHydrated(page, "/sign-up", signUpLabel);

  await expectNoHorizontalScrollEverywhere(page, "/sign-up");
});
