import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  brandName,
  homeTitle,
  learningTitle,
  moduleNavigationLabel,
  myCoursesTitle,
  nextLessonHeading,
  noModuleLessonsMessage,
  noReadyLessonsMessage,
  openCourseLabel,
  programHeading,
  progressValueText,
  startLessonLabel,
  stepTitle,
} from "../lib/copy";
import { lessonLineTitle } from "../lib/course/line-text";
import type { CourseTree, LessonNode } from "../lib/course/read";
import {
  FIRST_RUN_PROGRESS,
  findLesson,
  isLessonVisible,
  type LessonView,
  toCourseProgram,
  toLessonView,
} from "../lib/course/view";
import { countedCheckCount } from "../lib/progress/rules";
import {
  catalogPath,
  lessonPath,
  lessonStepPath,
  MY_COURSES_PATH,
  moduleAnchorPath,
} from "../lib/routes";
import { isSwitchOn } from "../playwright.config";
import { fixtureCourse } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import {
  coursesMenuButton,
  coursesMenuItem,
  expectNoHorizontalScroll,
  menuButton,
  menuDialog,
  sidebar,
  sidebarLink,
} from "./frame";
import { dialogLessonLink, openModuleDialog } from "./module-dialog";

// The dashboard, my courses, catalog and lesson pages over tests/fixtures/course-root, against a stack whose web
// serves an export of that root (compose.fixture-course-root.yaml). Titles come from the fixture through the app's
// own loader and views; the spec names its three courses by id.

test.skip(
  !isSwitchOn("E2E_FIXTURE_COURSE_ROOT"),
  "needs a stack serving tests/fixtures/course-root: E2E_FIXTURE_COURSE_ROOT=1",
);

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

const longName = await fixtureCourse("long-name-course");
const stub = await fixtureCourse("zz-stub-course");
const empty = await fixtureCourse("zzz-empty-course");
const COURSES = [longName, stub, empty];

/** The fixture root lacks what a spec of this file needs. */
class FixtureRootSetupError extends Error {
  constructor(needed: string) {
    super(`the fixture root needs ${needed}`);
    this.name = "FixtureRootSetupError";
  }
}

/** The first visible lesson of `course`, as the lesson page renders it. */
function firstLessonOf(course: CourseTree): LessonView {
  const [first] = toCourseProgram(course, FIRST_RUN_PROGRESS).modules.flatMap(
    (module) => module.lessons,
  );
  if (first === undefined) throw new FixtureRootSetupError(`a visible lesson in ${course.id}`);
  const found = findLesson(course, first.id);
  if (found === undefined) throw new FixtureRootSetupError(`${first.id} visible in ${course.id}`);
  return toLessonView(course, found);
}

/** The visible lessons of `course` with a counted check, in course order. */
function countedLessonsOf(course: CourseTree): LessonNode[] {
  return course.modules.flatMap((module) =>
    module.lessons.filter(
      (node) => isLessonVisible(module, node) && countedCheckCount(node.lesson) >= 1,
    ),
  );
}

// A764-16: the header links the brand and the dashboard and marks nothing current; the homeTitle link is the sidebar's, current on /.
async function expectBannerLinks(page: Page, isHomeCurrent: boolean): Promise<void> {
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link")).toHaveText([brandName, learningTitle]);
  await expect(banner.locator("[aria-current]")).toHaveCount(0);
  const home = sidebarLink(page, homeTitle);
  if (isHomeCurrent) await expect(home).toHaveAttribute("aria-current", "page");
  else await expect(home).not.toHaveAttribute("aria-current", /.*/);
}

test("E1 the courses menu lists the three fixture courses in root order before Мои курсы, the sidebar its two places (frame AC9)", async ({
  page,
}) => {
  await page.goto("/");

  await expectBannerLinks(page, true);
  await expect(sidebar(page).getByRole("link")).toHaveText([homeTitle, myCoursesTitle]);
  await waitForHydration(coursesMenuButton(page), "hydrated before the courses menu");
  await coursesMenuButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText([
    ...COURSES.map((course) => course.title),
    myCoursesTitle,
  ]);
});

