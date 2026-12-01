import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  courseErrorTitle,
  nextLessonHeading,
  otherCoursesHeading,
  retryLabel,
  rootErrorTitle,
} from "../lib/copy";
import { type CourseStage, createCourseStage } from "../lib/course-stage";
import { catalogPath } from "../lib/routes";
import { COURSE_DIR, type DockerRun, resolveStackWebContainer } from "../lib/stack-web-container";
import {
  baseURL,
  COURSE_UNREADABLE_PROJECT,
  DESTRUCTIVE_E2E,
  isSwitchOn,
} from "../playwright.config";
import { FIXTURE_COURSE_ROOT, fixtureCourse, repoCourse, repoCourses } from "./course";
import { dashboardStatus, expectEmptyDashboardStatus } from "./dashboard-status";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import {
  expectFocusKept,
  expectTextKept,
  holdRefresh,
  pressRetryHeld,
  STAY_WINDOW_MS,
} from "./held-refresh";

// The dashboard and catalog course states (#222: ES1 beside a readable course, ES2, ES7 with RG2, RO1 with and
// without a Card, FB1 (a stand-in for the progress walk), FB2 for a removed course, FB6 and FB7) on the stack's own
// course root. Each test stages its state inside the stack's web container with `docker exec -u 0` through
// lib/course-stage.ts and undoes it after, so it has the same gate as course-unreadable.spec.ts: the switch, the
// destructive decision and E2E_COMPOSE_PROJECT.

test.skip(
  !isSwitchOn("E2E_COURSE_UNREADABLE"),
  "needs a disposable stack whose course root the spec may change: E2E_COURSE_UNREADABLE=1",
);
// Not serial: in serial mode a failure skips the remaining tests, and with them the other outcomes.
test.describe.configure({ mode: "default" });

class CourseStatesRefusedError extends Error {
  constructor(reason: string) {
    super(`the destructive e2e decision refused this stack: ${reason}`);
    this.name = "CourseStatesRefusedError";
  }
}

class NoCourseStageError extends Error {
  constructor() {
    super("no course stage was made for this test, so its course root cannot change");
    this.name = "NoCourseStageError";
  }
}

class NoRepoCourseError extends Error {
  constructor() {
    super("course/ holds no course, so no repo block stays beside the staged one");
    this.name = "NoRepoCourseError";
  }
}

class NoRepoModuleError extends Error {
  constructor(courseId: string) {
    super(`course ${courseId} lists no module, so no module file can be made unreadable`);
    this.name = "NoRepoModuleError";
  }
}

class StagedCourseIdTakenError extends Error {
  constructor(id: string) {
    super(`course/ holds a course ${id}, the id this spec stages and removes`);
    this.name = "StagedCourseIdTakenError";
  }
}

const execFileAsync = promisify(execFile);
const docker: DockerRun = async (args) => (await execFileAsync("docker", [...args])).stdout;

// The committed fixture course with one planned module: it passes the lesson schema beside the repo's course and
// loads in the empty form, so it never becomes the Card course.
const STAGED_ID = "zzz-empty-course";
const STAGED = `${COURSE_DIR}/${STAGED_ID}`;
const STAGED_MODULE_DIR = "00-planned-module";
const STAGED_FILES = ["course.yaml", `${STAGED_MODULE_DIR}/module.yaml`];

const repoIds = (await repoCourses()).map((tree) => tree.id);
if (repoIds.includes(STAGED_ID)) throw new StagedCourseIdTakenError(STAGED_ID);
const lastRepoId = repoIds.at(-1);
if (lastRepoId === undefined) throw new NoRepoCourseError();
const course = await repoCourse();
const stagedTitle = (await fixtureCourse(STAGED_ID)).title;
const repoCourseFile = `${COURSE_DIR}/${course.id}/course.yaml`;
const firstRepoModule = course.modules[0];
if (firstRepoModule === undefined) throw new NoRepoModuleError(course.id);
// Not in the stack's course record (isolated-stack.sh, ci.yml): the stage's own undo restores and verifies its mode.
const repoModuleFile = `${COURSE_DIR}/${firstRepoModule.dir}/module.yaml`;

let stage: CourseStage | undefined;

test.beforeEach(async () => {
  stage = undefined;
  if (!DESTRUCTIVE_E2E.isAllowed) throw new CourseStatesRefusedError(DESTRUCTIVE_E2E.reason);
  const containerId = await resolveStackWebContainer(
    { hostPort: new URL(baseURL).port, expectedProject: COURSE_UNREADABLE_PROJECT },
    docker,
  );
  stage = createCourseStage(containerId, docker);
});

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

test.afterEach(async () => {
  await stage?.undo();
});

function staged(): CourseStage {
  if (stage === undefined) throw new NoCourseStageError();
  return stage;
}

