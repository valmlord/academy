import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  brandName,
  checkStateErrorTitle,
  checksHeading,
  courseErrorTitle,
  homeTitle,
  mentorRemarksErrorText,
  mentorRemarksHeading,
  myCoursesTitle,
  programHeading,
  progressUnavailableCardNote,
  progressUnavailableTitle,
  retryLabel,
  startLessonLabel,
} from "../lib/copy";
import { type CourseStage, createCourseStage } from "../lib/course-stage";
import { catalogPath, MY_COURSES_PATH } from "../lib/routes";
import { COURSE_DIR, type DockerRun, resolveStackWebContainer } from "../lib/stack-web-container";
import { baseURL, DESTRUCTIVE_E2E, isSwitchOn, STACK_COMPOSE_PROJECT } from "../playwright.config";
import { countedLessonIds } from "./all-done-user";
import { ACTION_TIMEOUT_MS, runButton, statusLine } from "./check-run-page";
import { FIXTURE_COURSE_ROOT, fixtureCourse, repoCourse, repoCourses } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { sidebarLink } from "./frame";
import { createProgressFault, type ProgressFault } from "./progress-read-fault";
import { runningStatusPattern } from "./running-status";
import { expectNoHorizontalScrollEverywhere, SWEEP_TIMEOUT_MS } from "./scroll-sweep";
import { shootElementInThemes, shotsRoot } from "./shots";
import {
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentStatus,
  firstPracticeLesson,
  pathOf,
} from "./terminal-page";
import { setTheme } from "./theme";

// The frame pages in their error states on a running app (#543): dashboard AC11, my courses AC7 and catalog AC10
// (no horizontal scroll at every width, light and dark) in the course error and progress error states, the F6
// landings of F31 and F32 (design/flows/frame-and-steps.md) that only an error state or a staged course can produce,
// the dashboard's mentor remarks error (dashboard AC12, #741) and the practice step's check-state error (lesson AC113).
// The course tests stage their state inside the stack's web container with `docker exec -u 0` through
// lib/course-stage.ts; the progress tests rename lesson_progress and the remarks and check-state tests (#491)
// attempts in the DATABASE_URL database through progress-read-fault.ts; each test undoes its own change after. So the
// spec has the same gate as course-states.spec.ts: the switch, the destructive decision and E2E_COMPOSE_PROJECT. The
// tests run in file order with one worker.

test.skip(
  !isSwitchOn("E2E_COURSE_UNREADABLE"),
  "needs a disposable stack whose course root the spec may change: E2E_COURSE_UNREADABLE=1",
);
// Not serial: in serial mode a failure skips the remaining tests, and with them the other outcomes.
test.describe.configure({ mode: "default" });

class FrameStatesRefusedError extends Error {
  constructor(reason: string) {
    super(`the destructive e2e decision refused this stack: ${reason}`);
    this.name = "FrameStatesRefusedError";
  }
}

class NoCourseStageError extends Error {
  constructor() {
    super("no course stage was made for this test, so its course root cannot change");
    this.name = "NoCourseStageError";
  }
}

class TooFewRepoCoursesError extends Error {
  constructor(found: number) {
    super(`F6-M1 needs at least 2 courses in course/, found ${found}`);
    this.name = "TooFewRepoCoursesError";
  }
}

class NoProgressFaultError extends Error {
  constructor() {
    super("no progress fault was made for this test, so no progress table can be hidden");
    this.name = "NoProgressFaultError";
  }
}

class NoCountedLessonError extends Error {
  constructor(courseId: string) {
    super(`course ${courseId} counts no lesson, so its row shows no progress line`);
    this.name = "NoCountedLessonError";
  }
}

class StagedCourseIdTakenError extends Error {
  constructor(id: string) {
    super(`course/ holds a course with the staged id ${id}`);
    this.name = "StagedCourseIdTakenError";
  }
}

const execFileAsync = promisify(execFile);
const docker: DockerRun = async (args) => (await execFileAsync("docker", [...args])).stdout;

