import { expect, type Page, test } from "@playwright/test";
import { brandName, closeLabel, homeTitle, learningTitle, myCoursesTitle } from "../lib/copy";
import { catalogPath, lessonPath, MY_COURSES_PATH } from "../lib/routes";
import { repoCourse, repoCourses, repoDashboard } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { expectNoHorizontalScroll, menuButton, menuDialog, sidebar, sidebarLink } from "./frame";
import { setTheme } from "./theme";

// The signed-in frame (frame-and-steps.md A525-8, FR1-FR9; ia.md "The two Sheets"): the header with no navigation,
// the sidebar on frame pages from 64rem, the menu Sheet below it and on every lesson page. The expected names come
// from the repo course root, so the sidebar and the Sheet are compared with what the root lists, not with each other.

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

const WIDE = { width: 1280, height: 800 };
const NARROW = { width: 375, height: 812 };
// F6 measured 32.6 s in the #530 tester run under the full suite; three times the default leaves room for load.
const F6_TIMEOUT_MS = 90_000;

async function expectedPlaces(): Promise<string[]> {
  return [homeTitle, myCoursesTitle, ...(await repoCourses()).map((course) => course.title)];
}

/** The frame pages with the sidebar item each marks current; the account page is none of the sidebar's places. */
async function framePages(): Promise<{ path: string; current: string | null }[]> {
  const course = await repoCourse();
  return [
    { path: "/", current: homeTitle },
    { path: MY_COURSES_PATH, current: myCoursesTitle },
    { path: catalogPath(course.id), current: course.title },
    { path: "/account", current: null },
  ];
}

async function isFocusInMain(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.closest("main#main") !== null);
}

async function isFocusIn(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((inside) => document.activeElement?.closest(inside) !== null, selector);
}

test("F1 a frame page at 1280: the header links the brand and the dashboard, the sidebar lists every place, F6 stops at it (FR1, FR3, AC9, AC10)", async ({
  page,
}) => {
  await page.setViewportSize(WIDE);
  const places = await expectedPlaces();

  for (const { path, current } of await framePages()) {
    await page.goto(path);
    const banner = page.getByRole("banner");
    await expect(banner.getByRole("link"), path).toHaveText([brandName, learningTitle]);
    await expect(banner.locator("[aria-current]"), path).toHaveCount(0);
    await expect(banner.getByRole("navigation"), path).toHaveCount(0);
    await expect(menuButton(page), path).toBeHidden();
    await expect(sidebar(page).getByRole("link"), path).toHaveText(places);
    const currentLinks = sidebar(page).locator('[aria-current="page"]');
    if (current === null) await expect(currentLinks, path).toHaveCount(0);
    else await expect(currentLinks, path).toHaveText([current]);

    await waitForHydration(sidebarLink(page, homeTitle), `${path} hydrated before F6`);
    await page.keyboard.press("F6");
    await expect(banner.getByRole("link", { name: brandName, exact: true }), path).toBeFocused();
    await page.keyboard.press("F6");
    await expect(sidebarLink(page, homeTitle), path).toBeFocused();
    await page.keyboard.press("F6");
    expect(await isFocusInMain(page), `${path}: the third F6 lands in main`).toBe(true);
    await page.keyboard.press("Shift+F6");
    await expect(sidebarLink(page, homeTitle), path).toBeFocused();
  }
});

test("F2 a sidebar link keeps focus across the navigation and becomes current (FR8)", async ({
  page,
}) => {
  await page.setViewportSize(WIDE);
  await page.goto("/");
  const myCourses = sidebarLink(page, myCoursesTitle);
  await waitForHydration(myCourses, "hydrated before the press");

  await myCourses.click();
  await page.waitForURL(MY_COURSES_PATH);

  await expect(myCourses).toBeFocused();
  await expect(myCourses).toHaveAttribute("aria-current", "page");
  await expect(sidebarLink(page, homeTitle)).not.toHaveAttribute("aria-current", /.*/);
});

test("F3 at 375 the menu Sheet holds the same places, traps focus, turns F6 off and closes back onto Меню (FR5, FR6, AC9)", async ({
  page,
}) => {
  await page.setViewportSize(NARROW);
  const places = await expectedPlaces();
  const course = await repoCourse();

  for (const path of ["/", MY_COURSES_PATH, catalogPath(course.id)]) {
    await page.goto(path);
    await expect(sidebar(page), path).toBeHidden();
    const menu = menuButton(page);
    await waitForHydration(menu, `${path} hydrated before the menu button`);
    await menu.click();
    const dialog = menuDialog(page);
    await expect(dialog, path).toBeVisible();
    await expect(dialog.getByRole("link"), path).toHaveText(places);
    await expect(dialog.getByRole("link", { name: homeTitle, exact: true }), path).toBeFocused();

    // Every link, the close button and one more: the cycle wraps and focus never leaves the dialog.
    for (let press = 0; press < places.length + 2; press += 1) {
      await page.keyboard.press("Tab");
      expect(await isFocusIn(page, '[role="dialog"]'), `${path}: Tab ${press + 1}`).toBe(true);
    }
    await dialog.getByRole("link", { name: homeTitle, exact: true }).focus();
    await page.keyboard.press("F6");
    await expect(dialog.getByRole("link", { name: homeTitle, exact: true }), path).toBeFocused();
    await expect(dialog.getByRole("button", { name: closeLabel }), path).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog, path).toBeHidden();
    await expect(menu, path).toBeFocused();
  }

  await page.goto("/");
  await waitForHydration(menuButton(page), "hydrated before the menu button");
  await menuButton(page).click();
  await menuDialog(page).getByRole("link", { name: myCoursesTitle, exact: true }).click();
  await page.waitForURL(MY_COURSES_PATH);
  await expect(menuDialog(page)).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
});

test("F4 the not-found page at 1280 shows the sidebar with no current place (not-found AC5)", async ({
  page,
}) => {
  await page.setViewportSize(WIDE);

  const response = await page.goto("/no/such/path");

  expect(response?.status(), "status of the not-found response").toBe(404);
  await expect(sidebar(page).getByRole("link")).toHaveText(await expectedPlaces());
  await expect(sidebar(page).locator("[aria-current]")).toHaveCount(0);
});

test("F6 no horizontal scroll on the frame pages from 320 to 1440, light and dark (AC11, FR9)", async ({
  page,
}) => {
  // 4 pages x 5 widths x 2 schemes are 40 document loads; under the full suite they take more than the 30 s default.
  test.setTimeout(F6_TIMEOUT_MS);
  const course = await repoCourse();
  const paths = ["/", MY_COURSES_PATH, catalogPath(course.id), "/no/such/path"];

  for (const theme of ["light", "dark"] as const) {
    for (const width of [320, 375, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of paths) {
        await page.goto(path);
        await setTheme(page, theme);
        await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
        await expectNoHorizontalScroll(page, `${path} at ${width}, ${theme}`);
      }
    }
  }
});

test("F7 a lesson page at 1280 has no sidebar and opens the same places from Меню (FR2, FR5)", async ({
  page,
}) => {
  await page.setViewportSize(WIDE);
  const { courseId, next } = await repoDashboard();
  if (next === null) throw new Error("the repo course needs a next lesson");

  await page.goto(lessonPath(courseId, next.id));

  await expect(sidebar(page)).toHaveCount(0);
  const menu = menuButton(page);
  await expect(menu).toBeVisible();
  await waitForHydration(menu, "hydrated before the menu button");
  await menu.click();
  await expect(menuDialog(page).getByRole("link")).toHaveText(await expectedPlaces());
});