/** Copies the fixture course's files into the staged directory, its module directory made first. */
async function makeStagedCourseReadable(): Promise<void> {
  await staged().makeDir(`${STAGED}/${STAGED_MODULE_DIR}`);
  for (const file of STAGED_FILES) {
    const text = await readFile(path.join(FIXTURE_COURSE_ROOT, STAGED_ID, file), "utf8");
    await staged().writeFile(`${STAGED}/${file}`, text);
  }
}

function blockOf(page: Page, name: string): Locator {
  return page.getByRole("main").getByRole("region", { name, exact: true });
}

async function openDashboardWithStagedError(page: Page): Promise<void> {
  await page.goto("/");
  await waitForHydration(page.locator(`#course-${STAGED_ID}-error-title`), "staged block hydrated");
}

test("E1 a course without course.yaml beside a readable one is an error block named by its id (ES1, ES10)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);

  await openDashboardWithStagedError(page);

  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: nextLessonHeading, exact: true })).toContainText(
    course.title,
  );
  const block = blockOf(page, STAGED_ID);
  await expect(block.getByRole("heading", { level: 2 })).toHaveText(STAGED_ID);
  await expect(block.getByRole("link")).toHaveCount(0);
  await expect(
    block.getByRole("heading", { level: 3, name: courseErrorTitle, exact: true }),
  ).toHaveAttribute("tabindex", "-1");
  const button = block.getByRole("button");
  await expect(button).toHaveText([retryLabel]);
  await expect(button).toHaveAccessibleDescription(STAGED_ID);
  await expect(blockOf(page, course.title)).toBeVisible();
});

test("E2 a block retry that loads focuses the block's h2 with a Card before and after (RO1)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await makeStagedCourseReadable();

  await blockOf(page, STAGED_ID).getByRole("button", { name: retryLabel }).click();

  const heading = page.locator(`#course-${STAGED_ID}-heading`);
  await expect(heading).toBeFocused();
  await expect(heading).toHaveText(stagedTitle);
  await expect(page.locator("#next-lesson-heading")).toBeVisible();
});

test("E3 a block retry that loads focuses the block's h2 with no Card before or after (RO1)", async ({
  page,
}) => {
  for (const id of repoIds) await staged().chmod(`${COURSE_DIR}/${id}/course.yaml`, "a-r");
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await makeStagedCourseReadable();

  await blockOf(page, STAGED_ID).getByRole("button", { name: retryLabel }).click();

  await expect(page.locator(`#course-${STAGED_ID}-heading`)).toBeFocused();
  await expect(page.locator("#next-lesson-heading")).toHaveCount(0);
});

test("E4 a course root that cannot be read shows the root error alone (ES2)", async ({ page }) => {
  await staged().chmod(COURSE_DIR, "a-r");

  await page.goto("/");
  await waitForHydration(page.locator("#root-error-title"), "root error hydrated");

  const main = page.getByRole("main");
  const title = main.getByRole("heading", { level: 2, name: rootErrorTitle, exact: true });
  await expect(title).toHaveAttribute("tabindex", "-1");
  await expect(main.getByRole("button")).toHaveText([retryLabel]);
  await expect(main.locator('section[aria-labelledby^="course-"]')).toHaveCount(0);
  await expect(main.locator("#next-lesson-heading")).toHaveCount(0);
  await expect(main.locator('[role="alert"]')).toHaveCount(0);
  await expectEmptyDashboardStatus(main);
});

/** The repo course's catalog failing beside the staged course; resolves with the staged course's link. */
async function openCatalogError(page: Page): Promise<Locator> {
  await staged().makeDir(STAGED);
  await staged().chmod(repoCourseFile, "a-r");
  await page.goto(catalogPath(course.id));
  await waitForHydration(page.locator("#course-error-title"), "catalog course error hydrated");
  return page
    .getByRole("region", { name: otherCoursesHeading, exact: true })
    .getByRole("link", { name: STAGED_ID, exact: true });
}

test("E5 a catalog whose course fails lists the other course by its id (ES7)", async ({ page }) => {
  const link = await openCatalogError(page);

  await expect(link).toHaveAttribute("href", catalogPath(STAGED_ID));
});

