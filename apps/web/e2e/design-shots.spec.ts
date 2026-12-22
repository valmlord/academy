import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { brandName, nextLessonHeading } from "../lib/copy";
import { FIRST_RUN_PROGRESS, toCourseProgram } from "../lib/course/view";
import { catalogPath, lessonPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { isSwitchOn, STORAGE_STATE } from "../playwright.config";
import { fixtureCourse } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import {
  boundaryPrefetchOfRootEnded,
  holdDashboardRead,
  LOADING_STATE_HOLD_MS,
} from "./held-navigation";
import { storeTheme } from "./theme";

// Screenshots of the dashboard, my courses, catalog, lesson theory and not-found pages for the design conformance check
// (ADR-0006 item 5), against a stack whose web serves an export of tests/fixtures/course-root. A file of its
// own, so the several-course run's report never counts these tests. Each shot comes from a fresh context
// created with its colour scheme and viewport, after <html> was checked to carry the `dark` class in the dark
// scheme only.

class NoShotsDirError extends Error {
  constructor() {
    super("E2E_DESIGN_SHOTS_DIR is not an absolute path");
    this.name = "NoShotsDirError";
  }
}

const shotsVariable = process.env.E2E_DESIGN_SHOTS_DIR;
const shotsDir =
  shotsVariable !== undefined && path.isAbsolute(shotsVariable) ? shotsVariable : undefined;
test.skip(
  !isSwitchOn("E2E_FIXTURE_COURSE_ROOT") || shotsDir === undefined,
  "needs a stack serving tests/fixtures/course-root and an absolute directory: E2E_FIXTURE_COURSE_ROOT=1 E2E_DESIGN_SHOTS_DIR=<dir>",
);

const stub = await fixtureCourse("zz-stub-course");
const [stubLesson] = toCourseProgram(stub, FIRST_RUN_PROGRESS).modules.flatMap(
  (module) => module.lessons,
);
if (stubLesson === undefined)
  throw new Error(`the fixture course ${stub.id} needs a visible lesson`);

interface ShotPage {
  slug: string;
  url: string;
  revealed?: { locator: (page: Page) => Locator; what: string };
}

const PAGES: ShotPage[] = [
  {
    slug: "dashboard",
    url: "/",
    revealed: {
      locator: (page) => page.getByRole("region", { name: nextLessonHeading, exact: true }),
      what: "the next-lesson Card before the shot (absent while loading, on a root read error, or when no course has a next lesson)",
    },
  },
  { slug: "my-courses", url: MY_COURSES_PATH },
  { slug: "catalog", url: catalogPath(stub.id) },
  { slug: "lesson-theory", url: lessonStepPath(stub.id, stubLesson.id, "theory") },
  { slug: "not-found", url: lessonPath(stub.id, "no-such-lesson") },
];
const WIDTHS = [375, 1280];
const SHOT_HEIGHT = 800;
const THEMES = ["light", "dark"] as const;

for (const { slug, url, revealed } of PAGES) {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`writes ${slug}/app-${width}-${theme}.png from ${url}`, async ({ browser }) => {
        if (shotsDir === undefined) throw new NoShotsDirError();
        const context = await browser.newContext({
          viewport: { width, height: SHOT_HEIGHT },
          storageState: STORAGE_STATE,
        });
        try {
          await storeTheme(context, theme);
          const page = await context.newPage();
          await useOwnBucket(page);
          trackLoadFailures(page);
          await page.goto(url);
          await waitForHydration(
            page.getByRole("link", { name: brandName }),
            "hydrated before the shot",
          );
          // On the dashboard the brand link can hydrate while the Suspense fallback is still shown:
          // React reveals the streamed content on a timer after first paint. So the shot waits
          // until the revealed next-lesson region is visible.
          if (revealed !== undefined)
            await expect(revealed.locator(page), revealed.what).toBeVisible();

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

// The loading state of a client navigation to / whose dashboard read the server holds (a first load cannot be held).
for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`writes dashboard/app-loading-${width}-${theme}.png from a held navigation to /`, async ({
      browser,
    }) => {
      if (shotsDir === undefined) throw new NoShotsDirError();
      const context = await browser.newContext({
        viewport: { width, height: SHOT_HEIGHT },
        storageState: STORAGE_STATE,
      });
      try {
        await storeTheme(context, theme);
        const page = await context.newPage();
        await useOwnBucket(page);
        trackLoadFailures(page);
        const prefetchEnded = boundaryPrefetchOfRootEnded(page);
        await page.goto(catalogPath(stub.id));
        await waitForHydration(
          page.getByRole("link", { name: brandName }),
          "hydrated before the navigation",
        );
        await prefetchEnded;
        await holdDashboardRead(context, LOADING_STATE_HOLD_MS);
        const clickedAt = Date.now();
        await page.getByRole("banner").getByRole("link", { name: brandName, exact: true }).click();
        const skeletons = page.locator('[data-slot="skeleton"]');
        await expect(skeletons.first()).toBeVisible();

        if (theme === "dark") await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
        else await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
        await page.screenshot({
          path: path.join(shotsDir, "dashboard", `app-loading-${width}-${theme}.png`),
          fullPage: true,
        });
        // A shot taken after the hold ended would file the content as the loading state.
        await expect(skeletons).toHaveCount(7);
        test.info().annotations.push({
          type: "ms from the click to the check after the screenshot",
          description: String(Date.now() - clickedAt),
        });
      } finally {
        await context.close();
      }
    });
  }
}
