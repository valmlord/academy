import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  brandName,
  breadcrumbLabel,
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
import { isSwitchOn, STORAGE_STATE } from "../playwright.config";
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
import { storeTheme } from "./theme";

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

// Lesson AC76 and the frame acceptance's layout notes check the wrap with a course name of this length.
const LONG_TITLE_LENGTH = 120;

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

function crumbs(page: Page): Locator {
  return page.getByRole("navigation", { name: breadcrumbLabel, exact: true });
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
    const crumbLinks = crumbs(page).getByRole("link");
    await expect(crumbLinks).toHaveText([course.title, lesson.module.title, lesson.title]);
    await expect(crumbLinks.nth(0)).toHaveAttribute("href", catalogPath(course.id));
    await expect(crumbLinks.nth(1)).toHaveAttribute(
      "href",
      moduleAnchorPath(course.id, lesson.module.id),
    );
    // The lesson crumb names the lesson, not the step shown, so it links the bare URL and nothing is current.
    await expect(crumbLinks.nth(2)).toHaveAttribute("href", lessonPath(course.id, lesson.id));
    await expect(crumbs(page).locator("[aria-current]")).toHaveCount(0);
    await expect(page.getByRole("region")).toHaveCount(0);
    const courseCrumb = crumbs(page).getByRole("link", { name: course.title, exact: true });
    await waitForHydration(courseCrumb, "lesson hydrated before F6");
    await page.keyboard.press("F6");
    await expect(page.getByRole("link", { name: brandName })).toBeFocused();
    await page.keyboard.press("F6");
    await expect(courseCrumb).toBeFocused();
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

type MarkRect = [left: number, top: number, right: number, bottom: number];

interface BreadcrumbMark {
  kind: "link" | "page" | "separator";
  color: string;
  rects: MarkRect[];
}

interface BreadcrumbMarks {
  olHeight: number;
  marks: BreadcrumbMark[];
}

/**
 * Runs in the page. The breadcrumb's links, current page and "/" in document order, each with its colour and
 * the client rects of a Range over its contents, relative to the `ol` and rounded to 0.1 px. A Range measures a
 * separator `li` and a separator span alike, one rect per line box, where an element box would not.
 */
function breadcrumbMarksOf(nav: Element): BreadcrumbMarks {
  const list = nav.querySelector("ol");
  if (list === null) throw new Error("the breadcrumb nav has no ol");
  const origin = list.getBoundingClientRect();
  const round = (value: number): number => Math.round(value * 10) / 10;
  const kindOf = (element: Element): BreadcrumbMark["kind"] => {
    if (element.getAttribute("data-slot") === "breadcrumb-separator") return "separator";
    return element.hasAttribute("aria-current") ? "page" : "link";
  };
  // Not data-slot="breadcrumb-link": that slot reaches the anchor only through Slot merging into Link.
  const elements = nav.querySelectorAll(
    'a, [aria-current="page"], [data-slot="breadcrumb-separator"]',
  );
  const marks = Array.from(elements, (element): BreadcrumbMark => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = Array.from(
      range.getClientRects(),
      (rect): MarkRect => [
        round(rect.left - origin.left),
        round(rect.top - origin.top),
        round(rect.right - origin.left),
        round(rect.bottom - origin.top),
      ],
    );
    return { kind: kindOf(element), color: getComputedStyle(element).color, rects };
  });
  return { olHeight: round(origin.height), marks };
}

async function overflowOf(target: Locator): Promise<number> {
  return target.evaluate((element) => element.scrollWidth - element.clientWidth);
}

type ColorScheme = "light" | "dark";

const COLOR_SCHEMES: readonly ColorScheme[] = ["light", "dark"];

interface WrapMeasure {
  link: { isOneTextNode: boolean; lines: number };
  pageOverflow: number;
  navOverflow: number | undefined;
  /** Whether `html` has the `dark` class, so a dark run that did not apply shows. */
  isDark: boolean;
}