const courses = await repoCourses();
const course = await repoCourse();
const repoCourseFile = `${COURSE_DIR}/${course.id}/course.yaml`;

// The committed fixture course with one planned module: it passes the lesson schema beside the repo's courses and
// has no visible lesson, so with every repo course unreadable the dashboard shows its no-lessons form.
const STAGED_ID = "zzz-empty-course";
const STAGED = `${COURSE_DIR}/${STAGED_ID}`;
const STAGED_MODULE_DIR = "00-planned-module";
const STAGED_FILES = ["course.yaml", `${STAGED_MODULE_DIR}/module.yaml`];

// Practice and no quiz, so a failed check-state read shows the checks tab's error, not the quiz gate's step error.
const CHECKS_TAB_PATH = `${pathOf(await firstPracticeLesson())}?tab=checks`;
// One environment start, one action wait after each of the two retry presses, and the default 30 s for sign-up,
// hide, load, restore and hydration: 120 + 2 x 15 + 30 = 180 s.
const CHECK_STATE_ERROR_TIMEOUT_MS = ENVIRONMENT_START_TIMEOUT_MS + 2 * ACTION_TIMEOUT_MS + 30_000;

// The F6 tests need the sidebar between the header and main, which shows from 64rem.
const F6_VIEWPORT = { width: 1280, height: 800 };

let stage: CourseStage | undefined;
let progressFault: ProgressFault | undefined;
// Set by the beforeEach below before every test: the one address of the test's own rate-limit bucket, which a fresh
// user's sign-up and sign-in requests must carry too.
let address: string;

test.beforeEach(async () => {
  stage = undefined;
  progressFault = undefined;
  if (!DESTRUCTIVE_E2E.isAllowed) throw new FrameStatesRefusedError(DESTRUCTIVE_E2E.reason);
  const containerId = await resolveStackWebContainer(
    { hostPort: new URL(baseURL).port, expectedProject: STACK_COMPOSE_PROJECT },
    docker,
  );
  stage = createCourseStage(containerId, docker);
  progressFault = createProgressFault();
});

test.beforeEach(async ({ page }) => {
  address = await useOwnBucket(page);
  trackLoadFailures(page);
});

// Both undos run; a failure of either fails the test.
test.afterEach(async () => {
  try {
    await progressFault?.restoreIfHidden();
  } finally {
    await stage?.undo();
  }
});

function staged(): CourseStage {
  if (stage === undefined) throw new NoCourseStageError();
  return stage;
}

function faulted(): ProgressFault {
  if (progressFault === undefined) throw new NoProgressFaultError();
  return progressFault;
}

/** Makes course.yaml of every course of course/ unreadable, so no repo course reads. */
async function makeEveryRepoCourseUnreadable(): Promise<void> {
  for (const tree of courses) await staged().chmod(`${COURSE_DIR}/${tree.id}/course.yaml`, "a-r");
}

/**
 * Asserts that `target` has the focus. Only when it has not, attaches the outer HTML of the element focused at that
 * moment as `focused-element` and rethrows the assertion's error unchanged.
 */
async function expectFocused(
  page: Page,
  target: Locator,
  what: string,
  timeout?: number,
): Promise<void> {
  try {
    await expect(target, what).toBeFocused({ timeout });
  } catch (error: unknown) {
    const focused = await page.evaluate(
      () => document.activeElement?.outerHTML.slice(0, 200) ?? "no focused element",
    );
    await test.info().attach("focused-element", { body: focused, contentType: "text/plain" });
    throw error;
  }
}

/**
 * Called right after a load, while nothing has the focus: presses F6 three times and asserts each stop, the header's
 * brand link, the sidebar's home link, then `landing` in main.
 */
