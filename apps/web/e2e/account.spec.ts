import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  accountDeletedNotice,
  accountTitle,
  brandName,
  changeEmailLabel,
  changePasswordLabel,
  currentPasswordLabel,
  deleteAccountLabel,
  deleteDialogTitle,
  deleteLabel,
  emailChangeSentMessage,
  emailLabel,
  exitSectionHeading,
  myCoursesTitle,
  nameLabel,
  nameSavedMessage,
  newEmailLabel,
  newPasswordLabel,
  passwordChangedMessage,
  passwordLabel,
  passwordSectionHeading,
  profileHeading,
  saveLabel,
  signInLabel,
  wrongCredentialsMessage,
  wrongCurrentPasswordError,
  wrongPasswordError,
} from "../lib/copy";
import { ACCOUNT_PATH } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  createConfirmedUser,
  newTestUser,
  signInByApi,
  type TestUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";

// accounts.md F26-F29 end to end (#223 design 8.3): one fresh user, in order, ending with its deletion. Creates and
// deletes a user in the stack's database, so only on a disposable stack.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.describe.configure({ mode: "serial" });
test.use({ storageState: { cookies: [], origins: [] } });

let user: TestUser | undefined;

const DELETE_USER_PATH = "/api/auth/delete-user";

class NoAccountUserError extends Error {
  constructor() {
    super("the first test of account.spec.ts creates the user; it did not run or failed");
    this.name = "NoAccountUserError";
  }
}

function accountUser(): TestUser {
  if (user === undefined) throw new NoAccountUserError();
  return user;
}

/** Signs the spec's user in through the API and opens the account page, hydrated. */
async function openAccount(page: Page): Promise<void> {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  await signInByApi(page, address, accountUser());
  await page.goto(ACCOUNT_PATH);
  await waitForHydration(page.getByRole("link", { name: brandName }), "account page hydrated");
}

/** Opens the delete dialog and returns its password field, which has the focus. */
async function openDeleteDialog(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: deleteAccountLabel }).click();
  const dialog = page.getByRole("alertdialog", { name: deleteDialogTitle });
  await expect(dialog).toBeVisible();
  // Scoped: the password section's region carries the same name through its h2.
  const password = dialog.getByLabel(passwordLabel, { exact: true });
  await expect(password).toBeFocused();
  return password;
}

test("opens the account page from the user menu, which marks it current there", async ({
  page,
}) => {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  user = await createConfirmedUser(page, address);
  await page.goto("/");
  const menuButton = page.getByRole("banner").getByRole("button", { name: user.email });
  await waitForHydration(menuButton, "dashboard hydrated");

  await menuButton.click();
  await page.getByRole("menuitem", { name: accountTitle }).click();

  await expect.poll(() => new URL(page.url()).pathname).toBe(ACCOUNT_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(accountTitle);
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText([
    profileHeading,
    passwordSectionHeading,
    exitSectionHeading,
  ]);
  // Account AC2 (#525): the course list moved to my courses.
  await expect(page.getByRole("main").getByRole("region", { name: myCoursesTitle })).toHaveCount(0);
  await menuButton.click();
  await expect(page.getByRole("menuitem", { name: accountTitle })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("saves a new name", async ({ page }) => {
  await openAccount(page);

  await page.getByLabel(nameLabel, { exact: true }).fill("Anna Petrova");
  await page.getByRole("button", { name: saveLabel, exact: true }).click();

  await expect(page.getByRole("group", { name: nameSavedMessage })).toBeFocused();
});

test("requests an email change and keeps the current address until the link", async ({ page }) => {
  await openAccount(page);
  const newEmail = newTestUser().email;

  await page.getByLabel(newEmailLabel, { exact: true }).fill(newEmail);
  await page.getByRole("button", { name: changeEmailLabel }).click();

  await expect(page.getByRole("group", { name: emailChangeSentMessage(newEmail) })).toBeFocused();
  const profile = page.getByRole("region", { name: profileHeading });
  await expect(profile.getByText(accountUser().email, { exact: true })).toBeVisible();
});

test("refuses a wrong current password and clears that field", async ({ page }) => {
  await openAccount(page);

  await page.getByLabel(currentPasswordLabel, { exact: true }).fill("wrong-password-1");
  await page.getByLabel(newPasswordLabel, { exact: true }).fill("another-password-1");
  await page.getByRole("button", { name: changePasswordLabel }).click();

  const current = page.getByLabel(currentPasswordLabel, { exact: true });
  await expect(current).toHaveAccessibleDescription(wrongCurrentPasswordError);
  await expect(current).toHaveValue("");
  await expect(current).toBeFocused();
});

test("changes the password, which then signs in elsewhere", async ({ page, browser }) => {
  await openAccount(page);
  const changed = { ...accountUser(), password: `${accountUser().password}-changed` };

  await page.getByLabel(currentPasswordLabel, { exact: true }).fill(accountUser().password);
  await page.getByLabel(newPasswordLabel, { exact: true }).fill(changed.password);
  await page.getByRole("button", { name: changePasswordLabel }).click();

  await expect(page.getByRole("group", { name: passwordChangedMessage })).toBeFocused();
  await expect(page.getByLabel(currentPasswordLabel, { exact: true })).toHaveValue("");
  await expect(page.getByLabel(newPasswordLabel, { exact: true })).toHaveValue("");
  user = changed;
  const elsewhere = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const otherPage = await elsewhere.newPage();
    await signInByApi(otherPage, await useOwnBucket(otherPage), changed);
  } finally {
    await elsewhere.close();
  }
});

test("refuses a delete with a wrong password, and Esc keeps the account", async ({ page }) => {
  await openAccount(page);
  const password = await openDeleteDialog(page);

  await password.fill("wrong-password-1");
  await page.getByRole("button", { name: deleteLabel, exact: true }).click();

  await expect(password).toHaveAccessibleDescription(wrongPasswordError);
  await expect(password).toHaveValue("");
  await expect(password).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: deleteAccountLabel })).toBeFocused();
});

test("deletes the account with the password, after which it no longer signs in", async ({
  page,
}) => {
  await openAccount(page);
  const password = await openDeleteDialog(page);

  await password.fill(accountUser().password);
  // The delete answers only after every lesson's workspace is removed (lib/account/files.ts), which takes seconds on
  // a loaded machine, and the page navigates only after that answer; so the test waits for the answer itself rather
  // than letting the URL poll's 5 s run out while the request is in flight (#689).
  const deleteAnswer = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === DELETE_USER_PATH,
  );
  await page.getByRole("button", { name: deleteLabel, exact: true }).click();

  expect((await deleteAnswer).status(), "the delete-user answer").toBe(200);
  await expect.poll(() => new URL(page.url()).search).toBe("?deleted=1");
  await expect(page.getByText(accountDeletedNotice, { exact: true })).toBeVisible();
  await waitForHydration(page.getByRole("button", { name: signInLabel }), "sign-in hydrated");
  await page.getByLabel(emailLabel, { exact: true }).fill(accountUser().email);
  await page.getByLabel(passwordLabel, { exact: true }).fill(accountUser().password);
  await page.getByRole("button", { name: signInLabel }).click();
  await expect(page.getByRole("group", { name: wrongCredentialsMessage })).toBeFocused();
});
