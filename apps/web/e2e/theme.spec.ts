import { expect, type Locator, type Page, test } from "@playwright/test";
import { darkSchemeLabel } from "../lib/copy";
import { lessonPath } from "../lib/routes";
import { THEME_STORAGE_KEY } from "../lib/theme";
import { STORAGE_STATE } from "../playwright.config";
import { repoLessons } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { setTheme, storeTheme } from "./theme";

// The app's scheme is the stored choice of the header theme toggle, never the OS scheme
// (frame-and-steps.md A525-9, F30.5; design/system/README.md "Dark-mode rules").

declare global {
  interface Window {
    /** Written by T2's init script: whether <html> had the dark class when <body> first existed. */
    academyDarkBeforeBody?: boolean;
  }
}

const DARK_CLASS = /(^|\s)dark(\s|$)/;

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

function themeToggle(page: Page): Locator {
  return page.getByRole("banner").getByRole("button", { name: darkSchemeLabel, exact: true });
}

function storedTheme(page: Page): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(key), THEME_STORAGE_KEY);
}

async function openHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForHydration(themeToggle(page), "hydrated before the toggle");
}

test.describe("OS dark", () => {
  test.use({ colorScheme: "dark" });

  test("T1 with nothing stored the page is light under a dark OS scheme", async ({ page }) => {
    await openHydrated(page, "/");

    const html = page.locator("html");
    await expect(html).not.toHaveClass(DARK_CLASS);
    await expect(html).toHaveCSS("color-scheme", "light");
    await expect(themeToggle(page)).toHaveAttribute("aria-pressed", "false");
  });

  test("T5 the terminal frame is dark with the page light and with the page dark, and html follows the stored choice", async ({
    page,
  }) => {
    const [first] = await repoLessons();
    if (first === undefined) throw new Error("the repo course needs a visible lesson");
    // The task tab holds the terminal pane today; after #531 the same link opens the practice step, which also
    // holds [data-terminal-frame].
    await openHydrated(page, `${lessonPath(first.view.courseId, first.view.id)}?tab=task`);
    const html = page.locator("html");
    const frame = page.locator("[data-terminal-frame]");

    await expect(html).toHaveCSS("color-scheme", "light");
    await expect(frame).toHaveCSS("color-scheme", "dark");
    await setTheme(page, "dark");
    await expect(html).toHaveCSS("color-scheme", "dark");
    await expect(frame).toHaveCSS("color-scheme", "dark");
    await page.reload();

    await expect(html).toHaveClass(DARK_CLASS);
    await expect(html).toHaveCSS("color-scheme", "dark");
    await expect(frame).toHaveCSS("color-scheme", "dark");
  });
});

test("T2 a press turns the page dark and stores it, the reload is dark before the body, a second press goes back to light", async ({
  page,
}) => {
  await openHydrated(page, "/");
  const html = page.locator("html");

  await themeToggle(page).click();
  await expect(html).toHaveClass(DARK_CLASS);
  await expect(html).toHaveCSS("color-scheme", "dark");
  await expect(themeToggle(page)).toHaveAttribute("aria-pressed", "true");
  expect(await storedTheme(page), "stored after the first press").toBe("dark");

  // An init script can run before <html> exists, so it observes the document, and records the class in the
  // first callback that sees <body>: a class there was set before the body, so before the first paint.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (document.body === null) return;
      window.academyDarkBeforeBody = document.documentElement.classList.contains("dark");
      observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await waitForHydration(themeToggle(page), "hydrated after the reload");
  expect(
    await page.evaluate(() => window.academyDarkBeforeBody),
    "dark class on <html> when <body> first existed",
  ).toBe(true);
  await expect(themeToggle(page)).toHaveAttribute("aria-pressed", "true");

  await themeToggle(page).click();
  await expect(html).not.toHaveClass(DARK_CLASS);
  await expect(themeToggle(page)).toHaveAttribute("aria-pressed", "false");
  expect(await storedTheme(page), "stored after the second press").toBe("light");
  await page.reload();
  await waitForHydration(themeToggle(page), "hydrated after the second reload");

  await expect(html).not.toHaveClass(DARK_CLASS);
  await expect(html).toHaveCSS("color-scheme", "light");
});

test("T3 with storage refused a press still turns the page dark, and the reload is light", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const refuse = (): never => {
      throw new DOMException("storage is blocked", "SecurityError");
    };
    Storage.prototype.getItem = refuse;
    Storage.prototype.setItem = refuse;
  });
  await openHydrated(page, "/");
  const html = page.locator("html");

  await themeToggle(page).click();
  await expect(html).toHaveClass(DARK_CLASS);
  await page.reload();
  await waitForHydration(themeToggle(page), "hydrated after the reload");

  await expect(html).not.toHaveClass(DARK_CLASS);
});

test("T4 with JavaScript off a stored dark choice is not applied: the page is light", async ({
  browser,
}) => {
  const seeding = await browser.newContext({ storageState: STORAGE_STATE });
  let seededState: Awaited<ReturnType<typeof seeding.storageState>>;
  try {
    await storeTheme(seeding, "dark");
    const page = await seeding.newPage();
    await useOwnBucket(page);
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(DARK_CLASS);
    seededState = await seeding.storageState();
  } finally {
    await seeding.close();
  }
  const noScript = await browser.newContext({
    javaScriptEnabled: false,
    storageState: seededState,
  });
  try {
    const page = await noScript.newPage();
    await useOwnBucket(page);

    await page.goto("/");

    // With no class at all the attribute is null, which is light too.
    expect((await page.locator("html").getAttribute("class")) ?? "", "class of <html>").not.toMatch(
      DARK_CLASS,
    );
  } finally {
    await noScript.close();
  }
});

test("T6 at 375 the toggle keeps the name Тёмное оформление while its words are visually hidden", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openHydrated(page, "/");

  const toggle = themeToggle(page);
  await expect(toggle).toBeVisible();
  const words = toggle.getByText(darkSchemeLabel, { exact: true });
  const box = await words.boundingBox();
  expect(box?.width ?? 0, "width of the words").toBeLessThanOrEqual(1);
  expect(box?.height ?? 0, "height of the words").toBeLessThanOrEqual(1);
});