async function expectThirdF6LandsOn(page: Page, landing: Locator, what: string): Promise<void> {
  await page.keyboard.press("F6");
  await expectFocused(
    page,
    page.getByRole("banner").getByRole("link", { name: brandName, exact: true }),
    "the 1st F6 focuses the brand link",
  );
  await page.keyboard.press("F6");
  await expectFocused(
    page,
    sidebarLink(page, homeTitle),
    "the 2nd F6 focuses the sidebar's home link",
  );
  await page.keyboard.press("F6");
  await expectFocused(page, landing, `the 3rd F6 focuses ${what}`);
}

test("S-CE-D the dashboard course error scrolls sideways at no width in either theme (AC11)", async ({
  page,
}) => {
  test.setTimeout(SWEEP_TIMEOUT_MS);
  await makeEveryRepoCourseUnreadable();

  await page.goto("/");
  await expect(page.locator("#course-error-title")).toBeVisible();

  await expectNoHorizontalScrollEverywhere(page, "the dashboard course error");
});

// The rows sit in the Table's own overflow-x-auto container, which scrolls inside itself and never widens the page,
// so this sweep cannot see a row that overflows; it sees the page around the table.
test("S-CE-M my courses shows an error row per unreadable course and scrolls sideways at no width in either theme (AC7)", async ({
  page,
}) => {
  test.setTimeout(SWEEP_TIMEOUT_MS);
  await makeEveryRepoCourseUnreadable();

  await page.goto(MY_COURSES_PATH);
  const rows = page.locator("main tbody tr");
  await expect(rows).toHaveCount(courses.length);
  for (const index of courses.keys()) {
    await expect(rows.nth(index).locator("td").nth(1)).toHaveText(courseErrorTitle);
  }

  await expectNoHorizontalScrollEverywhere(page, "my courses with course errors");
});

test("S-CE-C the catalog course error scrolls sideways at no width in either theme (AC10)", async ({
  page,
}) => {
  test.setTimeout(SWEEP_TIMEOUT_MS);
  await staged().chmod(repoCourseFile, "a-r");

  await page.goto(catalogPath(course.id));
  await expect(page.locator("#course-error-title")).toBeVisible();

  await expectNoHorizontalScrollEverywhere(page, "the catalog course error");
});

test("F6-M1 on my courses with the first course unreadable the third F6 lands on the first readable course link (F31)", async ({
  page,
}) => {
  const [first, second] = courses;
  if (first === undefined || second === undefined) throw new TooFewRepoCoursesError(courses.length);
  await staged().chmod(`${COURSE_DIR}/${first.id}/course.yaml`, "a-r");
  await page.setViewportSize(F6_VIEWPORT);

  await page.goto(MY_COURSES_PATH);
  await waitForHydration(page.locator("#my-courses-title"), "my courses hydrated");

  const link = page.getByRole("main").getByRole("link", { name: second.title, exact: true });
  await expectThirdF6LandsOn(page, link, `the link of ${second.id}`);
});

test("F6-M2 on my courses with no row linked the third F6 lands on main (F31)", async ({
  page,
}) => {
  await makeEveryRepoCourseUnreadable();
  await page.setViewportSize(F6_VIEWPORT);

  await page.goto(MY_COURSES_PATH);
  await waitForHydration(page.locator("#my-courses-title"), "my courses hydrated");

  await expectThirdF6LandsOn(page, page.getByRole("main"), "main");
});

test("F6-M3 on the my courses root error the third F6 lands on the retry button (F31)", async ({
  page,
}) => {
  await staged().chmod(COURSE_DIR, "a-r");
  await page.setViewportSize(F6_VIEWPORT);

  await page.goto(MY_COURSES_PATH);
  await waitForHydration(page.locator("#root-error-title"), "root error hydrated");

  const retry = page.getByRole("main").getByRole("button", { name: retryLabel, exact: true });
  await expectThirdF6LandsOn(page, retry, "the retry button");
});

