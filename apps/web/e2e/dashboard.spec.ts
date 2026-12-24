import { setTimeout as sleep } from "node:timers/promises";
import { users } from "@academy/db";
import {
  expect,
  type Locator,
  type Page,
  type Request,
  type Response,
  type Route,
  test,
} from "@playwright/test";
import { eq } from "drizzle-orm";
import {
  allCoursesLabel,
  brandName,
  courseProgressLabel,
  darkSchemeLabel,
  emailLabel,
  homeTitle,
  learningTitle,
  lessonNotStartedLabel,
  moduleNavigationLabel,
  moduleNotStartedMark,
  myCoursesTitle,
  nextLessonTitle,
  notificationsHeading,
  passwordLabel,
  programHeading,
  progressValueText,
  projectPrefix,
  projectProgressLabel,
  sessionExpiredMessage,
  signInAgainLabel,
  signInLabel,
  skipLinkLabel,
  stepNextLabel,
  stepTitle,
} from "../lib/copy";
import type { CourseTree, LessonNode, ModuleNode } from "../lib/course/read";
import {
  FIRST_RUN_PROGRESS,
  isLessonVisible,
  type ModuleView,
  NO_LESSON_STATUSES,
  projectModuleOf,
  toDashboardView,
  toModuleViews,
} from "../lib/course/view";
import { hasStep } from "../lib/lesson-steps/steps";
import { recordLessonStarted } from "../lib/progress/lesson-started";
import { countedCheckCount } from "../lib/progress/rules";
import { catalogPath, lessonPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { repoCourse, repoCourses, repoDashboard, repoLessons } from "./course";
import { cardLink, cardSection, dashboardModuleButton } from "./dashboard-page";
import {
  AFTER_CONTENT_MS,
  DOCUMENT_LOAD_KEY,
  DOCUMENT_LOAD_WINDOW_MS,
  type DocumentLoadRecord,
  DocumentLoadRecordSchema,
  documentLoadSummary,
  installDocumentLoadSampler,
  nv8Violations,
} from "./document-load-sampler";
import {
  createConfirmedUser,
  credentials,
  pressSkipLink,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";
import { coursesMenuButton, coursesMenuItem, menuButton, menuDialog, sidebarLink } from "./frame";
import { handoverViolations, swapSummary } from "./handover-checks";
import { HandoverRecordSchema, installHandoverSampler, SAMPLER_KEY } from "./handover-sampler";
import {
  failFullPrefetchAtNavigation,
  HANDOVER_READ_HOLD_MS,
  HELD_TEST_TIMEOUT_MS,
  HOLD_RELEASE_MARGIN_MS,
  holdDashboardRead,
  isNavigationRequest,
  LOADING_STATE_HOLD_MS,
} from "./held-navigation";
import { expectFocusKept, holdRefresh, STAY_WINDOW_MS } from "./held-refresh";
import { dialogLessonLink, openDialogFrom } from "./module-dialog";
import { DatabaseIsNotStackError } from "./progress-read-fault";
import { isRequestForPath, watchRequests } from "./request-watch";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

const PHONE_WIDTH = 375;

// The navigation RSC requests for / only, the request NV5 says a press must not send; prefetches are not counted.
function isHomeNavigation(request: Request): boolean {
  return isRequestForPath("/")(request) && isNavigationRequest(request);
}

// A sampler's record is absent until its first run, so the predicate accepts no record as not done yet.
async function readDoneRecord(page: Page, key: string, timeoutMs: number): Promise<unknown> {
  await page.waitForFunction(
    (recordKey) => {
      const record: unknown = Reflect.get(window, recordKey);
      return (
        typeof record === "object" && record !== null && Reflect.get(record, "isDone") === true
      );
    },
    key,
    { timeout: timeoutMs },
  );
  return page.evaluate((recordKey): unknown => Reflect.get(window, recordKey), key);
}

function isCountedVisible(module: ModuleNode, node: LessonNode): boolean {
  return isLessonVisible(module, node) && countedCheckCount(node.lesson) >= 1;
}

/** The course's modules as the dashboard shows them on a first run; marks change only the dialogs' dots. */
function firstRunModules(course: CourseTree): ModuleView[] {
  return toModuleViews(course, FIRST_RUN_PROGRESS, { kind: "failed" }, new Set());
}

/** The buttons' names on a first run; a module with no visible lesson has no button. */
function firstRunButtonNames(course: CourseTree): string[] {
  return firstRunModules(course)
    .filter((module) => module.lessons.length > 0)
    .map(
      ({ isProject, title, dot }) =>
        `${isProject ? projectPrefix : ""}${title}${dot === null ? "" : moduleNotStartedMark}`,
    );
}

/** The repo course's project module and its first counted lesson, which Card 2 opens on a first run. */
async function repoProject(): Promise<{ title: string; lessonId: string; total: number }> {
  const module = projectModuleOf(await repoCourse());
  const counted = module?.lessons.filter((node) => isCountedVisible(module, node)) ?? [];
  const [first] = counted;
  if (module === undefined || first === undefined) {
    throw new Error("the repo course needs a project module with a counted lesson for Card 2");
  }
  return { title: module.module.title, lessonId: first.lesson.id, total: counted.length };
}

test("D1 the dashboard shows both cards of a first run and every course's modules (AC1-AC5)", async ({
  page,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error("baseURL is not configured in playwright.config.ts");
  const dashboard = await repoDashboard();
  // The expected Card comes from the course tree, not from toDashboardView, so a wrong choice of the next
  // lesson in the dashboard view cannot also move the expectation (ADR-0007 rule 8 as amended by #101, D6: the first
  // visible lesson with a counted check).
  const course = await repoCourse();
  const firstModule = course.modules.find((module) =>
    module.lessons.some((node) => isCountedVisible(module, node)),
  );
  const next = firstModule?.lessons.find((node) => isCountedVisible(firstModule, node))?.lesson;
  if (firstModule === undefined || next === undefined) {
    throw new Error("the course needs a visible lesson with a counted check");
  }
  const project = await repoProject();
  const origin = new URL(baseURL).origin;
  const responses: Response[] = [];
  // Registered before goto, so the document and every asset it loads are seen.
  page.on("response", (response) => {
    if (new URL(response.url()).origin === origin) responses.push(response);
  });

  const documentResponse = await page.goto("/");
  await page.waitForLoadState("load");

  expect(documentResponse?.ok()).toBe(true);
  await expect(page.getByRole("heading", { level: 1, name: homeTitle })).toBeVisible();
  const card = cardSection(page);
  await expect(card.getByText(firstModule.module.title, { exact: true })).toBeVisible();
  await expect(card.getByText(next.outcomes[0] ?? "", { exact: true })).toBeVisible();
  await expect(cardLink(page)).toHaveText(nextLessonTitle(next.title));
  await expect(cardLink(page)).toHaveAttribute("href", lessonPath(course.id, next.id));
  const main = page.locator("main");
  await expect(main.getByRole("link", { name: project.title, exact: true })).toHaveAttribute(
    "href",
    lessonPath(course.id, project.lessonId),
  );
  await expect(main.getByText(lessonNotStartedLabel, { exact: true })).toBeVisible();
  await expect(
    main.getByRole("progressbar", { name: courseProgressLabel, exact: true }),
  ).toHaveAttribute("aria-valuetext", progressValueText(0, dashboard.totalLessons));
  await expect(
    main.getByRole("progressbar", { name: projectProgressLabel, exact: true }),
  ).toHaveAttribute("aria-valuetext", progressValueText(0, project.total));
  await expect(main.getByRole("link", { name: myCoursesTitle, exact: true })).toHaveCount(0);
  const courses = await repoCourses();
  const programRegion = page.getByRole("region", { name: programHeading, exact: true });
  await expect(programRegion.getByRole("heading", { level: 3 })).toHaveText(
    courses.map(({ title }) => title),
  );
  for (const listed of courses) {
    const buttons = programRegion
      .getByRole("list", { name: listed.title, exact: true })
      .getByRole("button");
    await expect(buttons).toHaveText(firstRunButtonNames(listed));
  }
  await expect(page.getByRole("button", { name: credentials().email, exact: true })).toBeVisible();
  const staticResponses = responses.filter((r) =>
    new URL(r.url()).pathname.startsWith("/_next/static/"),
  );
  expect(staticResponses.length, "responses from /_next/static/").toBeGreaterThan(0);
  const failed = responses.filter((r) => r.status() >= 400).map((r) => `${r.status()} ${r.url()}`);
  expect(failed, "same-origin responses with status >= 400").toEqual([]);
  await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(horizontalOverflow, "horizontal scroll at 375").toBeLessThanOrEqual(0);
});

// A fresh user, so the shared user's first run, which the other tests here expect, stays as it is. The row is written
// into the DATABASE_URL database, so only on a disposable stack.
test.describe("a learner who studied the second course last", () => {
  test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
  test.use({ storageState: { cookies: [], origins: [] } });

  test("sees the cards of the second course (#810)", async ({ page }) => {
    const [, second] = await repoCourses();
    if (second === undefined) throw new Error("course/ needs a second course");
    const { next } = toDashboardView(second, NO_LESSON_STATUSES);
    if (next === null) throw new Error(`${second.id} needs a visible lesson with a counted check`);
    const address = await useOwnBucket(page);
    const { email } = await createConfirmedUser(page, address);
    await withDatabase(async (db) => {
      const found = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      const [user] = found;
      if (found.length !== 1 || user === undefined) throw new DatabaseIsNotStackError(found.length);
      await recordLessonStarted(db, { userId: user.id, courseId: second.id, lessonId: next.id });
    });

    await page.goto("/");

    await expect(cardLink(page)).toHaveAttribute("href", lessonPath(second.id, next.id));
    await expect(
      page.locator("main").getByRole("progressbar", { name: projectProgressLabel, exact: true }),
    ).toHaveCount(projectModuleOf(second) === undefined ? 0 : 1);
  });
});

test("D2 Tab order runs through the top bar, the sidebar, the two cards, the collapse button and the module buttons", async ({
  page,
}) => {
  const { next } = await repoDashboard();
  if (next === null) throw new Error("the repo course needs a next lesson for the Card");
  const project = await repoProject();
  await page.goto("/");
  // Not the h1: it is in the page shell, so the loading state shows it too (#334).
  await expect(cardLink(page)).toBeVisible();
  const expected = [
    skipLinkLabel,
    brandName,
    learningTitle,
    allCoursesLabel,
    credentials().email,
    darkSchemeLabel,
    homeTitle,
    myCoursesTitle,
    nextLessonTitle(next.title),
    project.title,
    programHeading,
    ...(await repoCourses()).flatMap(firstRunButtonNames),
  ];

  const visited: string[] = [];
  for (const name of expected) {
    await page.keyboard.press("Tab");
    // The theme toggle has no text: its name is its aria-label.
    const label = await page.evaluate(
      () =>
        document.activeElement?.getAttribute("aria-label") ??
        document.activeElement?.textContent ??
        "",
    );
    visited.push(label.includes(name) ? name : label);
  }

  expect(visited).toEqual(expected);
});

test("DG1 a module of the second course opens its dialog with that course's lessons, and Escape returns to its button (AC6, AC7)", async ({
  page,
}) => {
  const [, second] = await repoCourses();
  if (second === undefined) throw new Error("course/ needs a second course");
  const module = firstRunModules(second).find(({ lessons }) => lessons.length > 0);
  if (module === undefined) throw new Error(`${second.id} needs a module with a visible lesson`);
  await page.goto("/");
  const button = dashboardModuleButton(page, second.title, module.title);

  const dialog = await openDialogFrom(page, button, `module ${module.id} of ${second.id}`);

  await expect(dialog).toHaveAccessibleName(module.title);
  for (const lesson of module.lessons) {
    await expect(dialogLessonLink(dialog, second.id, lesson.id)).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("a rejected session fills the existing alert container without moving focus (F2.1)", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/get-session", async (route: Route) => {
    await released;
    await route.fulfill({ status: 200, contentType: "application/json", body: "null" });
  });
  await page.goto("/");
  // Hidden while empty, so located by attribute (getByRole skips hidden elements), and inside the
  // notifications wrapper: Next's route announcer is another role="alert".
  const alertContainer = page.locator('[data-notifications] > [role="alert"]');
  await expect(alertContainer).toHaveCount(1);
  await expect(alertContainer).toBeEmpty();
  await expect(page.getByRole("region", { name: notificationsHeading })).toHaveCount(0);
  const focusedBefore = await page.evaluate(() => document.activeElement?.tagName);

  release();

  await expect(alertContainer).toContainText(sessionExpiredMessage);
  await expect(page.getByRole("region", { name: notificationsHeading })).toBeVisible();
  await expect(page.getByRole("link", { name: signInAgainLabel })).toHaveAttribute(
    "href",
    "/sign-in?next=%2F",
  );
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(focusedBefore);
});

test("skip link is the first stop and moves focus to main, which draws the inset ring", async ({
  page,
}) => {
  await page.goto("/");
  await expect(cardLink(page)).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: skipLinkLabel })).toBeFocused();
  await page.keyboard.press("Enter");

  const main = page.locator("main#main");
  await expect(main).toBeFocused();
  expect(
    await main.evaluate((element) => element.matches(":focus-visible")),
    "main matches :focus-visible",
  ).toBe(true);
  const outline = await main.evaluate((element) => {
    const style = getComputedStyle(element);
    return { offset: style.outlineOffset, style: style.outlineStyle };
  });
  expect(outline.offset, "outline-offset of main").toBe("-2px");
  expect(outline.style, "outline-style of main").toBe("solid");
});

