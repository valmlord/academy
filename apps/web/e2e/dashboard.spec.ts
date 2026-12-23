import { setTimeout as sleep } from "node:timers/promises";
import {
  expect,
  type Locator,
  type Page,
  type Request,
  type Response,
  type Route,
  test,
} from "@playwright/test";
import {
  brandName,
  darkSchemeLabel,
  durationLabel,
  homeTitle,
  moduleNavigationLabel,
  moduleProgressLabel,
  moduleUncountedLessonsNote,
  myCoursesTitle,
  nextLessonHeading,
  noModuleLessonsMessage,
  noPassedLessonsMessage,
  notificationsHeading,
  programHeading,
  progressValueText,
  sessionExpiredMessage,
  signInAgainLabel,
  skipLinkLabel,
  startLessonLabel,
  stepNextLabel,
  stepTitle,
} from "../lib/copy";
import { lessonLineTitle, moduleHeading } from "../lib/course/line-text";
import type { LessonNode, ModuleNode } from "../lib/course/read";
import { isLessonVisible } from "../lib/course/view";
import { hasStep } from "../lib/lesson-steps/steps";
import { countedCheckCount } from "../lib/progress/rules";
import { catalogPath, lessonPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { repoCatalog, repoCourse, repoCourses, repoDashboard, repoLessons } from "./course";
import { credentials, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { menuButton, menuDialog, sidebarLink } from "./frame";
import {
  boundaryPrefetchOfRootEnded,
  failFullPrefetchAtNavigation,
  HELD_TEST_TIMEOUT_MS,
  HOLD_RELEASE_MARGIN_MS,
  holdDashboardRead,
  isNavigationRequest,
  LOADING_STATE_HOLD_MS,
} from "./held-navigation";
import { expectFocusKept, STAY_WINDOW_MS } from "./held-refresh";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

const PHONE_WIDTH = 375;

function isCountedVisible(module: ModuleNode, node: LessonNode): boolean {
  return isLessonVisible(module, node) && countedCheckCount(node.lesson) >= 1;
}

test("D1 the dashboard shows the first-run Card, the course line, Мои курсы and the program (AC1-AC4)", async ({
  page,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error("baseURL is not configured in playwright.config.ts");
  const dashboard = await repoDashboard();
  const program = await repoCatalog();
  // The expected Card comes from the course tree, not from toDashboardView, so a wrong choice of the next
  // lesson in the dashboard view cannot also move the expectation (AC1 as amended by D6: the first visible
  // lesson with a counted check).
  const course = await repoCourse();
  const firstModule = course.modules.find((module) =>
    module.lessons.some((node) => isCountedVisible(module, node)),
  );
  const next = firstModule?.lessons.find((node) => isCountedVisible(firstModule, node))?.lesson;
  if (firstModule === undefined || next === undefined) {
    throw new Error("the course needs a visible lesson with a counted check");
  }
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
  const card = page.getByRole("region", { name: nextLessonHeading });
  await expect(card.getByText(course.title, { exact: true })).toBeVisible();
  await expect(card.getByText(next.title, { exact: true })).toBeVisible();
  await expect(card.getByText(next.outcomes[0] ?? "", { exact: true })).toBeVisible();
  await expect(card.getByText(durationLabel(next.estimatedMinutes), { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: startLessonLabel })).toHaveAttribute(
    "href",
    lessonPath(dashboard.courseId, next.id),
  );
  const main = page.locator("main");
  await expect(main.getByText(noPassedLessonsMessage, { exact: true })).toBeVisible();
  await expect(main.getByRole("progressbar", { name: noPassedLessonsMessage })).toHaveAttribute(
    "aria-valuetext",
    progressValueText(0, dashboard.totalLessons),
  );
  await expect(main.getByRole("link", { name: myCoursesTitle, exact: true })).toHaveAttribute(
    "href",
    MY_COURSES_PATH,
  );
  const programRegion = page.getByRole("region", { name: programHeading });
  await expect(programRegion.getByRole("heading", { level: 3 })).toHaveText(
    course.modules.map((module) =>
      moduleHeading({ number: module.number, title: module.module.title }),
    ),
  );
  for (const module of program.modules) {
    const section = programRegion.getByRole("region", { name: moduleHeading(module), exact: true });
    if (module.line === null) {
      await expect(section.getByText(noModuleLessonsMessage, { exact: true })).toBeVisible();
    } else {
      if (module.line.kind === "count") {
        await expect(
          section.getByText(moduleProgressLabel(0, module.line.total), { exact: true }),
        ).toBeVisible();
      }
      if (module.line.uncounted >= 1) {
        await expect(
          section.getByText(moduleUncountedLessonsNote(module.line.uncounted), { exact: true }),
        ).toBeVisible();
      } else {
        await expect(section.locator("p")).toHaveCount(module.line.kind === "count" ? 1 : 0);
      }
    }
    for (const lesson of module.lessons) {
      await expect(
        section.getByRole("link").filter({ hasText: lessonLineTitle(lesson) }),
      ).toHaveAttribute("href", lessonPath(program.id, lesson.id));
    }
  }
  const marker = programRegion.getByText(nextLessonHeading, { exact: true });
  await expect(marker).toHaveCount(1);
  // `has` is queried inside each link, so the marker locator is page-relative there, not programRegion-relative.
  await expect(
    programRegion
      .getByRole("link")
      .filter({ has: page.getByText(nextLessonHeading, { exact: true }) }),
  ).toHaveAttribute("href", lessonPath(dashboard.courseId, next.id));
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

test("D2 Tab order runs through the top bar, the sidebar, the start button, Мои курсы and the lesson lines", async ({
  page,
}) => {
  const program = await repoCatalog();
  const courses = await repoCourses();
  await page.goto("/");
  // Not the h1: it is in the page shell, so the loading state shows it too (#334).
  await expect(page.getByRole("link", { name: startLessonLabel })).toBeVisible();
  const expected = [
    skipLinkLabel,
    brandName,
    darkSchemeLabel,
    credentials().email,
    homeTitle,
    myCoursesTitle,
    ...courses.map((listed) => listed.title),
    startLessonLabel,
    myCoursesTitle,
    ...program.modules.flatMap((module) => module.lessons.map(lessonLineTitle)),
  ];

  const visited: string[] = [];
  for (const name of expected) {
    await page.keyboard.press("Tab");
    const label = await page.evaluate(() => document.activeElement?.textContent ?? "");
    visited.push(label.includes(name) ? name : label);
  }

  expect(visited).toEqual(expected);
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
  await expect(page.getByRole("link", { name: startLessonLabel })).toBeVisible();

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
  const prefetchEnded = boundaryPrefetchOfRootEnded(page);
  await page.goto(catalogPath(course.id));
  await waitForHydration(
    page.getByRole("link", { name: brandName }),
    "hydrated before the navigation",
  );
  await prefetchEnded;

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

  await expect(page.getByRole("region", { name: nextLessonHeading })).toBeVisible({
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
  await expect(page.getByRole("region", { name: nextLessonHeading })).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  const record: unknown = await page.evaluate((key) => Reflect.get(window, key), SKELETON_RECORD);
  expect(record).toEqual({ added: 7, exposed: 0, isEmptyStatusAfterH1: true });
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
  const card = page.getByRole("region", { name: nextLessonHeading });
  const start = card.getByRole("link", { name: startLessonLabel });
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
      const card = page.getByRole("region", { name: nextLessonHeading });
      return {
        from: "/",
        path: lessonPath(courseId, next.id),
        link: card.getByRole("link", { name: startLessonLabel }),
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
  {
    // From a document load of the catalog: a page reached from / sends no prefetch of / (#350).
    name: "from the catalog to the dashboard",
    walkOn: async (page) => ({
      from: catalogPath((await repoCourse()).id),
      path: "/",
      link: sidebarLink(page, homeTitle),
      title: homeTitle,
    }),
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
// history and the scroll position, and sends no navigation request; prefetches are not counted (C4).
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

  function pressRows(page: Page): PressRow[] {
    const brand = brandLink(page);
    const sidebarHome = sidebarLink(page, homeTitle);
    const sheetHome = menuDialog(page).getByRole("link", { name: homeTitle, exact: true });
    return [
      clickRow("brand link click", brand),
      enterRow("brand link Enter", brand),
      clickRow("sidebar home link click", sidebarHome),
      enterRow("sidebar home link Enter", sidebarHome),
      {
        what: "menu Sheet home link click",
        prepare: async () => {
          await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
          await menuButton(page).scrollIntoViewIfNeeded();
          await menuButton(page).click();
          await expect(menuDialog(page)).toBeVisible();
          await sheetHome.scrollIntoViewIfNeeded();
        },
        press: async () => {
          await sheetHome.click();
        },
        focusAfter: menuButton(page),
      },
    ];
  }

  function readPageState(page: Page): Promise<PageState> {
    return page.evaluate(() => ({
      href: location.href,
      historyLength: history.length,
      scrollY: window.scrollY,
    }));
  }

  async function expectPressKeepsPage(page: Page, row: PressRow, suffix: string): Promise<void> {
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
    await expect(
      page.locator('[data-frame] > nav a[href="/"]'),
      `${what}: home link aria-current`,
    ).toHaveAttribute("aria-current", "page");
    await expect(row.focusAfter, `${what}: focus`).toBeFocused();
  }

  async function openDashboard(page: Page): Promise<void> {
    await page.goto("/");
    await expect(page.getByRole("region", { name: nextLessonHeading })).toBeVisible();
    await waitForHydration(brandLink(page), "brand link hydrated before the press");
    await waitForHydration(
      sidebarLink(page, homeTitle),
      "sidebar home link hydrated before the press",
    );
  }

  test("keeps / as it is on a click or Enter on the brand link, the sidebar home link and the menu Sheet home link", async ({
    page,
  }) => {
    await openDashboard(page);

    for (const row of pressRows(page)) await expectPressKeepsPage(page, row, " on /");
  });

  test("keeps /#main, its fragment and its history entry, after the skip link", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.getByRole("link", { name: skipLinkLabel }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/#main$/);

    for (const row of pressRows(page).slice(0, 4)) {
      await expectPressKeepsPage(page, row, " on /#main");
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
    const catalogLink = page.locator(`[data-frame] > nav a[href="${catalog}"]`);
    await catalogLink.click();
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
      await expectPressKeepsPage(page, row, " during the held catalog navigation");
    }

    release();
    await page.waitForURL((url) => url.pathname === catalog);
    await expect(catalogLink).toHaveAttribute("aria-current", "page");
  });
});