test("F6-D1 on a dashboard with no Card and no visible lesson the third F6 lands on the my courses link (F32)", async ({
  page,
}) => {
  if (courses.some((tree) => tree.id === STAGED_ID)) throw new StagedCourseIdTakenError(STAGED_ID);
  await staged().makeDir(STAGED);
  await staged().makeDir(`${STAGED}/${STAGED_MODULE_DIR}`);
  for (const file of STAGED_FILES) {
    const text = await readFile(path.join(FIXTURE_COURSE_ROOT, STAGED_ID, file), "utf8");
    await staged().writeFile(`${STAGED}/${file}`, text);
  }
  await makeEveryRepoCourseUnreadable();
  await page.setViewportSize(F6_VIEWPORT);

  await page.goto("/");
  const main = page.getByRole("main");
  const myCoursesLink = main.getByRole("link", { name: myCoursesTitle, exact: true });
  await waitForHydration(myCoursesLink, "dashboard hydrated");
  const stagedTitle = (await fixtureCourse(STAGED_ID)).title;
  await expect(main.getByText(stagedTitle, { exact: true })).toBeVisible();

  await expectThirdF6LandsOn(page, myCoursesLink, "the my courses link");
});

// The progress read fails for every page load (progress-read-fault.ts renames lesson_progress), so each test signs a
// fresh user up first, whose email proves that DATABASE_URL is this stack's database. The remarks-error and
// check-state describes follow, and check-state is last in the file, so a table left hidden can only reach the tests
// of these three describes, whose hide refuses it by name.
test.describe("progress error", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  /** Signs a fresh user up and in, then hides lesson_progress. */
  async function signInWithProgressFailing(page: Page): Promise<void> {
    const user = await createConfirmedUser(page, address);
    await faulted().hide("lesson_progress", user.email);
  }

  // The first course's row shows the progress-unavailable line only when it counts a lesson: a course with nothing
  // to count reads the same whether the progress read worked or not.
  function requireFirstCourseCounts(): void {
    if (countedLessonIds(course).length === 0) throw new NoCountedLessonError(course.id);
  }

  test("S-PE-D the dashboard progress error shows the Card note and scrolls sideways at no width in either theme (AC11)", async ({
    page,
  }) => {
    test.setTimeout(SWEEP_TIMEOUT_MS);
    await signInWithProgressFailing(page);

    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main.getByText(progressUnavailableCardNote, { exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: startLessonLabel, exact: true })).toBeVisible();

    await expectNoHorizontalScrollEverywhere(page, "the dashboard progress error");
  });

  // The rows sit in the Table's own overflow-x-auto container, which scrolls inside itself and never widens the
  // page, so this sweep cannot see a row that overflows; it sees the page around the table.
  test("S-PE-M my courses with the progress read failing shows progress unavailable and scrolls sideways at no width in either theme (AC7)", async ({
    page,
  }) => {
    test.setTimeout(SWEEP_TIMEOUT_MS);
    requireFirstCourseCounts();
    await signInWithProgressFailing(page);

    await page.goto(MY_COURSES_PATH);
    const firstLine = page.locator("main tbody tr").first().locator("td").nth(1);
    await expect(firstLine).toHaveText(progressUnavailableTitle);

    await expectNoHorizontalScrollEverywhere(page, "my courses with the progress error");
  });

  test("S-PE-C the catalog with the progress read failing shows progress unavailable and scrolls sideways at no width in either theme (AC10)", async ({
    page,
  }) => {
    test.setTimeout(SWEEP_TIMEOUT_MS);
    await signInWithProgressFailing(page);

    await page.goto(catalogPath(course.id));
    await expect(
      page.getByRole("main").getByText(progressUnavailableTitle, { exact: true }).first(),
    ).toBeVisible();

    await expectNoHorizontalScrollEverywhere(page, "the catalog progress error");
  });

  test("F6-M4 on my courses with the progress read failing the third F6 lands on the first course link (F31)", async ({
    page,
  }) => {
    requireFirstCourseCounts();
    await signInWithProgressFailing(page);
    await page.setViewportSize(F6_VIEWPORT);

    await page.goto(MY_COURSES_PATH);
    await waitForHydration(page.locator("#my-courses-title"), "my courses hydrated");
    const firstLine = page.locator("main tbody tr").first().locator("td").nth(1);
    await expect(firstLine).toHaveText(progressUnavailableTitle);

    const link = page.getByRole("main").getByRole("link", { name: course.title, exact: true });
    await expectThirdF6LandsOn(page, link, `the link of ${course.id}`);
  });
});