test("E6 an other-courses link focused while the catalog retry is held keeps focus when the course loads (ES7, RG2)", async ({
  page,
}) => {
  const link = await openCatalogError(page);
  const catalogOfCourse = catalogPath(course.id);
  await staged().restoreMode(repoCourseFile);
  const hold = await holdRefresh(page, catalogOfCourse);
  try {
    const { answerArrived } = await pressRetryHeld(page, catalogOfCourse, hold);
    await link.focus();

    hold.release();
    await answerArrived;
    await expect(page.getByRole("heading", { level: 1, name: course.title })).toBeVisible();

    await expectFocusKept(link, STAY_WINDOW_MS);
  } finally {
    hold.release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

/** Holds the dashboard's refresh, presses the only retry in main, runs `whileHeld`, then lets the answer in. */
async function retryDashboardHeld(page: Page, whileHeld: () => Promise<void>): Promise<void> {
  const hold = await holdRefresh(page, "/");
  try {
    const { answerArrived } = await pressRetryHeld(page, "/", hold);
    await whileHeld();
    hold.release();
    await answerArrived;
  } finally {
    hold.release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
}

test("E7 a focused module row that the re-read removes leaves focus on its block's h2 (FB1 stand-in, AC81, AC91)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await makeStagedCourseReadable();
  await staged().chmod(repoCourseFile, "a-r");

  await retryDashboardHeld(page, async () => {
    await blockOf(page, course.title).getByRole("link").last().focus();
  });

  await expect(page.locator(`#course-${course.id}-heading`)).toBeFocused();
});

test("E8 a block retry whose course was removed focuses the last block's h2 (FB2, AC92)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await staged().removeDir(STAGED);

  await blockOf(page, STAGED_ID).getByRole("button", { name: retryLabel }).click();

  await expect(page.locator(`#course-${lastRepoId}-heading`)).toBeFocused();
});

test("E9 a focused Card link that the re-read removes with the Card leaves focus on the first block's h2 (FB6, AC96)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await makeStagedCourseReadable();
  for (const id of repoIds) await staged().chmod(`${COURSE_DIR}/${id}/course.yaml`, "a-r");

  await retryDashboardHeld(page, async () => {
    await page
      .getByRole("main")
      .getByRole("region", { name: nextLessonHeading, exact: true })
      .getByRole("link")
      .focus();
  });

  await expect(page.locator(`#course-${course.id}-heading`)).toBeFocused();
  await expect(page.locator("#next-lesson-heading")).toHaveCount(0);
});

test("E10 a block retry that finds the course root unreadable focuses the root error title and announces nothing (FB7, AC97, AN1)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await staged().chmod(COURSE_DIR, "a-r");

  await blockOf(page, STAGED_ID).getByRole("button", { name: retryLabel }).click();

  await expect(page.locator("#root-error-title")).toBeFocused();
  await expectTextKept(dashboardStatus(page), "", STAY_WINDOW_MS);
});

/** E11's walk: the staged block loads while the repo course's module became unreadable. */
async function retryStagedWhileRepoModuleBreaks(page: Page): Promise<void> {
  await staged().makeDir(STAGED);
  await openDashboardWithStagedError(page);
  await makeStagedCourseReadable();
  await staged().chmod(repoModuleFile, "a-r");

  await blockOf(page, STAGED_ID).getByRole("button", { name: retryLabel }).click();
}

test("E11 a block retry that loads announces a course that broke meanwhile by its title (AC83, AN1)", async ({
  page,
}) => {
  await retryStagedWhileRepoModuleBreaks(page);

  await expect(page.locator(`#course-${STAGED_ID}-heading`)).toBeFocused();
  await expect(dashboardStatus(page)).toHaveText(`${courseErrorTitle}: ${course.title}`);
});

test("E13 a root retry that loads only error blocks announces each in list order (RO4, AN1)", async ({
  page,
}) => {
  await staged().makeDir(STAGED);
  for (const id of repoIds) await staged().chmod(`${COURSE_DIR}/${id}/course.yaml`, "a-r");
  await staged().chmod(COURSE_DIR, "a-r");
  await page.goto("/");
  await waitForHydration(page.locator("#root-error-title"), "root error hydrated");
  await staged().restoreMode(COURSE_DIR);

  await page.getByRole("main").getByRole("button", { name: retryLabel }).click();

  // The default sort, as node-fs.ts lists the course root.
  const ids = [...repoIds, STAGED_ID].sort();
  await expect(page.locator(`#course-${ids[0]}-heading`)).toBeFocused();
  await expect(dashboardStatus(page)).toHaveText(
    ids.map((id) => `${courseErrorTitle}: ${id}`).join(". "),
  );
});

test("E14 the next retry empties the status container at the press (AN1)", async ({ page }) => {
  await retryStagedWhileRepoModuleBreaks(page);
  const status = dashboardStatus(page);
  await expect(status).toHaveText(`${courseErrorTitle}: ${course.title}`);
  await staged().restoreMode(repoModuleFile);

  await retryDashboardHeld(page, async () => {
    await expect(status).toBeEmpty();
  });

  await expect(page.locator(`#course-${course.id}-heading`)).toBeFocused();
  await expectTextKept(status, "", STAY_WINDOW_MS);
});
