import { expect, type Locator, type Page, test } from "@playwright/test";
import { moduleHeading } from "../components/catalog/module-section";
import { courseLineText } from "../components/course/course-line";
import { lessonLineTitle } from "../components/course/lesson-line";
import {
  durationLabel,
  lessonNotStartedLabel,
  lessonTypeLabels,
  nextLessonHeading,
  noCountedLessonsInCourseMessage,
  noModuleLessonsMessage,
  noReadyLessonsMessage,
  outcomesHeading,
  prerequisiteNotePrefix,
  sessionExpiredMessage,
  signInAgainLabel,
} from "../lib/copy";
import type { CourseLineView, CourseProgramView } from "../lib/course/view";
import { catalogPath, lessonPath } from "../lib/routes";
import { repoCatalog } from "./course";
import { trackLoadFailures, useOwnBucket } from "./fixtures";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

// #525 removed the catalog's other-courses section and its copy key; the spec still asserts its absence (A525-15).
const REMOVED_OTHER_COURSES_HEADING = "Другие курсы";

/** The stack under test lacks what a catalog spec needs. */
class CatalogSpecSetupError extends Error {
  constructor(needed: string) {
    super(`the catalog spec needs ${needed}`);
    this.name = "CatalogSpecSetupError";
  }
}

/** The text of a course line that is not the progress error; the spec runs on a readable first-run database. */
function courseLineCopy(line: CourseLineView | null): string {
  if (line === null || line.kind === "progress-unavailable") {
    throw new CatalogSpecSetupError("a readable progress store");
  }
  if (line.kind === "count") return courseLineText(line.passed, line.total);
  return line.kind === "no-counted" ? noCountedLessonsInCourseMessage : noReadyLessonsMessage;
}

function lessonLines(catalog: CourseProgramView): CourseProgramView["modules"][number]["lessons"] {
  return catalog.modules.flatMap((module) => module.lessons);
}

function moduleSection(page: Page, module: { number: string; title: string }): Locator {
  return page.getByRole("region", { name: moduleHeading(module), exact: true });
}

test("C1 shows the course line, one section per module with closed outcomes and lesson lines, and one marker (AC1-AC4)", async ({
  page,
}) => {
  const catalog = await repoCatalog();

  await page.goto(catalogPath(catalog.id));

  await expect(page).toHaveTitle(catalog.title);
  await expect(page.getByRole("heading", { level: 1, name: catalog.title })).toBeVisible();
  await expect(page.locator("main")).toContainText(courseLineCopy(catalog.line));
  const sections = page.locator("main section");
  await expect(sections).toHaveCount(catalog.modules.length);
  for (const [index, module] of catalog.modules.entries()) {
    const section = moduleSection(page, module);
    await expect(sections.nth(index)).toHaveAttribute("id", module.id);
    await expect(
      section.getByRole("heading", { level: 2, name: moduleHeading(module), exact: true }),
    ).toBeVisible();
    const trigger = section.getByRole("button", { name: outcomesHeading });
    await expect(trigger).toHaveCount(module.outcomes.length > 0 ? 1 : 0);
    if (module.outcomes.length > 0) await expect(trigger).toHaveAttribute("aria-expanded", "false");
    const lessonList = section.getByRole("list", { name: moduleHeading(module), exact: true });
    if (module.lessons.length === 0) {
      await expect(section.getByText(noModuleLessonsMessage, { exact: true })).toBeVisible();
      await expect(lessonList, "no list in a module without visible lessons").toHaveCount(0);
      continue;
    }
    const rows = lessonList.getByRole("listitem");
    await expect(rows).toHaveCount(module.lessons.length);
    for (const [rowIndex, lesson] of module.lessons.entries()) {
      const lineLink = rows.nth(rowIndex).getByRole("link").first();
      await expect(lineLink).toContainText(lessonLineTitle(lesson));
      await expect(lineLink).toContainText(durationLabel(lesson.estimatedMinutes));
      await expect(lineLink).toContainText(lessonNotStartedLabel);
      await expect(lineLink).toHaveAttribute("href", lessonPath(catalog.id, lesson.id));
    }
  }
  const marked = lessonLines(catalog).filter((lesson) => lesson.isNext);
  await expect(page.locator("main").getByText(nextLessonHeading, { exact: true })).toHaveCount(
    marked.length,
  );
  for (const lesson of marked) {
    await expect(
      page
        .locator("main li")
        .filter({ hasText: lessonLineTitle(lesson) })
        .first(),
    ).toContainText(nextLessonHeading);
  }
  for (const typeLabel of Object.values(lessonTypeLabels)) {
    await expect(page.locator("main section").getByText(typeLabel, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole("region", { name: REMOVED_OTHER_COURSES_HEADING })).toHaveCount(0);
});

test("C3 a #<moduleId> arrival focuses the module heading, and a malformed hash does nothing (AC6)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const [first] = catalog.modules;
  if (first === undefined) throw new CatalogSpecSetupError("a course with a module");
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));

  await page.goto(`${catalogPath(catalog.id)}#${first.id}`);
  await expect(page.locator(`#${first.id}-heading`)).toBeFocused();

  await page.goto(`${catalogPath(catalog.id)}#%E0%A4`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: catalog.title })).toBeVisible();
  expect(pageErrors.map(String), "page errors").toEqual([]);
});

