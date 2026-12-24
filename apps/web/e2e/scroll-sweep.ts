import type { Page } from "@playwright/test";
import { expectNoHorizontalScroll } from "./frame";
import { setTheme, type Theme } from "./theme";

// The widths my courses AC7 names for "no horizontal scroll"; dashboard AC10 and catalog AC8 also name 1024, which
// this sweep leaves out.
const SWEEP_WIDTHS = [320, 375, 768, 1280, 1440] as const;
const SWEEP_THEMES: readonly Theme[] = ["light", "dark"];
const SWEEP_HEIGHT = 800;

/**
 * The timeout of a test that makes its state and sweeps one page. frame.spec.ts F6 measured 0.82 s per load and
 * measurement (32.6 s for 40); counting each of the ten resizes as a load, plus one load and about 3 s to make a
 * user, a sweep test needs about 12 s, and this is three times that, rounded up.
 */
export const SWEEP_TIMEOUT_MS = 45_000;

/**
 * Checks the loaded page for horizontal scroll at every sweep width in both themes, by resizing the viewport, so one
 * document load gives the ten measurements. `what` names the page and its state in each failure message.
 */
export async function expectNoHorizontalScrollEverywhere(page: Page, what: string): Promise<void> {
  for (const theme of SWEEP_THEMES) {
    await setTheme(page, theme);
    for (const width of SWEEP_WIDTHS) {
      await page.setViewportSize({ width, height: SWEEP_HEIGHT });
      await expectNoHorizontalScroll(page, `${what} at ${width}, ${theme}`);
    }
  }
}
