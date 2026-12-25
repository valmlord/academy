import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";
import {
  homeTitle,
  lessonTextErrorTitle,
  myCoursesTitle,
  retryLabel,
  rootErrorTitle,
} from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { type CourseStage, createCourseStage } from "../lib/course-stage";
import { hasStep } from "../lib/lesson-steps/steps";
import { catalogPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { COURSE_DIR, type DockerRun, resolveStackWebContainer } from "../lib/stack-web-container";
import { baseURL, DESTRUCTIVE_E2E, isSwitchOn, STACK_COMPOSE_PROJECT } from "../playwright.config";
import { repoCourse, repoLessons } from "./course";
import { expectEmptyDashboardStatus } from "./dashboard-status";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { expectNoHorizontalScroll, sidebar } from "./frame";
import {
  isPrefetchOfPath,
  isRequestForPath,
  PREFETCH_CHECK_TIMEOUT_MS,
  PREFETCH_SETTLE_MS,
  watchRequests,
} from "./request-watch";
import { openTheoryDialog } from "./theory-dialog";

// The course read errors and their retries on the stack's own course root (#222, #525): the dashboard's root error
// (ES2) with the frame's two fixed places, and one retry per page that loads after the error (dashboard AC8, my
// courses AC5, catalog AC7). Each test stages its state inside the stack's web container with `docker exec -u 0`
// through lib/course-stage.ts and undoes it after, so it has the same gate as course-unreadable.spec.ts: the switch,
// the destructive decision and E2E_COMPOSE_PROJECT. The theory dialog's retry (#794) reads one lesson's theory.md so.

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

test("E-R4 a retry in the theory dialog of the quiz step that loads the text focuses it in the open dialog (#794)", async ({
  page,
}) => {
  const lesson = (await repoLessons()).find(
    ({ view, steps }) => view.courseId === course.id && hasStep(steps, "quiz"),
  )?.view;
  const lessonDir = lesson === undefined ? undefined : findLesson(course, lesson.id)?.node.dir;
  if (lesson === undefined || lessonDir === undefined) {
    throw new Error(`${course.id} needs a visible lesson with a quiz`);
  }
  const theoryFile = `${COURSE_DIR}/${lessonDir}/theory.md`;
  await staged().chmod(theoryFile, "a-r");
  await page.goto(lessonStepPath(course.id, lesson.id, "quiz"));
  const dialog = await openTheoryDialog(page, lesson.title);
  await expect(dialog.getByRole("heading", { name: lessonTextErrorTitle })).toBeVisible();
  await staged().restoreMode(theoryFile);

  await dialog.getByRole("button", { name: retryLabel, exact: true }).click();

  await expect(dialog.locator("#theory-text")).toBeFocused();
  await expect(dialog.locator("#theory-text .prose")).toBeVisible();
});

// #646: router.refresh() after the retry prefetches the links in view again (Next 16.4.5 refresh-reducer.js and
// links.js pingVisibleLinks), so neither link to / on the frame page may send a request for / after it. The Sheet's
// link is not here: the Sheet is a modal, so the retry cannot be pressed while it is open, and a closed Sheet mounts
// no link. The myCoursesTitle link of the sidebar is the control, as in home-links-prefetch.spec.ts.
test(`PF-retry ${retryLabel} on the catalog course error sends no request for / from the header or the sidebar link (#646)`, async ({
  page,
}) => {
  test.setTimeout(PREFETCH_CHECK_TIMEOUT_MS);
  await staged().chmod(repoCourseFile, "a-r");
  const root = watchRequests(page, isRequestForPath("/"));
  const control = watchRequests(page, isPrefetchOfPath(MY_COURSES_PATH));
  await page.goto(catalogPath(course.id));
  await waitForHydration(page.locator("#course-error-title"), "course-error-title hydrated");
  await expect
    .poll(control.count, { message: "the load's prefetch pass prefetched the control link" })
    .toBeGreaterThanOrEqual(1);
  await sleep(PREFETCH_SETTLE_MS);
  const afterLoad = root.count();
  const controlBase = control.count();

  await staged().restoreMode(repoCourseFile);
  await page.getByRole("main").getByRole("button", { name: retryLabel, exact: true }).click();
  await expect(page.locator("#course-title")).toBeVisible();
  await expect
    .poll(control.count, { message: "the refresh after the retry prefetched the control link" })
    .toBeGreaterThan(controlBase);
  await sleep(PREFETCH_SETTLE_MS);

  const afterRetry = root.count() - afterLoad;
  console.log(
    `#646 PF-retry: requests for / after load=${afterLoad} after retry=${afterRetry}; control prefetches after load=${controlBase} after retry=${control.count() - controlBase}`,
  );
  expect({ afterLoad, afterRetry }, root.lines().join("\n")).toEqual({
    afterLoad: 0,
    afterRetry: 0,
  });
});