test("main keeps focus when the dashboard replaces the loading fallback of a held navigation to / (#309)", async ({
  page,
}) => {
  test.setTimeout(HELD_TEST_TIMEOUT_MS);
  const course = await repoCourse();
  await page.goto(catalogPath(course.id));
  await waitForHydration(
    page.getByRole("link", { name: brandName }),
    "hydrated before the navigation",
  );

  await holdDashboardRead(page.context(), LOADING_STATE_HOLD_MS);
  const homeLink = sidebarLink(page, homeTitle);
  await homeLink.click();
  const skeletons = page.locator('[data-slot="skeleton"]');
  await expect(skeletons.first()).toBeVisible();
  await homeLink.focus();
  await page.keyboard.press("F6");
  const main = page.locator("main#main");
  await expect(main).toBeFocused();
  await expect(
    skeletons,
    "still the loading state after F6: is the stack started with compose.e2e-hold.yaml?",
  ).toHaveCount(7);

  await expect(cardSection(page)).toBeVisible({
    timeout: LOADING_STATE_HOLD_MS + HOLD_RELEASE_MARGIN_MS,
  });
  await expect(skeletons).toHaveCount(0);

  await expectFocusKept(main, STAY_WINDOW_MS);
});

// The fallback can be replaced before `goto` returns, so an init script records the Skeletons as they are added,
// and whether an aria-hidden ancestor covers each one when the observer sees it.
const SKELETON_RECORD = "__dashboardSkeletons";

