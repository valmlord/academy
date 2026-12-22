import { expect, test } from "@playwright/test";
import { courseLineText } from "../components/course/course-line";
import {
  courseColumnHeading,
  myCoursesTitle,
  noCountedLessonsInCourseMessage,
  noReadyLessonsMessage,
  progressColumnHeading,
  progressValueText,
} from "../lib/copy";
import { FIRST_RUN_PROGRESS, toCourseProgram } from "../lib/course/view";
import { catalogPath, MY_COURSES_PATH } from "../lib/routes";
import { repoCourses } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { sidebarLink } from "./frame";

// The my courses page (design/pages/my-courses, A525-13) on the repo course root: one row per course in root order
// with its course line, and the two ways to it. The totals come from the tree through the app's own builder; the
// passed count is read from the page, since specs that run earlier may have completed lessons.

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

const PASSED_COUNT = /^(\d+) из (\d+)$/;

test("M1 lists one row per course in root order, each linking its course page beside its course line (AC1-AC3)", async ({
  page,
}) => {
  const courses = await repoCourses();

  await page.goto(MY_COURSES_PATH);

  await expect(page).toHaveTitle(myCoursesTitle);
  await expect(page.getByRole("heading", { level: 1, name: myCoursesTitle })).toBeVisible();
  await expect(sidebarLink(page, myCoursesTitle)).toHaveAttribute("aria-current", "page");
  await expect(page.locator("main thead th")).toHaveText([
    courseColumnHeading,
    progressColumnHeading,
  ]);
  const rows = page.locator("main tbody tr");
  await expect(rows).toHaveCount(courses.length);
  for (const [index, course] of courses.entries()) {
    const row = rows.nth(index);
    await expect(row.getByRole("link")).toHaveText(course.title);
    await expect(row.getByRole("link")).toHaveAttribute("href", catalogPath(course.id));
    const line = toCourseProgram(course, FIRST_RUN_PROGRESS).line;
    const cell = row.locator("td").nth(1);
    if (line?.kind !== "count") {
      const text =
        line?.kind === "no-counted" ? noCountedLessonsInCourseMessage : noReadyLessonsMessage;
      await expect(cell).toHaveText(text);
      await expect(cell.getByRole("progressbar")).toHaveCount(0);
      continue;
    }
    const bar = cell.getByRole("progressbar");
    const valueText = (await bar.getAttribute("aria-valuetext")) ?? "";
    const [, passed, total] = PASSED_COUNT.exec(valueText) ?? [];
    expect(Number(total), `the total of ${course.id}`).toBe(line.total);
    expect(valueText).toBe(progressValueText(Number(passed), line.total));
    await expect(bar).toHaveAccessibleName(courseLineText(Number(passed), line.total));
  }
});

test("M2 the dashboard link Мои курсы and the sidebar item both open my courses (AC6)", async ({
  page,
}) => {
  await page.goto("/");
  const dashboardLink = page.getByRole("main").getByRole("link", { name: myCoursesTitle });
  await waitForHydration(dashboardLink, "dashboard hydrated");

  await dashboardLink.click();
  await expect(page.getByRole("heading", { level: 1, name: myCoursesTitle })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(MY_COURSES_PATH);

  await page.goto("/");
  await waitForHydration(sidebarLink(page, myCoursesTitle), "dashboard hydrated");
  await sidebarLink(page, myCoursesTitle).click();
  await expect(page.getByRole("heading", { level: 1, name: myCoursesTitle })).toBeVisible();
  await expect(sidebarLink(page, myCoursesTitle)).toBeFocused();
});