test("C2 shows the prerequisite notes the view computes, each link right after its line in the Tab order (AC5)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const noted = lessonLines(catalog).filter((lesson) => lesson.prerequisites.length > 0);
  expect(noted.length, "the first run shows at least one prerequisite note").toBeGreaterThan(0);

  await page.goto(catalogPath(catalog.id));

  await expect(page.locator("main li > p")).toHaveCount(noted.length);
  for (const lesson of noted) {
    const row = page.locator("main li").filter({
      has: page.getByText(lessonLineTitle(lesson), { exact: true }),
    });
    await expect(row.locator("p")).toHaveText(
      prerequisiteNotePrefix + lesson.prerequisites.map((p) => p.title).join(", "),
    );
    await row.getByRole("link").first().focus();
    for (const prerequisite of lesson.prerequisites) {
      await page.keyboard.press("Tab");
      const link = row.getByRole("link", { name: prerequisite.title, exact: true });
      await expect(link).toBeFocused();
      await expect(link).toHaveAttribute("href", lessonPath(catalog.id, prerequisite.id));
    }
  }
});

test("a rejected session fills the alert container without moving focus (AC10)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/get-session", async (route) => {
    await released;
    await route.fulfill({ status: 200, contentType: "application/json", body: "null" });
  });
  await page.goto(catalogPath(catalog.id));
  const alertContainer = page.locator('[data-notifications] > [role="alert"]');
  await expect(alertContainer).toBeEmpty();
  const [first] = lessonLines(catalog);
  if (first === undefined) throw new CatalogSpecSetupError("a course with a visible lesson");
  const lineLink = page.locator(`main a[href="${lessonPath(catalog.id, first.id)}"]`).first();
  await lineLink.focus();

  release();

  await expect(alertContainer).toContainText(sessionExpiredMessage);
  await expect(page.getByRole("link", { name: signInAgainLabel })).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent(catalogPath(catalog.id))}`,
  );
  await expect(lineLink).toBeFocused();
});

test("a lesson line draws the global focus ring, not a registry ring (E-ring)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const firstModule = catalog.modules.find((module) => module.lessons.length > 0);
  if (firstModule === undefined) throw new CatalogSpecSetupError("a module with a visible lesson");

  await page.goto(`${catalogPath(catalog.id)}#${firstModule.id}`);
  await expect(page.locator(`#${firstModule.id}-heading`)).toBeFocused();
  // From the module heading, the next stops are its outcomes trigger (when it has outcomes) and the first line.
  await page.keyboard.press("Tab");
  if (firstModule.outcomes.length > 0) await page.keyboard.press("Tab");

  const firstRow = page.locator("main ul[aria-labelledby] > li > a").first();
  // Read right after the key press, in one evaluate: a retrying assertion would wait out a fade of
  // outline-color (the risk item.tsx describes). The probe sits inside the row, so var(--ring) resolves in
  // the row's own theme scope and the test holds no colour value.
  const read = await firstRow.evaluate((element) => {
    const style = getComputedStyle(element);
    const ring = {
      isFocused: element === document.activeElement,
      isFocusVisible: element.matches(":focus-visible"),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
    };
    const probe = document.createElement("span");
    probe.style.outlineColor = "var(--ring)";
    element.append(probe);
    const ringColor = getComputedStyle(probe).outlineColor;
    probe.remove();
    return { ring, ringColor };
  });
  expect(read.ring).toEqual({
    isFocused: true,
    isFocusVisible: true,
    outlineStyle: "solid",
    outlineWidth: "2px",
    outlineOffset: "2px",
    outlineColor: read.ringColor,
    boxShadow: "none",
  });
});
