import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";
import { homeTitle, myCoursesTitle, retryLabel, rootErrorTitle } from "../lib/copy";
import { type CourseStage, createCourseStage } from "../lib/course-stage";
import { catalogPath, MY_COURSES_PATH } from "../lib/routes";
import { COURSE_DIR, type DockerRun, resolveStackWebContainer } from "../lib/stack-web-container";
import { baseURL, DESTRUCTIVE_E2E, isSwitchOn, STACK_COMPOSE_PROJECT } from "../playwright.config";
import { repoCourse } from "./course";
import { expectEmptyDashboardStatus } from "./dashboard-status";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { expectNoHorizontalScroll, sidebar } from "./frame";

// The course read errors and their retries on the stack's own course root (#222, #525): the dashboard's root error
// (ES2) with the frame's two fixed places, and one retry per page that loads after the error (dashboard AC8, my
// courses AC5, catalog AC8). Each test stages its state inside the stack's web container with `docker exec -u 0`
// through lib/course-stage.ts and undoes it after, so it has the same gate as course-unreadable.spec.ts: the switch,
// the destructive decision and E2E_COMPOSE_PROJECT.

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

const execFileAsync = promisify(execFile);
const docker: DockerRun = async (args) => (await execFileAsync("docker", [...args])).stdout;

const course = await repoCourse();
const repoCourseFile = `${COURSE_DIR}/${course.id}/course.yaml`;

let stage: CourseStage | undefined;

test.beforeEach(async () => {
  stage = undefined;
  if (!DESTRUCTIVE_E2E.isAllowed) throw new CourseStatesRefusedError(DESTRUCTIVE_E2E.reason);
  const containerId = await resolveStackWebContainer(
    { hostPort: new URL(baseURL).port, expectedProject: STACK_COMPOSE_PROJECT },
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

const NARROWEST_WIDTH = 320;

test("E4 a course root that cannot be read shows the root error alone, and the frame its two fixed places (ES2, FR4)", async ({
  page,
}) => {
  await staged().chmod(COURSE_DIR, "a-r");

  await page.goto("/");
  await waitForHydration(page.locator("#root-error-title"), "root error hydrated");

  const main = page.getByRole("main");
  const title = main.getByRole("heading", { level: 2, name: rootErrorTitle, exact: true });
  await expect(title).toHaveAttribute("tabindex", "-1");
  await expect(main.getByRole("button")).toHaveText([retryLabel]);
  await expect(main.locator("#next-lesson-heading")).toHaveCount(0);
  await expect(main.locator('[role="alert"]')).toHaveCount(0);
  await expectEmptyDashboardStatus(main);
  await expect(sidebar(page).getByRole("link")).toHaveText([homeTitle, myCoursesTitle]);
  await page.setViewportSize({ width: NARROWEST_WIDTH, height: 800 });
  await expectNoHorizontalScroll(page, `the root error at ${NARROWEST_WIDTH}`);
});

/** Opens `path` with `titleId` shown, makes `file` readable again and presses the page's only retry. */
async function retryAfterRestore(
  page: Page,
  path: string,
  titleId: string,
  file: string,
): Promise<void> {
  await page.goto(path);
  await waitForHydration(page.locator(`#${titleId}`), `${titleId} hydrated`);
  await staged().restoreMode(file);

  await page.getByRole("main").getByRole("button", { name: retryLabel, exact: true }).click();
}

test("E-R1 a dashboard root retry that loads focuses the Card heading (dashboard AC8)", async ({
  page,
}) => {
  await staged().chmod(COURSE_DIR, "a-r");

  await retryAfterRestore(page, "/", "root-error-title", COURSE_DIR);

  await expect(page.locator("#next-lesson-heading")).toBeFocused();
});

test("E-R2 a my courses root retry that loads focuses the h1 (my courses AC5)", async ({
  page,
}) => {
  await staged().chmod(COURSE_DIR, "a-r");

  await retryAfterRestore(page, MY_COURSES_PATH, "root-error-title", COURSE_DIR);

  await expect(page.locator("#my-courses-title")).toBeFocused();
  await expect(page.locator("main tbody tr").first()).toBeVisible();
});

test("E-R3 a catalog retry that loads focuses the course h1 (catalog AC8)", async ({ page }) => {
  await staged().chmod(repoCourseFile, "a-r");

  await retryAfterRestore(page, catalogPath(course.id), "course-error-title", repoCourseFile);

  await expect(page.locator("#course-title")).toBeFocused();
  await expect(page.locator("#course-title")).toHaveText(course.title);
});
