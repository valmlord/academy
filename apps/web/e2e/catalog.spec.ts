import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  closeLabel,
  moduleNotStartedMark,
  nextLessonMark,
  noCountedLessonsInCourseMessage,
  noModuleLessonsMessage,
  noReadyLessonsMessage,
  programHeading,
  projectPrefix,
  sessionExpiredMessage,
  signInAgainLabel,
} from "../lib/copy";
import { courseLineText } from "../lib/course/line-text";
import {
  type CourseLineView,
  FIRST_RUN_PROGRESS,
  type ModuleView,
  toModuleViews,
} from "../lib/course/view";
import { catalogPath, lessonPath, lessonStepPath } from "../lib/routes";
import { repoCatalog, repoCourse } from "./course";
import { trackLoadFailures, useOwnBucket } from "./fixtures";
import { isNavigationRequest } from "./held-navigation";
import { dialogLessonLink, moduleButton, openModuleDialog } from "./module-dialog";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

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

/** The modules of the repo course as the page shows them on a first run. */
async function repoModules(): Promise<ModuleView[]> {
  return toModuleViews(await repoCourse(), FIRST_RUN_PROGRESS, { kind: "failed" }, new Set());
}

/** The module that holds the course's next lesson, and that lesson's id. */
async function repoNextModule(): Promise<{ module: ModuleView; lessonId: string }> {
  for (const module of await repoModules()) {
    if (module.marker !== null) return { module, lessonId: module.marker.lessonId };
  }
  throw new CatalogSpecSetupError("a course with a next lesson");
}

test("C1 shows the course line, then the program with one button per module and its state (AC1, AC2, AC5)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const modules = await repoModules();

  await page.goto(catalogPath(catalog.id));

  const main = page.locator("main");
  await expect(page).toHaveTitle(catalog.title);
  await expect(main.getByRole("heading")).toHaveText([catalog.title, programHeading]);
  await expect(main).toContainText(courseLineCopy(catalog.line));
  const rows = main.getByRole("list", { name: programHeading, exact: true }).getByRole("listitem");
  await expect(rows).toHaveCount(modules.length);
  for (const [index, module] of modules.entries()) {
    const button = rows.nth(index).getByRole("button");
    if (module.lessons.length === 0) {
      await expect(rows.nth(index)).toContainText(noModuleLessonsMessage);
      await expect(button, `${module.id} has no button`).toHaveCount(0);
      continue;
    }
    const state = module.dot === null ? "" : moduleNotStartedMark;
    await expect(button).toHaveAccessibleName(
      `${module.isProject ? projectPrefix : ""}${module.title}${state}`,
    );
    await expect(button.locator("[data-dot]")).toHaveCount(module.dot === null ? 0 : 1);
  }
  await expect(main.getByRole("link"), "no lesson link outside a dialog").toHaveCount(0);
});

test("C2 a module opens its dialog on the next lesson, Esc returns to its button, and a lesson link opens the lesson (AC3)", async ({
  page,
}) => {
  const { id: courseId } = await repoCatalog();
  const { module, lessonId } = await repoNextModule();
  await page.goto(catalogPath(courseId));

  const dialog = await openModuleDialog(page, module.id);

  await expect(dialog).toHaveAccessibleName(module.title);
  await expect(dialog.getByRole("rowheader")).toHaveText(
    module.lessons.map((lesson) =>
      lesson.id === lessonId ? `${lesson.title}${nextLessonMark}` : lesson.title,
    ),
  );
  for (const lesson of module.lessons) {
    for (const step of ["quiz", "practice"] as const) {
      await expect(
        dialog.locator(`a[href="${lessonStepPath(courseId, lesson.id, step)}"]`),
        `${lesson.id} ${step} dots`,
      ).toHaveCount(lesson[step] === null ? 0 : 1);
    }
  }
  await expect(dialogLessonLink(dialog, courseId, lessonId)).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(moduleButton(page, module.id)).toBeFocused();

  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: closeLabel, exact: true }).click();
  await expect(moduleButton(page, module.id)).toBeFocused();

  await page.keyboard.press("Enter");
  await dialogLessonLink(dialog, courseId, lessonId).click();
  const lesson = module.lessons.find((candidate) => candidate.id === lessonId);
  await expect(page.getByRole("heading", { level: 1, name: lesson?.title })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("C2-press a lesson link closes the dialog at the press, before the lesson arrives, and the arrival moves no focus (A764-4, ia.md NV6)", async ({
  page,
}) => {
  const { id: courseId } = await repoCatalog();
  const { module, lessonId } = await repoNextModule();
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let isNavigationHeld = false;
  await page.route(
    (url) => url.pathname === lessonPath(courseId, lessonId),
    async (route) => {
      if (isNavigationRequest(route.request())) {
        isNavigationHeld = true;
        await released;
      }
      await route.continue();
    },
  );
  await page.goto(catalogPath(courseId));
  const dialog = await openModuleDialog(page, module.id);

  await dialogLessonLink(dialog, courseId, lessonId).click();

  await expect.poll(() => isNavigationHeld, { message: "the navigation is held" }).toBe(true);
  await expect(dialog, "closed while the lesson is still loading").toHaveCount(0);
  await expect(moduleButton(page, module.id), "no element took the focus yet").toBeFocused();

  release();

  const lesson = module.lessons.find((candidate) => candidate.id === lessonId);
  await expect(page.getByRole("heading", { level: 1, name: lesson?.title })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  // The course page is no lesson step, so the step change's move to the h1 does not apply; the button left with it.
  await expect(page.locator("body"), "no focus move on arrival").toBeFocused();
});

test("C3 a #<moduleId> arrival focuses the module button without opening its dialog, and a malformed hash does nothing (AC4)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const { module: first } = await repoNextModule();
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));

  await page.goto(`${catalogPath(catalog.id)}#${first.id}`);
  await expect(moduleButton(page, first.id)).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto(`${catalogPath(catalog.id)}#%E0%A4`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: catalog.title })).toBeVisible();
  expect(pageErrors.map(String), "page errors").toEqual([]);
});

test("a rejected session fills the alert container without moving focus (F2.1)", async ({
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
  const button = moduleButton(page, (await repoNextModule()).module.id);
  await button.focus();

  release();

  await expect(alertContainer).toContainText(sessionExpiredMessage);
  await expect(page.getByRole("link", { name: signInAgainLabel })).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent(catalogPath(catalog.id))}`,
  );
  await expect(button).toBeFocused();
});

test("a module button draws the global focus ring, inside its box (E-ring)", async ({ page }) => {
  const catalog = await repoCatalog();
  const { module } = await repoNextModule();
  const button = moduleButton(page, module.id);

  await page.goto(`${catalogPath(catalog.id)}#${module.id}`);
  await expect(button).toBeFocused();
  // Back to the button by the keyboard, so :focus-visible does not depend on how the arrival focused it.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");

  // Read right after the key press, in one evaluate: a retrying assertion would wait out a fade of
  // outline-color . The probe sits inside the button, so var(--ring) resolves in
  // the button's own theme scope and the test holds no colour value.
  const read = await button.evaluate((element) => {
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
    outlineOffset: "-2px",
    outlineColor: read.ringColor,
    boxShadow: "none",
  });
});
