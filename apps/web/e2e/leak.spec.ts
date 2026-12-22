import { expect, type Page, type Response, type Route, test } from "@playwright/test";
import {
  breadcrumbLabel,
  checksTabLabel,
  moduleNavigationLabel,
  notFoundTitle,
  practiceGatedReason,
  quizClosedTitle,
  quizPassedTitle,
  quizQuestionHeading,
  stepLinkLabels,
  stepTitle,
  taskTabLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { hasStep, lessonSteps, type StepSet } from "../lib/lesson-steps/steps";
import { catalogPath, lessonPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  checkRowTitles,
  REPO_COURSE_ROOT,
  repoCatalog,
  repoCourse,
  repoDashboard,
  repoLessons,
} from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { FragmentScanner, forbiddenFragments, MIN_FRAGMENTS, sha256 } from "./leak-fragments";
import { passQuiz } from "./quiz-pass";

// The address of this test's own bucket, for the API requests of the tests that create a user.
let bucketAddress = "";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  bucketAddress = await useOwnBucket(page);
  trackLoadFailures(page);
});

// Layer 2 of the leak defence (design 7.2): every same-origin text body a signed-in learner receives on
// each page kind is scanned for grader fragments. Prefetch is never relied on: every lesson is visited.

const TEST_TIMEOUT_MS = 60_000;
const TEXT_TYPE = /text\/html|javascript|json|text\/plain|text\/x-component/;

type BodyRead = { isRead: true; text: string } | { isRead: false; reason: string };

interface PendingBody {
  url: string;
  isPrefetch: boolean;
  capturedAt: number;
  /** Never rejects: a read started at once and failing before the settle must not end the test early. */
  body: Promise<BodyRead>;
}

// Chromium keeps no body for a streamed fetch the page has consumed, so an RSC response (request header
// `rsc: 1`, a router navigation or prefetch) and a server action's response (header `next-action`, the
// lesson's environment actions since #32, posted to the page's own URL) are read through a route: fetched by
// the test, recorded, and fulfilled with the same response. Every other text response is read from the
// response event.
function isReadThroughRoute(headers: Record<string, string>): boolean {
  return headers.rsc === "1" || headers["next-action"] !== undefined;
}

class BodyCapture {
  readonly bodies = new Map<string, { url: string; body: string }>();
  /** RSC bodies read through the route, prefetches included. */
  rscResponses = 0;
  /** The pathname of every RSC body read through the route. */
  readonly rscPaths = new Set<string>();
  private pending: PendingBody[] = [];
  private idleAt = 0;

  private constructor(private readonly origin: string) {}

  static async start(page: Page, origin: string): Promise<BodyCapture> {
    const capture = new BodyCapture(origin);
    await page.route(
      (url) => url.origin === origin,
      (route) => capture.onRoute(route),
    );
    page.on("response", (response) => capture.onResponse(response));
    return capture;
  }

  private async onRoute(route: Route): Promise<void> {
    const request = route.request();
    if (!isReadThroughRoute(request.headers())) {
      await route.fallback();
      return;
    }
    let settle: (read: BodyRead) => void = () => undefined;
    this.pending.push({
      url: request.url(),
      isPrefetch: request.headers()["next-router-prefetch"] === "1",
      capturedAt: Date.now(),
      body: new Promise<BodyRead>((resolve) => {
        settle = resolve;
      }),
    });
    try {
      const response = await route.fetch();
      const text = await response.text();
      // Action responses are not counted: the navigation test's positive control is about RSC payloads.
      if (request.headers().rsc === "1") {
        this.rscResponses += 1;
        this.rscPaths.add(new URL(request.url()).pathname);
      }
      settle({ isRead: true, text });
      await route.fulfill({ response, body: text });
    } catch (error) {
      // The page went away mid-request (a late prefetch at the end of a test): reported by settle().
      settle({ isRead: false, reason: String(error) });
    }
  }

  private onResponse(response: Response): void {
    if (new URL(response.url()).origin !== this.origin) return;
    if (isReadThroughRoute(response.request().headers())) return;
    const status = response.status();
    if (status >= 300 && status < 400) return;
    const contentType = response.headers()["content-type"] ?? "";
    if (!TEXT_TYPE.test(contentType)) return;
    this.pending.push({
      url: response.url(),
      isPrefetch: response.request().headers()["next-router-prefetch"] === "1",
      capturedAt: Date.now(),
      body: response.text().then(
        (text): BodyRead => ({ isRead: true, text }),
        (error: unknown): BodyRead => ({ isRead: false, reason: String(error) }),
      ),
    });
  }

