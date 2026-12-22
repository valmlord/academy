import { expect, type Locator, type Page, type Response, type Route, test } from "@playwright/test";
import {
  brandName,
  durationLabel,
  homeTitle,
  lessonTypeLabels,
  modulePreparingLabel,
  moduleProgressLabel,
  nextLessonHeading,
  noPassedLessonsMessage,
  notificationsHeading,
  progressValueText,
  sessionExpiredMessage,
  signInAgainLabel,
  skipLinkLabel,
  startLessonLabel,
} from "../lib/copy";
import type { LessonNode, ModuleNode } from "../lib/course/read";
import { isLessonVisible } from "../lib/course/view";
import { countedCheckCount } from "../lib/progress/rules";
import { catalogPath, lessonPath } from "../lib/routes";
import { repoCourse, repoDashboard } from "./course";
import { credentials, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import {
  boundaryPrefetchOfRootEnded,
  failFullPrefetchAtNavigation,
  HELD_TEST_TIMEOUT_MS,
  HOLD_RELEASE_MARGIN_MS,
  holdDashboardRead,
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

test("the dashboard shows the first-run Card, course line and module rows (AC1, AC3, AC4)", async ({
  page,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error("baseURL is not configured in playwright.config.ts");
  const dashboard = await repoDashboard();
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
  await expect(card.getByText(firstModule.module.title, { exact: true })).toBeVisible();
  await expect(card.getByText(lessonTypeLabels[next.type], { exact: true })).toBeVisible();
  await expect(card.getByText(durationLabel(next.estimatedMinutes), { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: startLessonLabel })).toHaveAttribute(
    "href",
    lessonPath(dashboard.courseId, next.id),
  );
  const courseBlock = page.getByRole("region", { name: course.title, exact: true });
  await expect(courseBlock.getByText(noPassedLessonsMessage, { exact: true })).toBeVisible();
  await expect(
    courseBlock.getByRole("progressbar", { name: noPassedLessonsMessage }),
  ).toHaveAttribute("aria-valuetext", progressValueText(0, dashboard.totalLessons));
  const rows = courseBlock.locator("ul > li");
  await expect(rows).toHaveCount(dashboard.modules.length);
  for (const [index, module] of dashboard.modules.entries()) {
    const link = rows.nth(index).getByRole("link");
    await expect(link).toHaveAttribute("href", `${catalogPath(dashboard.courseId)}#${module.id}`);
    await expect(link).toContainText(module.title);
    await expect(link).toContainText(
      module.isAvailable ? moduleProgressLabel(0, module.lessonCount) : modulePreparingLabel,
    );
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

test("Tab order runs through the top bar, the start button, the course heading link and the module rows", async ({
  page,
}) => {
  const dashboard = await repoDashboard();
  const course = await repoCourse();
  await page.goto("/");
  // Not the h1: it is in the page shell, so the loading state shows it too (#334).
  await expect(page.getByRole("link", { name: startLessonLabel })).toBeVisible();
  const expected = [
    skipLinkLabel,
    brandName,
    homeTitle,
    credentials().email,
    startLessonLabel,
    course.title,
    ...dashboard.modules.map((module) => module.title),
  ];

  const visited: string[] = [];
  for (const name of expected) {
    await page.keyboard.press("Tab");
    const label = await page.evaluate(() => document.activeElement?.textContent ?? "");
    visited.push(label.includes(name) ? name : label);
  }

  expect(visited).toEqual(expected);
});

test("F6 cycles the top bar and the start button, Shift+F6 goes back (AC12)", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: homeTitle })).toBeVisible();
  await waitForHydration(page.getByRole("link", { name: startLessonLabel }), "hydrated before F6");

  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();
  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: startLessonLabel })).toBeFocused();
  await page.keyboard.press("Shift+F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();
});

test("a ready module row opens its catalog section with the heading focused (AC5)", async ({
  page,
}) => {
  const course = await repoCourse();
  const dashboard = await repoDashboard();
  const module = dashboard.modules.find((candidate) => candidate.isAvailable);
  if (module === undefined) throw new Error("the course needs an available module");

  await page.goto("/");
  await page
    .getByRole("region", { name: course.title, exact: true })
    .locator("ul > li")
    .filter({ hasText: module.title })
    .getByRole("link")
    .click();

  await expect(page.locator(`#${module.id}-heading`)).toBeFocused();
  expect(new URL(page.url()).hash).toBe(`#${module.id}`);
});

test("a rejected session fills the existing alert container without moving focus (AC10)", async ({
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

test.describe("dark system", () => {
  test.use({ colorScheme: "dark" });

  test("follows the system colour scheme", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");

    await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
  });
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
  const homeLink = page.getByRole("banner").getByRole("link", { name: homeTitle });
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

test("the first load shows seven aria-hidden Skeletons after the h1 and the empty status container until the dashboard renders (AC68, AC73)", async ({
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
  await page.waitForURL(lessonPath(dashboard.courseId, next.id));

  // Polled: the announcer can speak frames after the commit (#400). The dashboard's own state
  // cannot pass: no announcement yet, and the home title.
  await expect.poll(heard).toEqual({ announced: [next.title], title: next.title });

  await page.getByRole("banner").getByRole("link", { name: homeTitle, exact: true }).click();
  await page.waitForURL("/");

  await expect.poll(heard).toEqual({ announced: [next.title, homeTitle], title: homeTitle });
});

interface Walk {
  from: string;
  path: string;
  link: Locator;
  title: string;
}

const FAILED_PREFETCH_WALKS: { name: string; walkOn(page: Page): Promise<Walk> }[] = [
  {
    name: "from the dashboard to the next lesson",
    walkOn: async (page) => {
      const { courseId, next } = await repoDashboard();
      if (next === null) throw new Error("the repo course needs a next lesson for the Card");
      const card = page.getByRole("region", { name: nextLessonHeading });
      return {
        from: "/",
        path: lessonPath(courseId, next.id),
        link: card.getByRole("link", { name: startLessonLabel }),
        title: next.title,
      };
    },
  },
  {
    // From a document load of the catalog: a page reached from / sends no prefetch of / (#350).
    name: "from the catalog to the dashboard",
    walkOn: async (page) => ({
      from: catalogPath((await repoCourse()).id),
      path: "/",
      link: page.getByRole("banner").getByRole("link", { name: homeTitle, exact: true }),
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
