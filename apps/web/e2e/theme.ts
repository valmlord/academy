import { type BrowserContext, expect, type Page } from "@playwright/test";
import { THEME_STORAGE_KEY } from "../lib/theme";

// The app's scheme is the learner's stored choice, never the OS scheme, so `emulateMedia({ colorScheme })` and a
// context's `colorScheme` no longer switch it. These helpers set the choice the way the app reads it.

export type Theme = "light" | "dark";

/**
 * Switches a loaded page to `theme` as the header toggle does: the stored choice and the `dark` class on <html>,
 * then waits until the class is there. The choice stays in the context's storage for later loads.
 */
export async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate(
    ({ key, isDark }) => {
      window.localStorage.setItem(key, isDark ? "dark" : "light");
      document.documentElement.classList.toggle("dark", isDark);
    },
    { key: THEME_STORAGE_KEY, isDark: theme === "dark" },
  );
  if (theme === "dark") {
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  } else {
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  }
}

/**
 * Stores `theme` in every page of `context` before the page's own scripts run, so the head script paints the
 * first frame in it. Being an init script, it writes the choice again on every load, so a toggle press in the
 * context does not survive a reload: for shots and measurements, not for the toggle's own tests.
 */
export async function storeTheme(context: BrowserContext, theme: Theme): Promise<void> {
  await context.addInitScript(
    ({ key, value }) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // about:blank and opaque origins have no storage; the app's own pages do.
      }
    },
    { key: THEME_STORAGE_KEY, value: theme },
  );
}
