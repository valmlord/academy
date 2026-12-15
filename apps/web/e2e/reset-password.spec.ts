import { users, verifications } from "@academy/db";
import { expect, type Page, test } from "@playwright/test";
import { and, eq, like } from "drizzle-orm";
import {
  emailLabel,
  forgotPasswordLabel,
  newPasswordLabel,
  passwordLabel,
  passwordResetNotice,
  resetLinkInvalidMessage,
  resetSentText,
  savePasswordLabel,
  sendLinkLabel,
  signInLabel,
} from "../lib/copy";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  createConfirmedUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";

// accounts.md F25 end to end (#223 design 8.3). Creates a user in the stack's database, so only on a disposable
// stack; the mailed link is rebuilt from the token Better Auth stored.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });

const RESET_IDENTIFIER_PREFIX = "reset-password:";

class NoResetTokenError extends Error {
  constructor(email: string) {
    super(`no reset-password verification row for ${email}`);
    this.name = "NoResetTokenError";
  }
}

/** The token of the user's reset request, from the row Better Auth keeps as `reset-password:<token>`. */
async function resetToken(email: string): Promise<string> {
  const rows = await withDatabase((db) =>
    db
      .select({ identifier: verifications.identifier })
      .from(verifications)
      .innerJoin(users, eq(users.id, verifications.value))
      .where(
        and(eq(users.email, email), like(verifications.identifier, `${RESET_IDENTIFIER_PREFIX}%`)),
      ),
  );
  const identifier = rows[0]?.identifier;
  if (identifier === undefined) throw new NoResetTokenError(email);
  return identifier.slice(RESET_IDENTIFIER_PREFIX.length);
}

function mailLink(token: string): string {
  return `/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent("/reset-password")}`;
}

async function hydrated(page: Page, submitLabel: string): Promise<void> {
  await waitForHydration(page.getByRole("button", { name: submitLabel }), "hydrated");
}

test("resets the password through the mailed link, which then works no more", async ({ page }) => {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  const user = await createConfirmedUser(page, address, { isSignedIn: false });
  const newPassword = `${user.password}-new`;
  await page.goto("/sign-in");
  await hydrated(page, signInLabel);

  await page.getByRole("link", { name: forgotPasswordLabel }).click();
  await hydrated(page, sendLinkLabel);
  await page.getByLabel(emailLabel, { exact: true }).fill(user.email);
  await page.getByRole("button", { name: sendLinkLabel }).click();
  await expect(page.getByRole("group", { name: resetSentText(user.email) })).toBeFocused();

  const token = await resetToken(user.email);
  await page.goto(mailLink(token));
  await hydrated(page, savePasswordLabel);
  await expect(page.getByRole("heading", { level: 2, name: newPasswordLabel })).toBeVisible();
  await page.getByLabel(newPasswordLabel, { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: savePasswordLabel }).click();

  await expect.poll(() => new URL(page.url()).search).toBe("?reset=1");
  await expect(page.getByText(passwordResetNotice, { exact: true })).toBeVisible();
  await hydrated(page, signInLabel);
  await page.getByLabel(emailLabel, { exact: true }).fill(user.email);
  await page.getByLabel(passwordLabel, { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: signInLabel }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");

  await page.goto(mailLink(token));
  await expect(page.getByRole("group", { name: resetLinkInvalidMessage })).toBeFocused();
});