test("the first load shows seven aria-hidden Skeletons after the h1 and the empty status container until the dashboard renders (#334 AC68, #334 AC73)", async ({
  page,
}) => {
  await page.addInitScript((key) => {
    const record: { added: number; exposed: number; isEmptyStatusAfterH1?: boolean } = {
      added: 0,
      exposed: 0,
    };
    Reflect.set(window, key, record);
    const seen = new Set<Element>();
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          const found = [
            ...(node.matches('[data-slot="skeleton"]') ? [node] : []),
            ...node.querySelectorAll('[data-slot="skeleton"]'),
          ];
          for (const skeleton of found) {
            if (seen.has(skeleton)) continue;
            if (seen.size === 0) {
              const status = document.querySelector("main h1 + #dashboard-status");
              record.isEmptyStatusAfterH1 = status !== null && status.textContent === "";
            }
            seen.add(skeleton);
            record.added += 1;
            if (skeleton.closest('[aria-hidden="true"]') === null) record.exposed += 1;
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  }, SKELETON_RECORD);

  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(cardSection(page)).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  const record: unknown = await page.evaluate((key) => Reflect.get(window, key), SKELETON_RECORD);
  expect(record).toEqual({ added: 7, exposed: 0, isEmptyStatusAfterH1: true });
});

// design/flows/ia.md NV8 on the three document loads of / it names, each with the read held so the loading state
// shows for the whole hold. The sampler runs from the document's first frame (an init script), so a frame the
// HTML stream paints before goto returns is in the record.
test.describe("NV8 a document load of /", () => {
  async function installSampler(page: Page): Promise<void> {
    await page.addInitScript(installDocumentLoadSampler, {
      key: DOCUMENT_LOAD_KEY,
      windowMs: DOCUMENT_LOAD_WINDOW_MS,
      afterContentMs: AFTER_CONTENT_MS,
    });
  }

  async function readDocumentLoadRecord(page: Page): Promise<DocumentLoadRecord> {
    return DocumentLoadRecordSchema.parse(
      await readDoneRecord(
        page,
        DOCUMENT_LOAD_KEY,
        DOCUMENT_LOAD_WINDOW_MS + HOLD_RELEASE_MARGIN_MS,
      ),
    );
  }

  // The navigation type pins which document was sampled: after a reload, the reloaded one.
  function expectNv8(record: DocumentLoadRecord, navigationType: string): void {
    expect(record.navigationType, "navigation type of the sampled document").toBe(navigationType);
    expect(nv8Violations(record), documentLoadSummary(record)).toEqual([]);
  }

  test("a document load of / by goto, read held, shows seven aria-hidden Skeletons, the same elements until the content and none after it (NV8)", async ({
    page,
  }) => {
    test.setTimeout(HELD_TEST_TIMEOUT_MS);
    await installSampler(page);

    await holdDashboardRead(page.context(), HANDOVER_READ_HOLD_MS);
    // "commit": with the stream held, when load fires depends on the hold; the record does not.
    await page.goto("/", { waitUntil: "commit" });

    expectNv8(await readDocumentLoadRecord(page), "navigate");
  });

  test("a reload of /, read held, shows seven aria-hidden Skeletons, the same elements until the content and none after it (NV8)", async ({
    page,
  }) => {
    test.setTimeout(HELD_TEST_TIMEOUT_MS);
    await installSampler(page);
    // The first load is not held: the cookie is set only for the reload it is meant for.
    await page.goto("/");
    await expect(cardSection(page)).toBeVisible();

    await holdDashboardRead(page.context(), HANDOVER_READ_HOLD_MS);
    await page.reload({ waitUntil: "commit" });

    expectNv8(await readDocumentLoadRecord(page), "reload");
  });

  test.describe("signed out", () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test("sign-in's return to /, read held, shows seven aria-hidden Skeletons, the same elements until the content and none after it (NV8)", async ({
      page,
    }) => {
      test.setTimeout(HELD_TEST_TIMEOUT_MS);
      const { email, password } = credentials();
      await installSampler(page);
      // No next: sign-in returns to /.
      await page.goto("/sign-in");
      const submit = page.getByRole("button", { name: signInLabel });
      await waitForHydration(submit, "sign-in form hydrated before input");
      await page.getByLabel(emailLabel, { exact: true }).fill(email);
      await page.getByLabel(passwordLabel, { exact: true }).fill(password);

      // Right before the submit, so the sign-in page's own load was not held.
      await holdDashboardRead(page.context(), HANDOVER_READ_HOLD_MS);
      await submit.click();
      await page.waitForURL((url) => url.pathname === "/", { waitUntil: "commit" });

      expectNv8(await readDocumentLoadRecord(page), "navigate");
    });
  });
});

