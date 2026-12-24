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
import { dialogLessonLink, openModuleDialog } from "./module-dialog";
import { passQuiz } from "./quiz-pass";
import { firstLineOf, RequestFailedError } from "./request-error";

// The address of this test's own bucket, for the API requests of the tests that create a user.
let bucketAddress = "";

// The URLs of the server action POSTs this test sent to a practice page. The practice page's actions, such as
// peek, start, openTerminal, restartEnvironment, readEnvironmentIdle, readLessonCheckState and readAgentKeyStatus,
// post to the page's own URL, so the terminal machine's peek on mount, which comes before any start or terminal
// socket, lands here (#205). Theory and quiz post their idle read to their own URLs, which are not counted.
let practiceActionPosts: string[] = [];

function isPracticePath(url: string): boolean {
  return new URL(url).pathname.endsWith("/practice");
}

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  bucketAddress = await useOwnBucket(page);
  trackLoadFailures(page);
  practiceActionPosts = [];
  page.on("request", (request) => {
    const isAction = request.method() === "POST" && request.headers()["next-action"] !== undefined;
    if (isAction && isPracticePath(request.url())) practiceActionPosts.push(request.url());
  });
});

// Logged before the assert so that the run log shows the count of every test, green or red.
test.afterEach(() => {
  console.log(`practice actions posted: ${practiceActionPosts.length}`);
  expect(practiceActionPosts, "a server action was posted to a practice page (#205)").toEqual([]);
});

// Layer 2 of the leak defence (design 7.2): the same-origin bodies a signed-in learner's pages receive whose
// content type matches TEXT_TYPE (HTML, JavaScript, JSON, plain text, RSC and server action bodies) and that pass
// the route below are scanned for grader fragments. Prefetch is not relied on: every lesson is visited. Since #205
// the open practice step (tabs shown) is visited without JavaScript, because its terminal machine peeks and starts a
// workspace on mount. The locked step (the ADR-0015 gate, no environment region) is also visited with JavaScript, by
// the locked describe, as it starts no workspace. On the open step its HTML, with the initial check state in the
// inline flight data, and the client chunks that HTML names are scanned; the bodies a JS-on learner receives there
// after load are not: server action answers such as the environment peek and start, terminal open, agent-key
// status, idle read and check-state reads. On any page this spec does not scan the check-run event
// stream, terminal socket frames or CSS (before #205 too).

const TEST_TIMEOUT_MS = 60_000;
const TEXT_TYPE = /text\/html|javascript|json|text\/plain|text\/x-component/;

type BodyRead =
  | { isRead: true; text: string }
  | {
      isRead: false;
      /**
       * Line 1 of the error only: the full text of a `route.fetch` error holds the call log with
       * the session cookie.
       */
      reason: string;
    };

interface PendingBody {
  url: string;
  isPrefetch: boolean;
  capturedAt: number;
  /** Never rejects: a read started at once and failing before the settle must not end the test early. */
  body: Promise<BodyRead>;
}

// Chromium keeps no body for a streamed fetch the page has consumed, so an RSC response (request header
// `rsc: 1`, a router navigation or prefetch) and a server action's response (header `next-action`, posted to
// the page's own URL, the theory and quiz steps' idle read (StepIdleWatch); practice posts none, as the open
// step is opened without JavaScript and the locked step renders no environment region) are read through a route:
// fetched by the test, recorded, and fulfilled with the same response. Every other text response is read from the
// response event.
function isReadThroughRoute(headers: Record<string, string>): boolean {
  return headers.rsc === "1" || headers["next-action"] !== undefined;
}

class ChunkFetchError extends Error {
  constructor(url: string, status: number) {
    super(`chunk ${url} named in the practice HTML answered ${status}`);
    this.name = "ChunkFetchError";
  }
}

function chunkPathname(chunkName: string): string {
  return `/_next/static/chunks/${chunkName}`;
}