// The mentor remarks read fails (#741, dashboard AC12): progress-read-fault.ts renames attempts, which on the
// dashboard only the remarks read uses, so the Card and the program render as without the failure. Here and not in
// mentor-remarks.spec.ts, because that spec runs in the main suite, where a renamed table would break parallel specs.
test.describe("remarks error", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("MR-E the dashboard with the remarks read failing shows the section's error text beside the Card and the program, and scrolls sideways at no width in either theme (AC11, AC12)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(SWEEP_TIMEOUT_MS + 60_000);
    const user = await createConfirmedUser(page, address);
    await faulted().hide("attempts", user.email);

    await page.goto("/");
    const main = page.getByRole("main");
    const section = main.getByRole("region", { name: mentorRemarksHeading, exact: true });
    await expect(section.getByText(mentorRemarksErrorText, { exact: true })).toBeVisible();
    await expect(section.getByRole("list")).toHaveCount(0);
    await expect(main.locator('section[aria-labelledby="next-lesson-heading"]')).toBeVisible();
    await expect(main.getByRole("region", { name: programHeading, exact: true })).toBeVisible();
    await expect(main.getByRole("alert")).toHaveCount(0);

    await shootElementInThemes(page, section, shotsRoot(testInfo), "app-remarks-error");
    await expectNoHorizontalScrollEverywhere(page, "the dashboard with the remarks error");
  });
});

