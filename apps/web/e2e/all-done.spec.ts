import { expect, test } from "@playwright/test";
import {
  allLessonsPassedTitle,
  checkStatusWords,
  openCourseLabel,
  passedLessonsLine,
  quizNotSentWord,
} from "../lib/copy";
import { courseElementId } from "../lib/course/element-id";
import { catalogPath, MY_COURSES_PATH } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { type AllDoneUser, createAllDoneUser } from "./all-done-user";
import { expectCheckListInsideWindow } from "./check-run-page";
import { repoCourses } from "./course";
import { trackLoadFailures, useOwnBucket } from "./fixtures";
import { expectNoHorizontalScrollEverywhere, SWEEP_TIMEOUT_MS } from "./scroll-sweep";
import { pathOf, terminalLessons } from "./terminal-page";

// Dashboard AC11, my courses AC7 and catalog AC10 in the all-done state: a fresh user who has completed every
// counted lesson of every course in course/ (all-done-user.ts), one test per page. Each test writes its own user
// into the stack's database, so only on a disposable stack; no other spec sees that user, so the tests may run in
// parallel workers. The same user also opens a practice step whose checks never ran, so every check row shows its
// longest status words (#648).

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: SWEEP_TIMEOUT_MS });

class NoCountedCourseError extends Error {
  constructor() {
    super("no course of course/ counts a lesson, so nothing can be all done");
    this.name = "NoCountedCourseError";
  }
}

// Set by the beforeEach below before every test: the one address of the test's own rate-limit bucket, which its
// sign-up and sign-in requests must carry too.
let address: string;

test.beforeEach(async ({ page }) => {
  address = await useOwnBucket(page);
  trackLoadFailures(page);
});

/** The first course of course/ in list order that counts a lesson, with its count. */
async function firstCountingCourse(done: AllDoneUser): Promise<{ id: string; counted: number }> {
  for (const course of await repoCourses()) {
    const counted = done.countedByCourse.get(course.id) ?? 0;
    if (counted >= 1) return { id: course.id, counted };
  }
  throw new NoCountedCourseError();
}

test("S-AD-D the all-done dashboard shows the end Card and scrolls sideways at no width in either theme (AC11)", async ({
  page,
}) => {
  const done = await createAllDoneUser(page, address);
  const course = await firstCountingCourse(done);

  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.locator("#next-lesson-heading")).toHaveText(allLessonsPassedTitle);
  await expect(main.getByRole("link", { name: openCourseLabel, exact: true })).toHaveAttribute(
    "href",
    catalogPath(course.id),
  );

  await expectNoHorizontalScrollEverywhere(page, "the all-done dashboard");
});

test("S-AD-M all-done my courses shows every counting course passed in full and scrolls sideways at no width in either theme (AC7)", async ({
  page,
}) => {
  const done = await createAllDoneUser(page, address);
  const courses = await repoCourses();
  if (courses.every((course) => (done.countedByCourse.get(course.id) ?? 0) === 0)) {
    throw new NoCountedCourseError();
  }

  await page.goto(MY_COURSES_PATH);
  const rows = page.locator("main tbody tr");
  await expect(rows).toHaveCount(courses.length);
  for (const [index, course] of courses.entries()) {
    const counted = done.countedByCourse.get(course.id) ?? 0;
    if (counted === 0) continue;
    await expect(rows.nth(index).locator("td").nth(1)).toHaveText(
      passedLessonsLine(counted, counted),
    );
  }

  await expectNoHorizontalScrollEverywhere(page, "all-done my courses");
});

test("S-AD-C the all-done catalog shows its course passed in full and scrolls sideways at no width in either theme (AC10)", async ({
  page,
}) => {
  const done = await createAllDoneUser(page, address);
  const course = await firstCountingCourse(done);

  await page.goto(catalogPath(course.id));
  await expect(page.locator(`#${courseElementId(course.id, "line")}`)).toHaveText(
    passedLessonsLine(course.counted, course.counted),
  );

  await expectNoHorizontalScrollEverywhere(page, "the all-done catalog");
});

test("check rows that never ran keep their longest status words inside the list at 320 px (#648)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await createAllDoneUser(page, address);

  await page.goto(`${pathOf((await terminalLessons()).checkRun)}?tab=checks`);

  await expect(page.locator("[data-check-row]")).toContainText([
    checkStatusWords.notRun,
    quizNotSentWord,
  ]);
  await expectCheckListInsideWindow(page, "the never-run rows at 320 px (#648)");
});