for (const width of [320, 375]) {
  test(`E1 the long course name wraps in the Sheet at ${width}, no horizontal scroll (frame AC11)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await waitForHydration(menuButton(page), "hydrated before Меню");

    await menuButton(page).click();

    const link = menuDialog(page)
      .getByRole("link", { name: longName.title, exact: true })
      .locator("span");
    await expect(link).toBeVisible();
    expect((await textLinesOf(link)).lines, "line boxes of the long course link").toBeGreaterThan(
      1,
    );
    await expectNoHorizontalScroll(page, `the Sheet at ${width}`);
  });
}

test("D1 the dashboard shows the Card and the program of the first course with a next lesson, and no other course (dashboard AC2, Q1)", async ({
  page,
}) => {
  const cardCourse = COURSES.find((course) => countedLessonsOf(course).length > 0);
  const [counted] = cardCourse === undefined ? [] : countedLessonsOf(cardCourse);
  if (cardCourse === undefined || counted === undefined) {
    throw new FixtureRootSetupError("a course with a counted lesson");
  }
  const program = toCourseProgram(cardCourse, FIRST_RUN_PROGRESS);
  await page.goto("/");

  const card = page.getByRole("region", { name: nextLessonHeading, exact: true });
  await expect(card.getByText(cardCourse.title, { exact: true })).toBeVisible();
  await expect(card.getByText(counted.lesson.title, { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: startLessonLabel, exact: true })).toHaveAttribute(
    "href",
    lessonPath(cardCourse.id, counted.lesson.id),
  );
  await expect(page.locator("main").getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    progressValueText(0, countedLessonsOf(cardCourse).length),
  );
  const programRegion = page.getByRole("region", { name: programHeading });
  const titles = program.modules.flatMap((module) => module.lessons.map(lessonLineTitle));
  const lines = programRegion.locator('a[data-slot="item"]');
  await expect(lines).toHaveCount(titles.length);
  for (const [index, title] of titles.entries()) {
    await expect(lines.nth(index)).toContainText(title);
  }
  for (const other of COURSES.filter((course) => course !== cardCourse)) {
    await expect(page.locator("main").getByText(other.title, { exact: true })).toHaveCount(0);
  }
});

test("M3 my courses lists the three fixture courses in root order, the empty one with no ready lessons (my courses course-empty)", async ({
  page,
}) => {
  await page.goto(MY_COURSES_PATH);

  const rows = page.locator("main tbody tr");
  await expect(rows.locator("td:first-child")).toHaveText(COURSES.map((course) => course.title));
  await expect(rows.nth(2).locator("td").nth(1)).toHaveText(noReadyLessonsMessage);
  await expect(rows.nth(2).getByRole("progressbar")).toHaveCount(0);
});

test("C4 a course without ready lessons shows the no-visible line and Уроки модуля готовятся (catalog AC7)", async ({
  page,
}) => {
  await page.goto(catalogPath(empty.id));

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(empty.title);
  await expect(
    page.locator("main").getByText(noReadyLessonsMessage, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(noModuleLessonsMessage, { exact: true }).first()).toBeVisible();
  await expect(page.locator("main").getByRole("progressbar")).toHaveCount(0);
});

for (const course of [longName, stub]) {
  test(`E4 the courses menu item of ${course.id} opens its catalog, and its module dialog opens the first lesson (lesson AC76)`, async ({
    page,
  }) => {
    const lesson = firstLessonOf(course);
    await page.goto(MY_COURSES_PATH);
    await waitForHydration(coursesMenuButton(page), "hydrated before the courses menu");

    await coursesMenuButton(page).click();
    await coursesMenuItem(page, course.title).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(course.title);
    const dialog = await openModuleDialog(page, lesson.module.id);
    await dialogLessonLink(dialog, course.id, lesson.id).click();

    // The fixture's first lessons have no counted check, so the bare URL opens their theory step.
    await expect(page).toHaveTitle(stepTitle("theory", lesson.title));
    const moduleLink = page
      .getByRole("main")
      .getByRole("link", { name: lesson.module.title, exact: true });
    await expect(moduleLink).toHaveAttribute("href", moduleAnchorPath(course.id, lesson.module.id));
    await expect(page.getByRole("region")).toHaveCount(0);
    await waitForHydration(moduleLink, "lesson hydrated before F6");
    await page.keyboard.press("F6");
    await expect(page.getByRole("link", { name: brandName })).toBeFocused();
    await page.keyboard.press("F6");
    await expect(moduleLink).toBeFocused();
    await page.keyboard.press("F6");
    await expect(
      page.getByRole("navigation", { name: moduleNavigationLabel }).getByRole("link").first(),
    ).toBeFocused();
  });
}

/**
 * How many line boxes the link's text occupies: one client rect of a Range over its Text node per line.
 * The link box is no measure: its one bounding box covers every line, and a Range over the Text node counts
 * the line boxes the same way whether the link is inline or a blockified flex item.
 */
async function textLinesOf(link: Locator): Promise<{ isOneTextNode: boolean; lines: number }> {
  return link.evaluate((element) => {
    const [text, ...rest] = Array.from(element.childNodes);
    if (text === undefined || rest.length > 0 || text.nodeType !== Node.TEXT_NODE) {
      return { isOneTextNode: false, lines: 0 };
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    return { isOneTextNode: true, lines: range.getClientRects().length };
  });
}

test("E7 an unknown lesson of a fixture course is not found and offers its course (not-found AC5)", async ({
  page,
}) => {
  const response = await page.goto(lessonPath(stub.id, "no-such-lesson"));

  expect(response?.status(), "status of the not-found response").toBe(404);
  await expect(
    page.getByRole("main").getByRole("link", { name: openCourseLabel, exact: true }),
  ).toHaveAttribute("href", catalogPath(stub.id));
  await expectBannerLinks(page, false);
});

test("E8 ?tab=checks on a lesson with only theory opens the theory step, with no tabs (AC2, AC4)", async ({
  page,
}) => {
  const lesson = firstLessonOf(longName);

  await page.goto(`${lessonPath(longName.id, lesson.id)}?tab=checks`);

  await page.waitForURL(lessonStepPath(longName.id, lesson.id, "theory"));
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: stepTitle("theory", lesson.title),
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
});
