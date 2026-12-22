import path from "node:path";
import {
  type BrowserContextOptions,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { brandName, myCoursesHeading, sendLinkLabel, signInLabel, signUpLabel } from "../lib/copy";
import { ACCOUNT_PATH } from "../lib/routes";
import { STORAGE_STATE } from "../playwright.config";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { storeTheme } from "./theme";

// Screenshots of the sign-in, sign-up, reset-password and account pages for the #223 design conformance check
// (ADR-0006 item 5, #223 design 9.4), against any stack: unlike design-shots.spec.ts it needs no fixture course
// root. Each shot comes from a fresh context created with its colour scheme and viewport, after <html> was checked
// to carry the `dark` class in the dark scheme only.

class NoShotsDirError extends Error {
  constructor() {
    super("E2E_DESIGN_SHOTS_DIR is not an absolute path");
    this.name = "NoShotsDirError";
  }
}

const shotsVariable = process.env.E2E_DESIGN_SHOTS_DIR;
const shotsDir =
  shotsVariable !== undefined && path.isAbsolute(shotsVariable) ? shotsVariable : undefined;
test.skip(shotsDir === undefined, "needs an absolute directory: E2E_DESIGN_SHOTS_DIR=<dir>");

const SIGNED_OUT: BrowserContextOptions["storageState"] = { cookies: [], origins: [] };

interface ShotPage {
  slug: string;
  url: string;
  storageState: BrowserContextOptions["storageState"];
  /** The element whose hydration means the page is interactive. */
  hydrated: (page: Page) => Locator;
  /** Shown only after the page's streamed part arrived, when it has one. */
  revealed?: (page: Page) => Locator;
}

const PAGES: ShotPage[] = [
  {
    slug: "sign-in",
    url: "/sign-in",
    storageState: SIGNED_OUT,
    hydrated: (page) => page.getByRole("button", { name: signInLabel }),
  },
  {
    slug: "sign-up",
    url: "/sign-up",
    storageState: SIGNED_OUT,
    hydrated: (page) => page.getByRole("button", { name: signUpLabel }),
  },
  {
    slug: "reset-password",
    url: "/reset-password",
    storageState: SIGNED_OUT,
    hydrated: (page) => page.getByRole("button", { name: sendLinkLabel }),
  },
  {
    slug: "account",
    url: ACCOUNT_PATH,
    storageState: STORAGE_STATE,
    hydrated: (page) => page.getByRole("link", { name: brandName }),
    revealed: (page) =>
      page
        .getByRole("region", { name: myCoursesHeading })
        .getByRole("heading", { level: 3 })
        .first(),
  },
];
const WIDTHS = [375, 1280];
const SHOT_HEIGHT = 800;
const THEMES = ["light", "dark"] as const;

for (const { slug, url, storageState, hydrated, revealed } of PAGES) {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`writes ${slug}/app-${width}-${theme}.png from ${url}`, async ({ browser }) => {
        if (shotsDir === undefined) throw new NoShotsDirError();
        const context = await browser.newContext({
          viewport: { width, height: SHOT_HEIGHT },
          storageState,
        });
        try {
          await storeTheme(context, theme);
          const page = await context.newPage();
          await useOwnBucket(page);
          trackLoadFailures(page);
          await page.goto(url);
          await waitForHydration(hydrated(page), "hydrated before the shot");
          if (revealed !== undefined) await expect(revealed(page)).toBeVisible();

          if (theme === "dark") await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
          else await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
          await page.screenshot({
            path: path.join(shotsDir, slug, `app-${width}-${theme}.png`),
            fullPage: true,
          });
        } finally {
          await context.close();
        }
      });
    }
  }
}
