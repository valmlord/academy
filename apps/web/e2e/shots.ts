import { isAbsolute, join } from "node:path";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { setTheme, type Theme } from "./theme";

// Screenshots for the Design conformance section of a tester report (ADR-0006 item 5), written by the specs that
// can reach a state: always, under E2E_DESIGN_SHOTS_DIR when it is set, else under the project's output.

const SHOTS_VARIABLE = "E2E_DESIGN_SHOTS_DIR";
const SHOT_VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
] as const;
const SHOT_THEMES: readonly Theme[] = ["light", "dark"];

export class RelativeShotsDirError extends Error {
  constructor() {
    super(`${SHOTS_VARIABLE} is not an absolute path`);
    this.name = "RelativeShotsDirError";
  }
}

/** E2E_DESIGN_SHOTS_DIR when it is absolute, the project's output otherwise; a relative value throws. */
export function shotsRoot(testInfo: TestInfo): string {
  const value = process.env[SHOTS_VARIABLE];
  if (value === undefined) return join(testInfo.project.outputDir, "design");
  if (!isAbsolute(value)) throw new RelativeShotsDirError();
  return value;
}

/**
 * Shoots `element` at 1280x800 and 375x812, light then dark, into `<directory>/dashboard/<prefix>-<width>-<theme>.png`,
 * then puts the page back to light, 1280x800 and motion on. Motion is reduced first, so no colour is caught on its
 * way through a transition when the theme changes.
 */
export async function shootElementInThemes(
  page: Page,
  element: Locator,
  directory: string,
  prefix: string,
): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const viewport of SHOT_VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const theme of SHOT_THEMES) {
      await setTheme(page, theme);
      await element.screenshot({
        path: join(directory, "dashboard", `${prefix}-${viewport.width}-${theme}.png`),
        animations: "disabled",
      });
    }
  }
  await setTheme(page, "light");
  await page.setViewportSize(SHOT_VIEWPORTS[0]);
  await page.emulateMedia({ reducedMotion: null });
}