// The check-state read fails (#491, lesson AC113): progress-read-fault.ts renames attempts, so the checks tab of a
// practice step with no quiz shows its error Alert, where a quiz would make the gate show the step error instead.
// CSE-3 adds `attempt` (#662, attempt deep link row 6). Not covered here: that the deep link's focus move is not made
// again after a tab selection or a new view (checks-tab.test.tsx AD-3, AD-4), the retry guard while the panel is
// hidden (unit tests), the 401 clauses (#458), the Alert kept while a retry runs, the check bar's no-timer clause and
// the re-reads on visibility.
test.describe("check-state error", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  /** Signs a fresh user up and in, hides attempts, then opens the checks tab with `query` appended to its URL. */
  async function openChecksWithAttemptsHidden(page: Page, query = ""): Promise<void> {
    const user = await createConfirmedUser(page, address);
    await faulted().hide("attempts", user.email);
    await page.goto(`${CHECKS_TAB_PATH}${query}`);
  }

  test("CSE-1 the checks tab with the check-state read failing shows the error Alert, a failed retry focuses its h3 and a good one shows the rows and focuses the heading (AC113)", async ({
    page,
  }) => {
    test.setTimeout(CHECK_STATE_ERROR_TIMEOUT_MS);
    await openChecksWithAttemptsHidden(page);

    const panel = page.locator("#panel-checks");
    const alert = panel.locator("[data-check-state-error]");
    const title = page.locator("#check-state-error-title");
    const heading = page.locator("#checks-heading");
    const rows = panel.locator("[data-check-row]");
    const retry = alert.getByRole("button", { name: retryLabel, exact: true });
    // The history section is not built yet, so no selector of its own could fail; the heading list shows that no
    // section with a heading is there and that the h3 follows the h2.
    await expect(panel.getByRole("heading")).toHaveText([checksHeading, checkStateErrorTitle]);
    await expect(retry).toBeVisible();
    await expect(rows).toHaveCount(0);
    // Hidden while empty, so located by attribute. A snapshot before any press: a later announcement is not seen.
    await expect(page.locator('[data-notifications] > [role="alert"]')).toBeEmpty();
    await expect(page.locator('[data-notifications] > [role="status"]')).toBeEmpty();
    await expect(statusLine(page)).toBeEmpty();
    // On mount the page queues the environment peek, then the start, and a retry's server action queues behind
    // them; the status reads running while the terminal still connects, so each press below also gets
    // ACTION_TIMEOUT_MS.
    await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
      timeout: ENVIRONMENT_START_TIMEOUT_MS,
    });
    // The runChecksLabel button is enabled with the environment running: with no run, no check state and no expired
    // session, only the environment's state could disable it.
    await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true");
    await waitForHydration(retry, "the checks tab hydrated");

    await retry.click();
    await expectFocused(page, title, "a failed retry focuses the error h3", ACTION_TIMEOUT_MS);
    await expect(alert).toBeVisible();
    await expect(rows).toHaveCount(0);

    await faulted().restoreIfHidden();
    await retry.click();
    await expect(rows.first()).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
    await expect(alert).toHaveCount(0);
    await expectFocused(page, heading, "a good retry focuses the checks heading");
  });

  test("CSE-2 at 320 px the check-state error title wraps inside its Alert and nothing scrolls sideways (AC113)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 500 });
    await openChecksWithAttemptsHidden(page);

    // The one-pane layout shows the lesson pane, which holds the checks tab, by default.
    const title = page.locator("#check-state-error-title");
    await expect(page.locator("[data-check-state-error]")).toBeVisible();
    const layout = await title.evaluate((node) => {
      const titleBox = node.getBoundingClientRect();
      const alertBox = node.closest("[data-check-state-error]")?.getBoundingClientRect();
      return {
        lines: titleBox.height / Number.parseFloat(getComputedStyle(node).lineHeight),
        isClipped: node.scrollWidth > node.clientWidth,
        isInsideAlert:
          alertBox !== undefined &&
          titleBox.left >= alertBox.left &&
          titleBox.right <= alertBox.right,
      };
    });
    expect(layout.lines, "the title wraps onto more than one line").toBeGreaterThan(1.5);
    expect(layout.isClipped, "the title is not clipped").toBe(false);
    expect(layout.isInsideAlert, "the title lies within the Alert").toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      "scrollWidth at 320x500",
    ).toBe(320);
  });

  // Row 6 holds for any value of attempt: a uuid at 1280 px, a value that is no attempt id at 375 px (AC63: both widths).
  for (const { width, height, attempt } of [
    { width: 1280, height: 800, attempt: randomUUID() },
    { width: 375, height: 812, attempt: "not-an-attempt-id" },
  ]) {
    test(`CSE-3 at ${width} px an attempt deep link with the check-state read failing focuses the error h3 on load (AC63 row 6, AC113)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openChecksWithAttemptsHidden(page, `&attempt=${attempt}`);

      const title = page.locator("#check-state-error-title");
      await waitForHydration(title, "the checks tab hydrated");
      if (width === 375) {
        await expect(page.locator(".lesson-layout")).toHaveAttribute("data-active-pane", "lesson");
      }
      await expectFocused(page, title, "the deep link focuses the error h3");

      // The row 6 shots for the Design conformance section (ADR-0006 item 5), each taken with the h3 focused.
      await setTheme(page, "light");
      await page.screenshot({ path: test.info().outputPath(`app-row6-${width}-light.png`) });
      const lightBackground = await page
        .locator("body")
        .evaluate((node) => getComputedStyle(node).backgroundColor);
      // Buttons have no background transition under reduced motion (button.tsx motion-reduce:transition-none), and
      // the dark shot fast-forwards the other transitions (animations "disabled"), so it catches no colour on its way.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setTheme(page, "dark");
      // The body's background is bg-background (globals.css), so a changed colour shows the dark theme was applied.
      await expect(page.locator("body")).not.toHaveCSS("background-color", lightBackground);
      await expectFocused(page, title, "the h3 keeps focus through the theme switch");
      await page.screenshot({
        path: test.info().outputPath(`app-row6-${width}-dark.png`),
        animations: "disabled",
      });
    });
  }
});