async function isDarkThemeOn(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.classList.contains("dark"));
}

/**
 * Opens `path` in a fresh context of `viewport` with `colorScheme` stored and measures `link` there; the context is
 * always closed.
 */
async function measureWrap(
  browser: Browser,
  viewport: { width: number; height: number },
  colorScheme: ColorScheme,
  path: string,
  linkOf: (page: Page) => Locator,
  hasCrumbs: boolean,
): Promise<WrapMeasure> {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    storageState: STORAGE_STATE,
  });
  try {
    await storeTheme(context, colorScheme);
    const page = await context.newPage();
    await useOwnBucket(page);
    trackLoadFailures(page);
    await page.goto(path);
    const link = linkOf(page);
    await expect(link).toBeVisible();
    return {
      link: await textLinesOf(link),
      pageOverflow: await overflowOf(page.locator("html")),
      navOverflow: hasCrumbs ? await overflowOf(crumbs(page)) : undefined,
      isDark: await isDarkThemeOn(page),
    };
  } finally {
    await context.close();
  }
}

// 640 CSS px at device scale factor 2 stands for the 1280 px viewport at 200 % zoom of the acceptance.
const WRAP_VIEWPORTS = [
  { width: 320, height: 800 },
  { width: 640, height: 400 },
] as const;

for (const viewport of WRAP_VIEWPORTS) {
  test(`E6 a ${LONG_TITLE_LENGTH}-character course name wraps in the course crumb at ${viewport.width}x${viewport.height}, no horizontal scroll (lesson AC76)`, async ({
    browser,
  }) => {
    expect(longName.title, "the fixture's long course name").toHaveLength(LONG_TITLE_LENGTH);
    const lesson = firstLessonOf(longName);
    const byLongTitle = { name: longName.title, exact: true };

    const lessonPage = await measureWrap(
      browser,
      viewport,
      "light",
      lessonPath(longName.id, lesson.id),
      (page) => crumbs(page).getByRole("link", byLongTitle),
      true,
    );

    expect(lessonPage.link.isOneTextNode, "the course crumb holds one Text node").toBe(true);
    expect(lessonPage.link.lines, "line boxes of the course crumb").toBeGreaterThan(1);
    expect(lessonPage.pageOverflow, "lesson scrollWidth - clientWidth").toBe(0);
    expect(lessonPage.navOverflow, "breadcrumb scrollWidth - clientWidth").toBe(0);
  });
}

// Every width from lesson AC76's narrowest, 320, to the 375 px phone of the design shots: which of them shows a
// "/" left at a line end depends on the font, which differs between macOS and the CI runner (#474).
const CRUMB_SWEEP_FROM = 320;
const CRUMB_SWEEP_TO = 375;
const CRUMB_SWEEP_WIDTHS = Array.from(
  { length: CRUMB_SWEEP_TO - CRUMB_SWEEP_FROM + 1 },
  (_, offset) => CRUMB_SWEEP_FROM + offset,
);
// The desktop width of the design shots, where the crumbs fit one line: recorded, not swept.
const CRUMB_DESKTOP_WIDTH = 1280;
const CRUMB_RECORD_WIDTHS: readonly number[] = [
  CRUMB_SWEEP_FROM,
  CRUMB_SWEEP_TO,
  CRUMB_DESKTOP_WIDTH,
];
const CRUMB_VIEWPORT_HEIGHT = 800;
// A step page has two separators: before the module crumb and before the lesson crumb.
const CRUMB_SEPARATOR_COUNT = 2;
// Rects are rounded to 0.1 px, so a "/" that ends where the next crumb begins may read up to half a
// pixel past it.
const LEFT_OF_NEXT_TOLERANCE_PX = 0.5;
// Line boxes of adjacent lines may overlap a little, so a crumb whose top is within a pixel of the
// previous crumb's bottom is on a line below it.
const NEW_LINE_TOLERANCE_PX = 1;