  /**
   * Waits for the network to go quiet, then reads every body captured since the last settle. A body that
   * cannot be read fails the test, except a prefetch fired after the previous settle and evicted by the
   * navigation that followed (design 7.2, O N2).
   */
  async settle(page: Page): Promise<void> {
    await page.waitForLoadState("networkidle");
    const previousIdleAt = this.idleAt;
    this.idleAt = Date.now();
    const batch = this.pending.splice(0);
    for (const entry of batch) {
      const read = await entry.body;
      if (read.isRead) {
        this.bodies.set(sha256(read.text), { url: entry.url, body: read.text });
      } else if (entry.isPrefetch && entry.capturedAt >= previousIdleAt) {
        console.log(`ignored late prefetch ${entry.url}`);
      } else {
        throw new Error(`could not read the body of ${entry.url}: ${read.reason.split("\n")[0]}`);
      }
    }
  }
}

let scanner: FragmentScanner;
let theoryFragments: Map<string, string[]>;
let taskFragments: Map<string, string[]>;

test.beforeAll(async () => {
  const forbidden = await forbiddenFragments();
  console.log(`forbidden fragments: ${forbidden.fragments.length}`);
  expect(forbidden.fragments.length, "forbidden fragments").toBeGreaterThanOrEqual(MIN_FRAGMENTS);
  scanner = new FragmentScanner(forbidden.fragments);
  theoryFragments = forbidden.theoryFragments;
  taskFragments = forbidden.taskFragments;
});

function expectNoLeak(capture: BodyCapture): void {
  const startedAt = Date.now();
  let bytes = 0;
  const leaks: string[] = [];
  for (const { url, body } of capture.bodies.values()) {
    bytes += body.length;
    for (const fragment of scanner.scan(body)) leaks.push(`${url}: ${fragment}`);
  }
  console.log(
    `scanned ${bytes} characters in ${capture.bodies.size} distinct bodies, ${Date.now() - startedAt} ms`,
  );
  expect(leaks, "grader fragments in served bodies").toEqual([]);
}

function startCapture(page: Page, baseURL: string | undefined): Promise<BodyCapture> {
  if (baseURL === undefined) throw new Error("baseURL is not configured in playwright.config.ts");
  return BodyCapture.start(page, new URL(baseURL).origin);
}

test("the catalog serves no grader fragment", async ({ page, baseURL }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const catalog = await repoCatalog();
  const capture = await startCapture(page, baseURL);

  await page.goto(catalogPath(catalog.id));
  await expect(page.getByRole("heading", { level: 1, name: catalog.title })).toBeVisible();
  await capture.settle(page);

  expectNoLeak(capture);
});

test("my courses serves no grader fragment", async ({ page, baseURL }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const catalog = await repoCatalog();
  const capture = await startCapture(page, baseURL);

  await page.goto(MY_COURSES_PATH);
  await expect(
    page.getByRole("main").getByRole("link", { name: catalog.title, exact: true }),
  ).toBeVisible();
  await capture.settle(page);

  expectNoLeak(capture);
});

const catalogForTests = await repoCatalog();
const courseForTests = await repoCourse();
const visibleLessons = catalogForTests.modules.flatMap((module) => module.lessons);

function stepsOf(lessonId: string): StepSet {
  const found = findLesson(courseForTests, lessonId);
  if (found === undefined) throw new Error(`lesson ${lessonId} is not visible`);
  return lessonSteps(found.node.lesson);
}

// Without it, an emptied SHIPPED_CHECK_KINDS would send every lesson below to its no-tab branch. Only lessons with
// practice and no quiz count: no quiz state closes their practice step, so their rows are scanned for the seeded user.
test("some visible lesson with an always open practice step has check rows to open", () => {
  const titles = visibleLessons
    .filter((lesson) => {
      const steps = stepsOf(lesson.id);
      return hasStep(steps, "practice") && !hasStep(steps, "quiz");
    })
    .flatMap((lesson) => checkRowTitles(courseForTests, lesson.id));
  expect(titles.length).toBeGreaterThan(0);
});

/** The question count of the lesson's quiz step, or null when the lesson has none. */
async function quizStepQuestionCount(lessonId: string): Promise<number | null> {
  const found = findLesson(courseForTests, lessonId);
  if (found === undefined || !hasStep(lessonSteps(found.node.lesson), "quiz")) return null;
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  return quiz.questions.length;
}

/**
 * On the open practice step: the task tab, selected on arrival, then the checks tab with every check row of the lesson,
 * each state settled into the capture.
 */