// #337: Next's route announcer speaks document.title, or the first h1 when the title is empty,
// and both hold the page's title. The init script samples the announcer once per frame and
// appends each non-empty text unlike the last one appended, so a wrong text it samples before
// the last check passes still fails the walk.
const ANNOUNCEMENTS_KEY = "__routeAnnouncements";

// Runs in the page, so it uses nothing from this module's scope.
function recordAnnouncements(key: string): void {
  const shown: string[] = [];
  Reflect.set(window, key, shown);
  const sample = (): void => {
    const text = document
      .querySelector("next-route-announcer")
      ?.shadowRoot?.querySelector("#__next-route-announcer__")?.textContent;
    if (typeof text === "string" && text !== "" && text !== shown.at(-1)) shown.push(text);
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

test("the Card and top bar walk announces the lesson title, then the home title (#337)", async ({
  page,
}) => {
  const dashboard = await repoDashboard();
  const { next } = dashboard;
  if (next === null) throw new Error("the repo course needs a next lesson for the Card");
  await page.addInitScript(recordAnnouncements, ANNOUNCEMENTS_KEY);
  // One read of both, so a poll waits for the pair and a failure prints the pair.
  const heard = (): Promise<unknown> =>
    page.evaluate(
      (key): unknown => ({ announced: Reflect.get(window, key), title: document.title }),
      ANNOUNCEMENTS_KEY,
    );

  await page.goto("/");
  const start = cardLink(page);
  await waitForHydration(start, "the Card link hydrated before the click");
  await start.click();
  // The first-run Card links the bare lesson URL, which redirects a lesson not started to its theory step.
  await page.waitForURL(lessonStepPath(dashboard.courseId, next.id, "theory"));
  const theoryTitle = stepTitle("theory", next.title);

  // Polled: the announcer can speak frames after the commit (#400). The dashboard's own state
  // cannot pass: no announcement yet, and the home title. The redirect's interim commit has no
  // title and no h1, so it announces nothing the recorder keeps.
  await expect.poll(heard).toEqual({ announced: [theoryTitle], title: theoryTitle });

  // A lesson page has no sidebar: the brand link is its one link to / in view.
  await page.getByRole("banner").getByRole("link", { name: brandName, exact: true }).click();
  await page.waitForURL("/");

  await expect.poll(heard).toEqual({ announced: [theoryTitle, homeTitle], title: homeTitle });
});

interface Walk {
  from: string;
  path: string;
  link: Locator;
  title: string;
}

const FAILED_PREFETCH_WALKS: { name: string; walkOn(page: Page): Promise<Walk> }[] = [
  {
    // The Card links the bare URL, which is what it prefetches; the redirect then lands on the theory step.
    name: "from the dashboard to the next lesson",
    walkOn: async (page) => {
      const { courseId, next } = await repoDashboard();
      if (next === null) throw new Error("the repo course needs a next lesson for the Card");
      return {
        from: "/",
        path: lessonPath(courseId, next.id),
        link: cardLink(page),
        title: stepTitle("theory", next.title),
      };
    },
  },
  {
    // A step URL's own prefetch failing: the rail's Далее on the theory step of a lesson with a quiz.
    name: "from the theory step to the quiz step by Далее",
    walkOn: async (page) => {
      const { courseId, next } = await repoDashboard();
      if (next === null) throw new Error("the repo course needs a next lesson for the Card");
      const lesson = (await repoLessons()).find((candidate) => candidate.view.id === next.id);
      if (lesson === undefined || !hasStep(lesson.steps, "quiz")) {
        throw new Error(`the next lesson ${next.id} needs a quiz step for this walk`);
      }
      return {
        from: lessonStepPath(courseId, next.id, "theory"),
        path: lessonStepPath(courseId, next.id, "quiz"),
        link: page
          .getByRole("navigation", { name: moduleNavigationLabel })
          .getByRole("link", { name: stepNextLabel, exact: true }),
        title: stepTitle("quiz", next.title),
      };
    },
  },
];

for (const { name, walkOn } of FAILED_PREFETCH_WALKS) {
  test(`the page has its title when its prefetch fails during the navigation ${name} (#426)`, async ({
    page,
  }) => {
    const { from, path, link, title } = await walkOn(page);
    const prefetch = await failFullPrefetchAtNavigation(page, path);
    await page.goto(from);
    await expect
      .poll(() => prefetch.isHeld(), { message: `the full prefetch of ${path} is held` })
      .toBe(true);

    await link.click();

    await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page).toHaveTitle(title);
  });
}

// ia.md NV5 as it states it, not the AC107/AC108 text of 5f52c87, which names a top-bar home link that #525
// removed: a press of the brand link or the home link on / keeps the page, the tab's URL with its fragment, the
// history and the scroll position, and sends no navigation request; prefetches are not counted (C4). The same press
// checks also run on /courses and a catalog (a press of the shown page's own link) and, with the two click rows,
// during a held Back from / to a lesson (#657, #658 case A); another test presses the sidebar home link a second
// time inside a held handover to / and checks the handover record (#657). Two tests press the brand link on / with
// Ctrl/Cmd and with the middle button: each opens / in a new tab, and the dashboard keeps its tab URL and history
// length and sends no navigation request (#729).
test.describe("NV5 a press of a link to / while the dashboard is shown", () => {
  interface PressRow {
    what: string;
    // The test's moves before the press: the pressed link scrolled into view, so the press's own scroll into view
    // has nothing to do; focus for an Enter press; the viewport change and opening the Sheet. They run before the
    // record; after it the test only presses and waits, so a changed scroll position is the app's.
    prepare: (page: Page) => Promise<void>;
    press: (page: Page) => Promise<void>;
    focusAfter: Locator;
  }

  interface PageState {
    href: string;
    historyLength: number;
    scrollY: number;
  }

  function brandLink(page: Page): Locator {
    return page.getByRole("banner").getByRole("link", { name: brandName, exact: true });
  }

  function clickRow(what: string, link: Locator): PressRow {
    return {
      what,
      prepare: async () => {
        await link.scrollIntoViewIfNeeded();
      },
      press: async () => {
        await link.click();
      },
      focusAfter: link,
    };
  }

  function enterRow(what: string, link: Locator): PressRow {
    return {
      what,
      prepare: async () => {
        await link.scrollIntoViewIfNeeded();
        await link.focus();
      },
      press: async (page) => {
        await page.keyboard.press("Enter");
      },
      focusAfter: link,
    };
  }

  function sheetClickRow(page: Page, what: string, link: Locator): PressRow {
    return {
      what,
      prepare: async () => {
        await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
        await menuButton(page).scrollIntoViewIfNeeded();
        await menuButton(page).click();
        await expect(menuDialog(page)).toBeVisible();
        await link.scrollIntoViewIfNeeded();
      },
      press: async () => {
        await link.click();
      },
      focusAfter: menuButton(page),
    };
  }

  function menuItemRows(page: Page, courseTitle: string): PressRow[] {
    const trigger = coursesMenuButton(page);
    const item = coursesMenuItem(page, courseTitle);
    async function openMenu(): Promise<void> {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await expect(item).toBeVisible();
    }
    return [
      {
        what: "courses menu item click",
        prepare: openMenu,
        press: async () => {
          await item.click();
        },
        focusAfter: trigger,
      },
      {
        what: "courses menu item Enter",
        prepare: async () => {
          await openMenu();
          await item.focus();
        },
        press: async () => {
          await page.keyboard.press("Enter");
        },
        focusAfter: trigger,
      },
    ];
  }

  function pressRows(page: Page): PressRow[] {
    const brand = brandLink(page);
    const sidebarHome = sidebarLink(page, homeTitle);
    const sheetHome = menuDialog(page).getByRole("link", { name: homeTitle, exact: true });
    return [
      clickRow("brand link click", brand),
      enterRow("brand link Enter", brand),
      clickRow("sidebar home link click", sidebarHome),
      enterRow("sidebar home link Enter", sidebarHome),
      sheetClickRow(page, "menu Sheet home link click", sheetHome),
    ];
  }

  function readPageState(page: Page): Promise<PageState> {
    return page.evaluate(() => ({
      href: location.href,
      historyLength: history.length,
      scrollY: window.scrollY,
    }));
  }

  // `currentHref` is the sidebar place the page marks, null on a page that marks none. It is required: a default of
  // "/" would silently check the home link on another page.
  async function expectPressKeepsPage(
    page: Page,
    row: PressRow,
    suffix: string,
    currentHref: string | null,
  ): Promise<void> {
    const what = `${row.what}${suffix}`;
    await row.prepare(page);
    const before = await readPageState(page);
    const navigationRequests: string[] = [];
    const listener = (request: Request): void => {
      if (isNavigationRequest(request)) navigationRequests.push(request.url());
    };
    page.on("request", listener);

    await row.press(page);
    await sleep(STAY_WINDOW_MS);
    page.off("request", listener);

    const after = await readPageState(page);
    expect(after.href, `${what}: tab URL`).toBe(before.href);
    expect(after.historyLength, `${what}: history entries`).toBe(before.historyLength);
    expect(navigationRequests, `${what}: navigation requests`).toEqual([]);
    expect(after.scrollY, `${what}: scroll position`).toBe(before.scrollY);
    const currentPlace = page.locator("[data-frame] > nav [aria-current]");
    if (currentHref === null) {
      await expect(currentPlace, `${what}: current place`).toHaveCount(0);
    } else {
      await expect(currentPlace, `${what}: current place`).toHaveAttribute("href", currentHref);
    }
    await expect(row.focusAfter, `${what}: focus`).toBeFocused();
  }

  async function openDashboard(page: Page): Promise<void> {
    await page.goto("/");
    await expect(cardSection(page)).toBeVisible();
    await waitForHydration(brandLink(page), "brand link hydrated before the press");
    await waitForHydration(
      sidebarLink(page, homeTitle),
      "sidebar home link hydrated before the press",
    );
  }

  // playwright.config.ts sets no actionTimeout, so a wait for the new tab with no timeout of its own would end at the
  // 30 s test timeout with a generic message; 5 s is the expect default, the bound the other NV5 waits use.
  const NEW_TAB_TIMEOUT_MS = 5_000;

  // What this pins: Next 16.4.5 Link leaves a Ctrl/Cmd click to the browser, since linkClicked returns for a meta or
  // ctrl click (node_modules/next/dist/client/app-dir/link.js:56-59) before its preventDefault (:70) and onNavigate
  // (:71-79); a middle click fires auxclick, not click (research probe), and Link registers no auxclick handler. The
  // browser opens the tab and the dashboard stays as it was.
  // The tab has no opener, so the page's "popup" event does not fire for it: the context's "page" event is used
  // (probe3: openerIsPage false, popups 0). Requests are counted on this page, not the context, because the new tab's
  // own requests reach the context listener and not the page one (probe3: pageReqs [], ctxReqs with the tab's load).
  // The tab is closed right after its URL check: useOwnBucket routes /api/auth/ on the test's page, not its context
  // (fixtures.ts:39), so the tab's session read counts against the shared loopback bucket.
  async function expectNewTabKeepsPage(
    page: Page,
    what: string,
    press: (link: Locator) => Promise<void>,
  ): Promise<void> {
    const before = await readPageState(page);
    const navigationRequests: string[] = [];
    const listener = (request: Request): void => {
      if (isNavigationRequest(request)) navigationRequests.push(request.url());
    };
    page.on("request", listener);
    const newTabEvent = page.context().waitForEvent("page", { timeout: NEW_TAB_TIMEOUT_MS });

    await press(brandLink(page));
    const newTab = await newTabEvent;
    await expect(newTab, `${what}: new tab URL`).toHaveURL(new URL("/", before.href).href);
    await newTab.close();
    await sleep(STAY_WINDOW_MS);
    page.off("request", listener);

    const after = await readPageState(page);
    expect(after.href, `${what}: tab URL`).toBe(before.href);
    expect(after.historyLength, `${what}: history entries`).toBe(before.historyLength);
    expect(navigationRequests, `${what}: navigation requests`).toEqual([]);
  }

  test("keeps / as it is on a click or Enter on the brand link, the sidebar home link and the menu Sheet home link", async ({
    page,
  }) => {
    await openDashboard(page);

    for (const row of pressRows(page)) await expectPressKeepsPage(page, row, " on /", "/");
  });

  test("keeps /#main, its fragment and its history entry, after the skip link", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.getByRole("link", { name: skipLinkLabel }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/#main$/);

    for (const row of pressRows(page).slice(0, 4)) {
      await expectPressKeepsPage(page, row, " on /#main", "/");
    }
  });

  test("cancels nothing while a held link navigation to the catalog is pending, which then arrives", async ({
    page,
  }) => {
    const course = await repoCourse();
    const catalog = catalogPath(course.id);
    await openDashboard(page);
    let heldCount = 0;
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The catalog has no loading boundary (NV2), so its navigation cannot commit before this request answers, and
    // the dashboard stays the page shown while it is held. A predicate, as the held helpers use: a string pattern
    // is anchored and never matches the RSC request's ?_rsc= URL.
    await page.route(
      (url) => url.pathname === catalog,
      async (route) => {
        if (!isNavigationRequest(route.request())) {
          await route.fallback();
          return;
        }
        heldCount += 1;
        await released;
        await route.continue();
      },
    );
    await coursesMenuButton(page).click();
    await coursesMenuItem(page, course.title).click();
    await expect
      .poll(() => heldCount, { message: "the catalog navigation request is held" })
      .toBe(1);

    const clickRows = pressRows(page).filter(
      (row) => row.what === "brand link click" || row.what === "sidebar home link click",
    );
    expect(
      clickRows.map((row) => row.what),
      "T3 press rows",
    ).toEqual(["brand link click", "sidebar home link click"]);
    for (const row of clickRows) {
      await expectPressKeepsPage(page, row, " during the held catalog navigation", "/");
    }

    release();
    await page.waitForURL((url) => url.pathname === catalog);
    await expect(page.getByRole("heading", { level: 1, name: course.title })).toBeVisible();
  });

  test("a second press of the sidebar home link while a held handover from the catalog shows the loading state sends no request and keeps the same Skeletons (NV5, LD4)", async ({
    page,
  }) => {
    test.setTimeout(HELD_TEST_TIMEOUT_MS);
    // Samples until the content may come at the latest: the held read plus the release margin every held wait in
    // this suite allows. AC68's SAMPLER_WINDOW_MS leaves 2 s after the hold, which a loaded host overran (#744).
    const heldHandoverWindowMs = HANDOVER_READ_HOLD_MS + HOLD_RELEASE_MARGIN_MS;
    await page.addInitScript(installHandoverSampler, {
      key: SAMPLER_KEY,
      windowMs: heldHandoverWindowMs,
    });
    const card = cardSection(page);
    await page.goto(catalogPath((await repoCourse()).id));
    // Both presses go to this one link: LD5 records the activated element, and a press of another link would be a
    // focus move of the learner's, not NV5.
    const home = sidebarLink(page, homeTitle);
    await waitForHydration(home, "sidebar home link hydrated before the activation");
    const homeRequests = watchRequests(page, isHomeNavigation);
    const historyBefore = await page.evaluate(() => history.length);

    await holdDashboardRead(page.context(), HANDOVER_READ_HOLD_MS);
    await home.click();
    // Once a Skeleton shows, the router has committed / and the second press is a press of NV5; before it, the
    // catalog is still shown and the press would be a new link navigation.
    await expect(page.locator('[data-slot="skeleton"]').first()).toBeVisible();
    await home.click();
    await expect(card, "the second press landed before the content").toHaveCount(0);
    const record = HandoverRecordSchema.parse(
      await readDoneRecord(page, SAMPLER_KEY, heldHandoverWindowMs + HOLD_RELEASE_MARGIN_MS),
    );

    expect(homeRequests.lines(), "navigation requests for /").toHaveLength(1);
    expect(await page.evaluate(() => history.length), "history entries").toBe(historyBefore + 1);
    expect(handoverViolations(record), swapSummary(record)).toEqual([]);
    await expect(card).toBeVisible();
  });

  interface SamePage {
    path: string;
    /** The sidebar place the page marks, or null. */
    currentHref: string | null;
    /** What tells that the page's links have hydrated. */
    hydrated: Locator;
    rows: PressRow[];
  }

  const SAME_PAGE_CASES: { name: string; open(page: Page): Promise<SamePage> }[] = [
    {
      name: "/courses as it is on a click or Enter on its sidebar link",
      open: async (page) => {
        await page.goto(MY_COURSES_PATH);
        const link = sidebarLink(page, myCoursesTitle);
        const sheetLink = menuDialog(page).getByRole("link", { name: myCoursesTitle, exact: true });
        return {
          path: MY_COURSES_PATH,
          currentHref: MY_COURSES_PATH,
          hydrated: link,
          rows: [
            clickRow("sidebar link click", link),
            enterRow("sidebar link Enter", link),
            sheetClickRow(page, "menu Sheet link click", sheetLink),
          ],
        };
      },
    },
    {
      name: "a catalog as it is on a click or Enter on its courses menu item",
      open: async (page) => {
        const course = await repoCourse();
        const catalog = catalogPath(course.id);
        await page.goto(catalog);
        return {
          path: catalog,
          currentHref: null,
          hydrated: coursesMenuButton(page),
          rows: [
            ...menuItemRows(page, course.title),
            sheetClickRow(
              page,
              "menu Sheet link click",
              menuDialog(page).locator(`a[href="${catalog}"]`),
            ),
          ],
        };
      },
    },
  ];

  for (const { name, open } of SAME_PAGE_CASES) {
    test(`keeps ${name} and a click on its menu Sheet link`, async ({ page }) => {
      // Worst case of the bounded waits: hydration 6 s, three rows of a 1 s window plus three 5 s expects each (the
      // menu or the Sheet open, the current place, the focus): 6 + 3 x 16 = 54 s, over Playwright's 30 s default.
      test.setTimeout(HELD_TEST_TIMEOUT_MS);
      const { path, currentHref, hydrated, rows } = await open(page);
      // One hydration root: the menu button and the Sheet links hydrate with the header and the sidebar.
      await waitForHydration(hydrated, "hydrated before the press");

      for (const row of rows) await expectPressKeepsPage(page, row, ` on ${path}`, currentHref);
    });
  }

  test("cancels a press of a link to / while a held Back from / to a lesson still shows /, and the lesson then arrives (#658)", async ({
    page,
  }) => {
    test.setTimeout(HELD_TEST_TIMEOUT_MS);
    const { courseId, next } = await repoDashboard();
    if (next === null) throw new Error("the repo course needs a next lesson for the Card");
    const theory = lessonStepPath(courseId, next.id, "theory");
    const card = cardSection(page);
    const lessonHeading = page.getByRole("heading", { level: 1, name: next.title });
    await page.goto(theory);
    await waitForHydration(brandLink(page), "brand link hydrated before the skip link");
    // A Back to a null-state entry is the one Back Next answers with a request (NullStateTraversal's replace); a
    // Back to an entry with Next's state is read from its cache, and is held only after something cleared that
    // cache in the document: a router refresh (a quiz send, a check run's end, RetryButton) or a server action that
    // revalidates. This test makes none of them.
    await pressSkipLink(page);
    await brandLink(page).click();
    await expect(card).toBeVisible();
    await waitForHydration(
      sidebarLink(page, homeTitle),
      "sidebar home link hydrated before the Back",
    );

    const hold = await holdRefresh(page, theory);
    // A failure before the release would otherwise leave the held route pending at teardown.
    try {
      await page.goBack();
      await expect
        .poll(hold.heldCount, {
          message: "the null-state Back's replace request for the lesson is held",
        })
        .toBe(1);
      const during = new URL(page.url());
      expect(during.pathname + during.hash, "the tab's URL during the held Back").toBe(
        `${theory}#main`,
      );
      await expect(card).toBeVisible();
      await expect(lessonHeading).toHaveCount(0);

      const clickRows = pressRows(page).filter(
        (row) => row.what === "brand link click" || row.what === "sidebar home link click",
      );
      expect(
        clickRows.map((row) => row.what),
        "held Back press rows",
      ).toEqual(["brand link click", "sidebar home link click"]);
      for (const row of clickRows) {
        await expectPressKeepsPage(page, row, " during the held Back to the lesson", "/");
      }

      hold.release();
      await expect(lessonHeading).toBeVisible();
      expect(new URL(page.url()).pathname, "the tab's URL after the Back arrived").toBe(theory);
    } finally {
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });

  test("a Ctrl/Cmd click on the brand link opens / in a new tab and leaves the dashboard as it is", async ({
    page,
  }) => {
    await openDashboard(page);

    // "ControlOrMeta", not "Control": on the macOS host a Control click fired no click event and
    // opened no tab (probe2).
    await expectNewTabKeepsPage(page, "brand link Ctrl/Cmd click", (link) =>
      link.click({ modifiers: ["ControlOrMeta"] }),
    );
  });

  test("a middle click on the brand link opens / in a new tab and leaves the dashboard as it is", async ({
    page,
  }) => {
    await openDashboard(page);

    await expectNewTabKeepsPage(page, "brand link middle click", (link) =>
      link.click({ button: "middle" }),
    );
  });
});
