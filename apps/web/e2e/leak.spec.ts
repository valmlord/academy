import { expect, type Page, type Response, type Route, test } from "@playwright/test";
import {
  breadcrumbLabel,
  checksTabLabel,
  notFoundTitle,
  quizClosedTitle,
  quizPassedTitle,
  quizQuestionHeading,
  taskTabLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { hasStep, lessonSteps } from "../lib/lesson-steps/steps";
import { catalogPath, lessonPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { checkRowTitles, REPO_COURSE_ROOT, repoCatalog, repoCourse, repoDashboard } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { FragmentScanner, forbiddenFragments, MIN_FRAGMENTS, sha256 } from "./leak-fragments";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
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
      if (request.headers().rsc === "1") this.rscResponses += 1;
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

test.beforeAll(async () => {
  const forbidden = await forbiddenFragments();
  console.log(`forbidden fragments: ${forbidden.fragments.length}`);
  expect(forbidden.fragments.length, "forbidden fragments").toBeGreaterThanOrEqual(MIN_FRAGMENTS);
  scanner = new FragmentScanner(forbidden.fragments);
  theoryFragments = forbidden.theoryFragments;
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

// Without it, an emptied SHIPPED_CHECK_KINDS would send every lesson below to its no-tab branch.
test("some visible lesson has check rows to open", () => {
  const titles = visibleLessons.flatMap((lesson) => checkRowTitles(courseForTests, lesson.id));
  expect(titles.length).toBeGreaterThan(0);
});

/** The question count of the lesson's quiz step, or null when the lesson has none. */
async function quizStepQuestionCount(lessonId: string): Promise<number | null> {
  const found = findLesson(courseForTests, lessonId);
  if (found === undefined || !hasStep(lessonSteps(found.node.lesson), "quiz")) return null;
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  return quiz.questions.length;
}

for (const lesson of visibleLessons) {
  test(`lesson ${lesson.id} serves no grader fragment on any tab`, async ({ page, baseURL }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    const capture = await startCapture(page, baseURL);

    await page.goto(`${lessonPath(catalogForTests.id, lesson.id)}?tab=theory`);
    await expect(page.getByRole("heading", { level: 1, name: lesson.title })).toBeVisible();
    await capture.settle(page);
    // networkidle also passes when a chunk failed; the click needs the Radix trigger's handler.
    await waitForHydration(
      page.getByRole("tab", { name: taskTabLabel }),
      "hydrated before the task tab",
    );
    await page.getByRole("tab", { name: taskTabLabel }).click();
    await expect(page.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await capture.settle(page);

    const checkTitles = checkRowTitles(courseForTests, lesson.id);
    const checksTab = page.getByRole("tab", { name: checksTabLabel, exact: true });
    await expect(checksTab).toHaveCount(checkTitles.length === 0 ? 0 : 1);
    if (checkTitles.length > 0) {
      await checksTab.click();
      const rows = page.locator("[data-check-row]");
      // toContainText with a list passes when there are more rows than texts.
      await expect(rows).toHaveCount(checkTitles.length);
      await expect(rows).toContainText(checkTitles);
      await expect(rows.first()).toBeVisible();
      await capture.settle(page);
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
    .getByRole("navigation", { name: breadcrumbLabel })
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