async function fetchChunk(
  page: Page,
  url: string,
): Promise<{ isOk: boolean; status: number; text: string }> {
  try {
    // One retry for the same keep-alive reset as in onRoute; a chunk GET has no side effect.
    const response = await page.request.get(url, { maxRetries: 1 });
    const text = await response.text();
    return { isOk: response.ok(), status: response.status(), text };
  } catch (error: unknown) {
    throw new RequestFailedError(
      { method: "GET", url, failure: "threw (a chunk the practice HTML names)" },
      error,
    );
  }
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
    // A GET (RSC) is retried once on a connection reset, which Playwright detects by error code. The tester's trace
    // showed resets on keep-alive sockets the server had closed as idle (its responses carried
    // `keep-alive: timeout=5`). A second RSC GET has no side effect, while a server action may have run, so actions
    // are never retried.
    const isAction = request.headers()["next-action"] !== undefined;
    try {
      const response = await route.fetch({ maxRetries: isAction ? 0 : 1 });
      const text = await response.text();
      // Action responses are not counted: the navigation test's positive control is about RSC payloads.
      if (request.headers().rsc === "1") {
        this.rscResponses += 1;
        this.rscPaths.add(new URL(request.url()).pathname);
      }
      settle({ isRead: true, text });
      await route.fulfill({ response, body: text });
    } catch (error) {
      // Any throw of the fetch, the body read or the fulfill lands here, such as the page going away mid-request, a
      // server action that failed, or a GET whose retry failed too. settle() reports the unread body by its rules;
      // the abort ends the browser request, so that networkidle can come.
      settle({ isRead: false, reason: firstLineOf(error) });
      try {
        await route.abort();
      } catch (abortError: unknown) {
        // The page has gone, or fulfill handled the route before it threw: no browser request is left to end.
        const abortReason = abortError instanceof Error ? abortError.message : String(abortError);
        console.log(`could not abort ${request.url()}: ${abortReason.split("\n")[0]}`);
      }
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
        (error: unknown): BodyRead => ({ isRead: false, reason: firstLineOf(error) }),
      ),
    });
  }

  /**
   * Waits for the network to go quiet, then reads every body captured since the last settle. A body that
   * cannot be read fails the test, except a prefetch fired after the previous settle, whether the navigation that
   * followed evicted it or it failed on the network (design 7.2, O N2).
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
        throw new Error(`could not read the body of ${entry.url}: ${read.reason}`);
      }
    }
  }

  hasPathname(pathname: string): boolean {
    return [...this.bodies.values()].some((entry) => new URL(entry.url).pathname === pathname);
  }

  /**
   * Fetches each named chunk that no captured body has and records it, so that expectNoLeak scans every chunk the
   * practice HTML names, whether or not Chromium fetched it with JavaScript off. Returns the number fetched.
   */
  async fetchMissingChunks(page: Page, chunkNames: string[]): Promise<number> {
    let fetched = 0;
    for (const chunkName of chunkNames) {
      const pathname = chunkPathname(chunkName);
      if (this.hasPathname(pathname)) continue;
      const url = `${this.origin}${pathname}`;
      const { isOk, status, text } = await fetchChunk(page, url);
      if (!isOk) throw new ChunkFetchError(url, status);
      this.bodies.set(sha256(text), { url, body: text });
      fetched += 1;
    }
    return fetched;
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

// On an open practice step the terminal machine peeks the lesson's workspace on mount and starts it when it is not
// running (#205). The two practice describes that can show the tabs read this constant, so the red check flips one
// line. The locked describe keeps JavaScript on: its gate renders no environment region.
const IS_PRACTICE_JAVASCRIPT_ENABLED = false;

// Bounded by delimiters rather than by an allowlist of name characters, because the built chunk names carry `-`
// and `_`. In the JSON-escaped flight data the backslash before the closing quote ends the name.
const CHUNK_REFERENCE = /static\/chunks\/([^"'\\\s?#<>]+?\.js)/g;
const CSS_CHUNK_REFERENCE = /static\/chunks\/[^"'\\\s?#<>]+\.css/y;
const CHUNK_REFERENCE_PREFIX = "static/chunks/";
// Enough of a reference to name the chunk in a failure message.
const QUOTED_REFERENCE_LENGTH = 60;

function chunkNames(html: string): string[] {
  return [...html.matchAll(CHUNK_REFERENCE)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

/** The text at every `static/chunks/` occurrence that is neither a CHUNK_REFERENCE match nor a `.css` name. */
function unlistedChunkReferences(html: string): string[] {
  const matchStarts = new Set([...html.matchAll(CHUNK_REFERENCE)].map((match) => match.index));
  const unlisted: string[] = [];
  for (
    let at = html.indexOf(CHUNK_REFERENCE_PREFIX);
    at !== -1;
    at = html.indexOf(CHUNK_REFERENCE_PREFIX, at + 1)
  ) {
    if (matchStarts.has(at)) continue;
    CSS_CHUNK_REFERENCE.lastIndex = at;
    if (CSS_CHUNK_REFERENCE.test(html)) continue;
    unlisted.push(html.slice(at, at + QUOTED_REFERENCE_LENGTH));
  }
  return unlisted;
}

/**
 * The practice HTML is in the capture, and so is every .js chunk CHUNK_REFERENCE finds in it, fetched by the test
 * when Chromium did not load it. The unlisted-reference assert goes red when CHUNK_REFERENCE misses a name, which the
 * non-empty assert alone would let pass.
 */
async function capturePracticeChunks(page: Page, capture: BodyCapture): Promise<void> {
  const practiceHtml = [...capture.bodies.values()]
    .filter((entry) => isPracticePath(entry.url))
    .map((entry) => entry.body);
  expect(
    practiceHtml.length,
    "positive control: a captured body is a practice page",
  ).toBeGreaterThan(0);
  const names = [...new Set(practiceHtml.flatMap(chunkNames))];
  expect(names.length, "the practice HTML names some .js chunk").toBeGreaterThan(0);
  expect(
    practiceHtml.flatMap(unlistedChunkReferences),
    "a static/chunks/ reference in the practice HTML is neither a listed .js chunk nor .css",
  ).toEqual([]);

  const fetched = await capture.fetchMissingChunks(page, names);
  console.log(`practice chunks: ${names.length} listed, ${fetched} fetched by the test`);
  expect(
    names.filter((name) => !capture.hasPathname(chunkPathname(name))),
    "listed practice chunks missing from the capture",
  ).toEqual([]);
}

/**
 * On the open practice step: the task tab, selected on arrival, then the checks tab with every check row of the lesson,
 * each state settled into the capture. Without JavaScript the checks tab is a second visit of `?tab=checks`, which
 * selects it on the server, not a click.
 */
async function scanPracticeTabs(
  page: Page,
  capture: BodyCapture,
  practicePath: string,
  lessonId: string,
): Promise<void> {
  const taskTab = page.getByRole("tab", { name: taskTabLabel });
  await expect(taskTab).toHaveAttribute("aria-selected", "true");
  await capture.settle(page);

  const checkTitles = checkRowTitles(courseForTests, lessonId);
  const checksTab = page.getByRole("tab", { name: checksTabLabel, exact: true });
  await expect(checksTab).toHaveCount(checkTitles.length === 0 ? 0 : 1);
  if (checkTitles.length === 0) return;
  await page.goto(`${practicePath}?tab=checks`);
  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  const rows = page.locator("[data-check-row]");
  // toContainText with a list passes when there are more rows than texts.
  await expect(rows).toHaveCount(checkTitles.length);
  await expect(rows).toContainText(checkTitles);
  await expect(rows.first()).toBeVisible();
  await capture.settle(page);
}

for (const lesson of visibleLessons) {
  test(`lesson ${lesson.id} serves no grader fragment on the steps before practice`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    const capture = await startCapture(page, baseURL);

    await page.goto(lessonStepPath(catalogForTests.id, lesson.id, "theory"));
    await expect(page.getByRole("heading", { level: 1, name: lesson.title })).toBeVisible();
    await capture.settle(page);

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

test.describe("the practice step without javascript", () => {
  test.use({ javaScriptEnabled: IS_PRACTICE_JAVASCRIPT_ENABLED });

  for (const lesson of visibleLessons.filter((visible) =>
    hasStep(stepsOf(visible.id), "practice"),
  )) {
    test(`lesson ${lesson.id} serves no grader fragment on its practice step`, async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(TEST_TIMEOUT_MS);
      const capture = await startCapture(page, baseURL);
      const practicePath = lessonStepPath(catalogForTests.id, lesson.id, "practice");

      // The seeded user's quizzes stay unsent, so a lesson with a quiz shows the gate here; a lesson without one
      // shows its tabs, whatever runs other specs wrote. Each is scanned as it is shown.
      await page.goto(practicePath);
      const gate = page.getByText(practiceGatedReason, { exact: true });
      const taskTab = page.getByRole("tab", { name: taskTabLabel });
      await expect(gate.or(taskTab)).toBeVisible();
      if (await gate.isVisible()) {
        await capture.settle(page);
      } else {
        await scanPracticeTabs(page, capture, practicePath, lesson.id);
      }

      await capturePracticeChunks(page, capture);
      expectNoLeak(capture);
    });
  }
});

// The seeded user's quiz lessons show only the gate on practice, so their task text and check rows are scanned here,
// as a fresh user whose quiz the server path passed (no exam UI is clicked). A fresh user per test keeps the tests
// order-free and safe to re-run. It writes users and quiz records, so it runs only on a disposable stack. It opens
// practice without JavaScript, so it starts no workspace (#205).
const openPracticeLessons = (await repoLessons()).filter(
  (lesson) =>
    hasStep(lesson.steps, "quiz") &&
    hasStep(lesson.steps, "practice") &&
    checkRowTitles(courseForTests, lesson.view.id).length > 0,
);

test.describe("the open practice step of a quiz lesson", () => {
  test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
  test.use({
    storageState: { cookies: [], origins: [] },
    javaScriptEnabled: IS_PRACTICE_JAVASCRIPT_ENABLED,
  });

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

      const practicePath = lessonStepPath(lesson.view.courseId, lesson.view.id, "practice");
      await page.goto(practicePath);
      await expect(page.getByRole("heading", { level: 1, name: lesson.view.title })).toBeVisible();
      await scanPracticeTabs(page, capture, practicePath, lesson.view.id);

      const controls = taskFragments.get(lesson.view.id) ?? [];
      const bodies = [...capture.bodies.values()].map((entry) => entry.body);
      expect(
        controls.some((fragment) => bodies.some((body) => body.includes(fragment))),
        "positive control: task.md fragments reach the open practice step",
      ).toBe(true);
      await capturePracticeChunks(page, capture);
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
  const firstModule = catalogForTests.modules.find((module) => module.lessons.includes(first));
  if (firstModule === undefined) throw new Error(`lesson ${first.id} is in no module`);
  // The dialog exists only on a hydrated page, so its link is a client navigation and reads an RSC payload.
  const dialog = await openModuleDialog(page, firstModule.id);
  await dialogLessonLink(dialog, catalogForTests.id, first.id).click();
  await expect(page.getByRole("heading", { level: 1, name: first.title })).toBeVisible();
  await capture.settle(page);
  const catalogCrumb = page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .getByRole("link", { name: catalogForTests.title, exact: true });
  await waitForHydration(
    catalogCrumb,
    "the breadcrumb's catalog link is hydrated: an earlier click loads the catalog as a document and reads no RSC payload",
  );
  await catalogCrumb.click();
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