interface SeparatorPlacement {
  /** 1 for the first "/" of the breadcrumb. */
  ordinal: number;
  isOnNextFirstLine: boolean;
  isLeftOfNext: boolean;
  /** Whether the crumb after the "/" starts below the last line of the crumb before it. */
  startsNewLine: boolean;
}

function separatorPlacementsOf(marks: readonly BreadcrumbMark[]): SeparatorPlacement[] {
  const placements: SeparatorPlacement[] = [];
  for (const [index, mark] of marks.entries()) {
    if (mark.kind !== "separator") continue;
    const ordinal = placements.length + 1;
    const separator = mark.rects[0];
    const next = marks[index + 1]?.rects[0];
    const previous = marks[index - 1]?.rects.at(-1);
    if (separator === undefined || next === undefined || previous === undefined) {
      throw new Error(`breadcrumb separator ${ordinal} or a crumb beside it has no client rect`);
    }
    const [, separatorTop, separatorRight, separatorBottom] = separator;
    const [nextLeft, nextTop, , nextBottom] = next;
    const [, , , previousBottom] = previous;
    placements.push({
      ordinal,
      isOnNextFirstLine: separatorBottom > nextTop && separatorTop < nextBottom,
      isLeftOfNext: separatorRight <= nextLeft + LEFT_OF_NEXT_TOLERANCE_PX,
      startsNewLine: nextTop > previousBottom - NEW_LINE_TOLERANCE_PX,
    });
  }
  return placements;
}

for (const colorScheme of COLOR_SCHEMES) {
  test(`E9 every breadcrumb "/" starts the line of the crumb after it, at each width from ${CRUMB_SWEEP_FROM} to ${CRUMB_SWEEP_TO}, ${colorScheme} (#474)`, async ({
    page,
  }, testInfo) => {
    await storeTheme(page.context(), colorScheme);
    const record: Record<string, BreadcrumbMarks> = {};
    const failures: string[] = [];
    let newLineStarts = 0;

    for (const course of [stub, longName]) {
      await page.goto(lessonPath(course.id, firstLessonOf(course).id));
      await expect(crumbs(page)).toBeVisible();
      expect(await isDarkThemeOn(page), "html has the dark class").toBe(colorScheme === "dark");
      for (const width of [...CRUMB_SWEEP_WIDTHS, CRUMB_DESKTOP_WIDTH]) {
        await page.setViewportSize({ width, height: CRUMB_VIEWPORT_HEIGHT });
        const measured = await crumbs(page).evaluate(breadcrumbMarksOf);
        const separators = measured.marks.filter((mark) => mark.kind === "separator");
        expect(separators, `breadcrumb separators at ${course.id} ${width}px`).toHaveLength(
          CRUMB_SEPARATOR_COUNT,
        );
        if (CRUMB_RECORD_WIDTHS.includes(width)) record[`${course.id} ${width}`] = measured;
        if (width === CRUMB_DESKTOP_WIDTH) continue;
        for (const placement of separatorPlacementsOf(measured.marks)) {
          if (!placement.isOnNextFirstLine || !placement.isLeftOfNext) {
            failures.push(`${course.id} ${width}px separator ${placement.ordinal}`);
          }
          if (placement.startsNewLine) newLineStarts += 1;
        }
      }
    }
    // Before the assertions, so the red run records its numbers too.
    await testInfo.attach(`e9-${colorScheme}`, {
      body: JSON.stringify(record),
      contentType: "application/json",
    });

    expect(failures, "separators that end a line instead of opening the next crumb").toEqual([]);
    expect(newLineStarts, "separators that open a wrapped line across the sweep").toBeGreaterThan(
      0,
    );
    for (const [key, measured] of Object.entries(record)) {
      const linkColor = measured.marks.find((mark) => mark.kind === "link")?.color;
      for (const mark of measured.marks.filter((each) => each.kind === "separator")) {
        expect(mark.color, `the "/" colour at ${key}px`).toBe(linkColor);
      }
    }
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