async function scanPracticeTabs(page: Page, capture: BodyCapture, lessonId: string): Promise<void> {
  const taskTab = page.getByRole("tab", { name: taskTabLabel });
  await expect(taskTab).toHaveAttribute("aria-selected", "true");
  await capture.settle(page);

  const checkTitles = checkRowTitles(courseForTests, lessonId);
  const checksTab = page.getByRole("tab", { name: checksTabLabel, exact: true });
  await expect(checksTab).toHaveCount(checkTitles.length === 0 ? 0 : 1);
  if (checkTitles.length === 0) return;
  // networkidle also passes when a chunk failed; the click needs the Radix trigger's handler.
  await waitForHydration(checksTab, "hydrated before the checks tab");
  await checksTab.click();
  const rows = page.locator("[data-check-row]");
  // toContainText with a list passes when there are more rows than texts.
  await expect(rows).toHaveCount(checkTitles.length);
  await expect(rows).toContainText(checkTitles);
  await expect(rows.first()).toBeVisible();
  await capture.settle(page);
}

for (const lesson of visibleLessons) {
  test(`lesson ${lesson.id} serves no grader fragment on any step`, async ({ page, baseURL }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    const steps = stepsOf(lesson.id);
    const capture = await startCapture(page, baseURL);

    await page.goto(lessonStepPath(catalogForTests.id, lesson.id, "theory"));
    await expect(page.getByRole("heading", { level: 1, name: lesson.title })).toBeVisible();
    await capture.settle(page);

    // The seeded user's quizzes stay unsent, so a lesson with a quiz shows the gate here; a lesson without one shows
    // its tabs, whatever runs other specs wrote. Each is scanned as it is shown.
    if (hasStep(steps, "practice")) {
      await page.goto(lessonStepPath(catalogForTests.id, lesson.id, "practice"));
      const gate = page.getByText(practiceGatedReason, { exact: true });
      const taskTab = page.getByRole("tab", { name: taskTabLabel });
      await expect(gate.or(taskTab)).toBeVisible();
      if (await gate.isVisible()) {
        await capture.settle(page);
      } else {
        await scanPracticeTabs(page, capture, lesson.id);
      }
    }

    // A sent quiz shows its explanations, which are grader fragments; the scan stays whole only
    // while every quiz of the seeded user is unsent, so the open question view is asserted first
    // and nothing is exempted.
    const questionCount = await quizStepQuestionCount(lesson.id);
    if (questionCount !== null) {
      await page.goto(lessonStepPath(catalogForTests.id, lesson.id, "quiz"));
      await expect(
        page.getByRole("heading", { level: 3, name: quizQuestionHeading(1, questionCount) }),
        "the quiz step shows question 1: the seeded user's quizzes must stay unsent",
      ).toBeVisible();
      for (const title of [quizPassedTitle, quizClosedTitle]) {
        await expect(
          page.getByRole("group", { name: title }),
          "no review on the quiz step: the seeded user's quizzes must stay unsent",
        ).toHaveCount(0);
      }
      await capture.settle(page);
    }

    const controls = theoryFragments.get(lesson.id) ?? [];
    const bodies = [...capture.bodies.values()].map((entry) => entry.body);
    expect(
      controls.some((fragment) => bodies.some((body) => body.includes(fragment))),
      "positive control: a fragment of theory.md is in a captured body",
    ).toBe(true);
    expectNoLeak(capture);
  });
}

// The seeded user's quiz lessons show only the gate on practice, so their task text and check rows are scanned here,
// as a fresh user whose quiz the server path passed (no exam UI is clicked). A fresh user per test keeps the tests
// order-free and safe to re-run. It writes users and quiz records and starts each lesson's workspace, which the idle
// stop and the disposable stack's cleanup remove, so only on a disposable stack.
const openPracticeLessons = (await repoLessons()).filter(
  (lesson) =>
    hasStep(lesson.steps, "quiz") &&
    hasStep(lesson.steps, "practice") &&
    checkRowTitles(courseForTests, lesson.view.id).length > 0,
);

test.describe("the open practice step of a quiz lesson", () => {
  test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
  test.use({ storageState: { cookies: [], origins: [] } });

  test("some visible lesson has a quiz, a practice step and check rows", () => {
    expect(openPracticeLessons.length).toBeGreaterThan(0);
  });

  for (const lesson of openPracticeLessons) {
    test(`lesson ${lesson.view.id} serves no grader fragment on its practice step after a quiz pass`, async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(TEST_TIMEOUT_MS);
      const user = await createConfirmedUser(page, bucketAddress);
      await passQuiz(user.email, lesson);
      const capture = await startCapture(page, baseURL);

      await page.goto(lessonStepPath(lesson.view.courseId, lesson.view.id, "practice"));
      await expect(page.getByRole("heading", { level: 1, name: lesson.view.title })).toBeVisible();
      await scanPracticeTabs(page, capture, lesson.view.id);

      const controls = taskFragments.get(lesson.view.id) ?? [];
      const bodies = [...capture.bodies.values()].map((entry) => entry.body);
      expect(
        controls.some((fragment) => bodies.some((body) => body.includes(fragment))),
        "positive control: task.md fragments reach the open practice step",
      ).toBe(true);
      expectNoLeak(capture);
    });
  }
});

/** Every fragment of the lesson's task.md found in a captured body, written `<url>: <fragment>`. */
function taskLeaks(capture: BodyCapture, fragments: string[]): string[] {
  const taskScanner = new FragmentScanner(fragments);
  const leaks: string[] = [];
  for (const { url, body } of capture.bodies.values()) {
    for (const fragment of taskScanner.scan(body)) leaks.push(`${url}: ${fragment}`);
  }
  return leaks;
}

// ADR-0015 item 3: while the quiz of a fresh user is unsent, its practice step serves no task text,
// neither in the RSC payload of a client navigation to it nor in the document of a full load. Both
// scans are soft, so one failing test reports both channels; the gate itself is asserted last, so
// removing the page's gate is red on the scan. A fresh user per test, so only on a disposable
// stack, as above.
test.describe("the locked practice step of a quiz lesson", () => {
  test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const lesson of openPracticeLessons) {
    test(`lesson ${lesson.view.id} serves no task text on its practice step while the quiz is unsent`, async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(TEST_TIMEOUT_MS);
      const fragments = taskFragments.get(lesson.view.id) ?? [];
      expect(fragments.length, `task.md fragments of lesson ${lesson.view.id}`).toBeGreaterThan(0);
      const practicePath = lessonStepPath(lesson.view.courseId, lesson.view.id, "practice");
      const practiceHeading = page.getByRole("heading", {
        level: 1,
        name: stepTitle("practice", lesson.view.title),
        exact: true,
      });
      await createConfirmedUser(page, bucketAddress);
      const capture = await startCapture(page, baseURL);

      await page.goto(lessonStepPath(lesson.view.courseId, lesson.view.id, "theory"));
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: stepTitle("theory", lesson.view.title),
          exact: true,
        }),
      ).toBeVisible();
      await capture.settle(page);
      const practiceLink = page
        .getByRole("navigation", { name: moduleNavigationLabel })
        .getByRole("link", { name: stepLinkLabels.practice, exact: true });
      await waitForHydration(practiceLink, "theory hydrated before the practice step link");
      await practiceLink.click();
      await expect(practiceHeading).toBeVisible();
      await capture.settle(page);

      expect(capture.rscPaths.has(practicePath), "an RSC body of the practice step was read").toBe(
        true,
      );
      expect
        .soft(
          taskLeaks(capture, fragments),
          "task.md fragments in served bodies while practice is locked",
        )
        .toEqual([]);

      await page.goto(practicePath);
      await expect(practiceHeading).toBeVisible();
      await capture.settle(page);
      expect
        .soft(
          taskLeaks(capture, fragments),
          "task.md fragments in served bodies while practice is locked",
        )
        .toEqual([]);

      await expect(page.getByText(practiceGatedReason, { exact: true })).toBeVisible();
      await expect(page.getByRole("tab", { name: taskTabLabel })).toHaveCount(0);
      expectNoLeak(capture);
    });
  }
});

test("a client navigation's RSC payloads serve no grader fragment", async ({ page, baseURL }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const [first] = visibleLessons;
  if (first === undefined) throw new Error("the course needs a visible lesson");
  const capture = await startCapture(page, baseURL);

  await page.goto(catalogPath(catalogForTests.id));
  await capture.settle(page);
  await page
    .locator(`main a[href="${lessonPath(catalogForTests.id, first.id)}"]`)
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: first.title })).toBeVisible();
  await capture.settle(page);
  await page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .getByRole("link", { name: catalogForTests.title, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: catalogForTests.title })).toBeVisible();
  await capture.settle(page);

  console.log(`RSC bodies read: ${capture.rscResponses}`);
  expect(capture.rscResponses, "RSC bodies read").toBeGreaterThan(0);
  expectNoLeak(capture);
});

test("the not-found page serves no grader fragment", async ({ page, baseURL }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const capture = await startCapture(page, baseURL);

  const response = await page.goto(`${lessonPath(catalogForTests.id, "no-such-lesson")}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: notFoundTitle })).toBeVisible();
  await capture.settle(page);

  expectNoLeak(capture);
});

test("the dashboard serves no grader fragment", async ({ page, baseURL }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const { next } = await repoDashboard();
  if (next === null) throw new Error("the course needs a visible lesson");
  const capture = await startCapture(page, baseURL);

  const response = await page.goto("/");
  const html = (await response?.text()) ?? "";
  await capture.settle(page);

  expect(html.includes(next.title), "positive control: the next lesson's title in the HTML").toBe(
    true,
  );
  expectNoLeak(capture);
});
