import { expect, type Locator, type Page, test, type ViewportSize } from "@playwright/test";
import { splitRange } from "../components/lesson/split";
import { sectionsOf } from "../components/markdown/headings";
import {
  actionsMenuLabel,
  brandName,
  breadcrumbLabel,
  cancelLabel,
  checkRegionHeading,
  checksHeading,
  checksTabLabel,
  codeBlockLabel,
  copyDeniedLabel,
  copyLabel,
  environmentPaneTabLabel,
  environmentRegionHeading,
  environmentTabsLabel,
  idleWarningMessage,
  lessonPaneTabLabel,
  lessonRegionHeading,
  lessonTabsLabel,
  moduleNavigationLabel,
  nextLessonHeading,
  prerequisiteNotePrefix,
  resetDialogTitle,
  resetWorkspaceLabel,
  runChecksLabel,
  sessionExpiredMessage,
  signInAgainLabel,
  splitHandleLabel,
  splitHandleTooltip,
  startLessonLabel,
  stepNextLabel,
  stepTitle,
  tableOfContentsHeading,
  taskTabLabel,
  terminalTabLabel,
} from "../lib/copy";
import { IDLE_WARNING_EVENT } from "../lib/environment/idle";
import { hasStep } from "../lib/lesson-steps/steps";
import { catalogPath, lessonStepPath } from "../lib/routes";
import { SESSION_EXPIRED_EVENT } from "../lib/terminal/state";
import { AC13_SIZES, expectRunButtonHit, expectRunButtonInView, switchTab } from "./check-run-page";
import { type RepoLesson, repoCatalog, repoDashboard, repoLessons } from "./course";
import { installDialogClickGuard, readDialogClickGuard } from "./dialog-click-guard";
import {
  credentials,
  pressSkipLink,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";
import {
  ENVIRONMENT_START_TIMEOUT_MS,
  firstPracticeLesson,
  isAlwaysOpenPractice,
  pathOf as practicePath,
} from "./terminal-page";
import { setTheme } from "./theme";

// Every page load reads /api/auth/get-session; with its own rate-limit bucket per test the suite never
// exhausts the shared loopback bucket that the request-fixture specs use (Better Auth limiter, always on).
test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});

const lessons = await repoLessons();

function lessonWith(predicate: (lesson: RepoLesson) => boolean, what: string): RepoLesson {
  const lesson = lessons.find(predicate);
  if (lesson === undefined) throw new Error(`the course needs a visible lesson ${what}`);
  return lesson;
}

// The theory tests open the first lesson's theory step. The environment and tab tests need a practice step the seeded
// user's unsent quizzes do not close (ADR-0015), so they open a lesson with practice and no quiz.
const firstLesson = lessonWith(() => true, "at all");
const practiceLesson = await firstPracticeLesson();
const lessonWithCode = lessonWith((lesson) => lesson.theory.includes("```"), "with a code block");
const lessonWithPrerequisite = lessonWith(
  (lesson) => lesson.view.prerequisites.length > 0,
  "with a prerequisite",
);
// The quiz step follows theory and starts no environment for the shared seeded user.
const lessonWithQuiz = lessonWith((lesson) => hasStep(lesson.steps, "quiz"), "with a quiz");

function theoryPath(lesson: RepoLesson): string {
  return lessonStepPath(lesson.view.courseId, lesson.view.id, "theory");
}

/** The selected tab of the lesson's own tab list (the environment region has a tab list too). */
function selectedTab(page: Page): Promise<string | null> {
  return page
    .getByRole("tablist", { name: lessonTabsLabel })
    .getByRole("tab", { selected: true })
    .textContent();
}

/** `next` of the sign-in-again link, decoded. */
async function signInAgainNext(page: Page): Promise<string | null> {
  const href = await page.getByRole("link", { name: signInAgainLabel }).getAttribute("href");
  return href === null ? null : new URL(href, "http://x").searchParams.get("next");
}

test("open a module, open a lesson, see the theory (issue I3, AC6)", async ({ page }) => {
  const catalog = await repoCatalog();
  const module = catalog.modules.find((candidate) => candidate.id === firstLesson.view.module.id);
  const row = module?.lessons.find((candidate) => candidate.id === firstLesson.view.id);
  if (module === undefined || row === undefined)
    throw new Error("the first lesson is not in the catalog");
  const [firstSection] = sectionsOf(firstLesson.theory);
  if (firstSection === undefined) throw new Error("the first lesson's theory needs a ## section");

  await page.goto(`${catalogPath(catalog.id)}#${module.id}`);
  await expect(page.locator(`#${module.id}-heading`)).toBeFocused();
  await page
    .getByRole("region", { name: `${module.number}. ${module.title}`, exact: true })
    .getByRole("listitem")
    .filter({ hasText: `${row.number}. ${row.title}` })
    .getByRole("link")
    .first()
    .click();

  // The lesson line links the bare URL; a lesson the seeded user has not started redirects to its theory step.
  await page.waitForURL(theoryPath(firstLesson));
  await expect(page.getByRole("heading", { level: 1, name: firstLesson.view.title })).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("heading", { level: 2, name: firstSection.text }),
  ).toBeVisible();
});

test("?tab= picks the practice tab, a selection rewrites it without a history entry (AC4, AC17)", async ({
  page,
}) => {
  const path = practicePath(practiceLesson);
  const checksTab = page.getByRole("tab", { name: checksTabLabel, exact: true });

  await page.goto(`${path}?tab=task`);
  expect(await selectedTab(page)).toBe(taskTabLabel);
  await page.goto(`${path}?tab=checks`);
  expect(await selectedTab(page), "?tab=checks").toBe(checksTabLabel);
  await page.goto(`${path}?tab=x`);
  expect(await selectedTab(page), "?tab=x").toBe(taskTabLabel);
  const lengthBefore = await page.evaluate(() => window.history.length);
  await waitForHydration(checksTab, "hydrated before the checks tab click");
  await checksTab.click();

  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).search).toBe("?tab=checks");
  expect(await page.evaluate(() => window.history.length), "history length").toBe(lengthBefore);
  await page.reload();
  expect(await selectedTab(page)).toBe(checksTabLabel);
});

test("E-checks-tab: ?tab=checks opens the checks tab and a reload keeps it (AC4, AC17)", async ({
  page,
}) => {
  const path = practicePath(practiceLesson);
  const lessonTabs = page.getByRole("tablist", { name: lessonTabsLabel });
  const checksTab = lessonTabs.getByRole("tab", { name: checksTabLabel, exact: true });
  const taskTab = lessonTabs.getByRole("tab", { name: taskTabLabel, exact: true });

  await page.goto(`${path}?tab=checks`);
  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  await expect(
    page
      .getByRole("region", { name: lessonRegionHeading })
      .getByRole("tabpanel")
      .getByRole("heading", { level: 2, name: checksHeading, exact: true }),
  ).toBeVisible();
  await waitForHydration(taskTab, "hydrated before the task tab click");
  await taskTab.click();
  await expect(taskTab).toHaveAttribute("aria-selected", "true");
  const lengthBefore = await page.evaluate(() => window.history.length);

  await checksTab.click();

  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).search).toBe("?tab=checks");
  expect(await page.evaluate(() => window.history.length), "history length").toBe(lengthBefore);
  await page.reload();
  expect(await selectedTab(page)).toBe(checksTabLabel);
});

test("the sign-in-again link follows a tab selected while it is shown (AC17)", async ({ page }) => {
  const path = practicePath(practiceLesson);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "null" }),
  );

  await page.goto(path);
  await expect(page.getByRole("link", { name: signInAgainLabel })).toBeVisible();
  expect(await signInAgainNext(page)).toBe(path);
  // The task tab is selected on arrival, so the checks tab is the first selection that changes it.
  await page.getByRole("tab", { name: checksTabLabel, exact: true }).click();

  await expect
    .poll(() => signInAgainNext(page), { message: "next after selecting the checks tab" })
    .toBe(`${path}?tab=checks`);
  await page.getByRole("tab", { name: taskTabLabel }).click();

  await expect
    .poll(() => signInAgainNext(page), { message: "next after selecting the task tab" })
    .toBe(`${path}?tab=task`);
});

const RELOAD_MARKER = "__nv3Marker";

/** Sets a window property that a document load would drop, so a check after Back can tell a reload. */
async function setReloadMarker(page: Page): Promise<void> {
  await page.evaluate((key) => Reflect.set(window, key, true), RELOAD_MARKER);
}

function hasReloadMarker(page: Page): Promise<boolean> {
  return page.evaluate((key) => Reflect.get(window, key) === true, RELOAD_MARKER);
}

test("E-nv3-dashboard: Back to the skip link's entry on / shows the dashboard by a client navigation (NV3, NV4)", async ({
  page,
}) => {
  const { next } = await repoDashboard();
  if (next === null) throw new Error("the repo course needs a next lesson for the Card");
  const card = page.getByRole("region", { name: nextLessonHeading });
  const start = card.getByRole("link", { name: startLessonLabel });
  const lessonHeading = page.getByRole("heading", { level: 1, name: next.title });

  await page.goto("/");
  await waitForHydration(start, "the Card link hydrated before the skip link");
  await pressSkipLink(page);
  await start.click();
  await expect(lessonHeading).toBeVisible();
  await setReloadMarker(page);

  await page.goBack();

  await expect(card).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname + url.hash).toBe("/#main");
  await expect(lessonHeading).toBeHidden();
  expect(await hasReloadMarker(page), "the document was not reloaded").toBe(true);
  await afterRendering(page);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test("E-nv3-catalog: Back to the skip link's entry on a catalog shows the catalog by a client navigation (NV3)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const module = catalog.modules.find((candidate) => candidate.id === firstLesson.view.module.id);
  const row = module?.lessons.find((candidate) => candidate.id === firstLesson.view.id);
  if (module === undefined || row === undefined)
    throw new Error("the first lesson is not in the catalog");
  const rowLink = page
    .getByRole("region", { name: `${module.number}. ${module.title}`, exact: true })
    .getByRole("listitem")
    .filter({ hasText: `${row.number}. ${row.title}` })
    .getByRole("link")
    .first();
  const catalogHeading = page.getByRole("heading", { level: 1, name: catalog.title });
  const lessonHeading = page.getByRole("heading", { level: 1, name: firstLesson.view.title });

  await page.goto(catalogPath(catalog.id));
  await waitForHydration(rowLink, "the lesson row hydrated before the skip link");
  await pressSkipLink(page);
  await rowLink.click();
  await expect(lessonHeading).toBeVisible();
  await setReloadMarker(page);

  await page.goBack();

  await expect(catalogHeading).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname).toBe(catalogPath(catalog.id));
  expect(url.hash).toBe("#main");
  await expect(lessonHeading).toBeHidden();
  expect(await hasReloadMarker(page), "the document was not reloaded").toBe(true);
  await afterRendering(page);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test("E-nv3-tab: Back to a practice step after a tab selection shows the tab its URL names (NV3, defect iii)", async ({
  page,
}) => {
  const catalog = await repoCatalog();
  const checksTab = page
    .getByRole("tablist", { name: lessonTabsLabel })
    .getByRole("tab", { name: checksTabLabel, exact: true });
  const courseCrumb = page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .locator(`a[href="${catalogPath(practiceLesson.view.courseId)}"]`);

  await page.goto(practicePath(practiceLesson));
  await waitForHydration(checksTab, "hydrated before the checks tab click");
  await checksTab.click();
  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).search).toBe("?tab=checks");
  await courseCrumb.click();
  await expect(page.getByRole("heading", { level: 1, name: catalog.title })).toBeVisible();
  await setReloadMarker(page);

  await page.goBack();

  await expect.poll(() => new URL(page.url()).search).toBe("?tab=checks");
  await expect
    .poll(() => selectedTab(page), { message: "the tab shown after Back" })
    .toBe(checksTabLabel);
  expect(await hasReloadMarker(page), "the document was not reloaded").toBe(true);
});

test("E-nv6-skip-back: Back from a step to the skip link's entry of the step before shows it with no h1 focus (NV3, NV6)", async ({
  page,
}) => {
  const { title } = lessonWithQuiz.view;
  const theory = theoryPath(lessonWithQuiz);
  const next = page
    .getByRole("navigation", { name: moduleNavigationLabel })
    .getByRole("link", { name: stepNextLabel, exact: true });
  const theoryHeading = page.getByRole("heading", {
    level: 1,
    name: stepTitle("theory", title),
    exact: true,
  });
  const quizHeading = page.getByRole("heading", {
    level: 1,
    name: stepTitle("quiz", title),
    exact: true,
  });

  await page.goto(theory);
  await waitForHydration(next, "the rail's next link hydrated before the skip link");
  await pressSkipLink(page);
  await next.click();
  // The step change moves focus to the h1 in this walk, so the check after Back can fail.
  await expect(quizHeading).toBeFocused();
  await setReloadMarker(page);

  await page.goBack();

  await expect(theoryHeading).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname + url.hash).toBe(`${theory}#main`);
  // A reload would also leave the focus on the body, so the marker tells it from a client navigation.
  expect(await hasReloadMarker(page), "the document was not reloaded").toBe(true);
  await afterRendering(page);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
    "focus after Back",
  ).toBe(true);
});

const HREF_AFTER_POPSTATE = "__nv5HrefAfterPopstate";

/** Records path, query and fragment in the frame after the next popstate (NV5: "by the frame after popstate"). */
async function recordHrefAfterPopstate(page: Page): Promise<void> {
  await page.evaluate((key) => {
    Reflect.deleteProperty(window, key);
    // Capture on window runs before the app's own popstate listeners, so the frame it asks for is the first one
    // after their synchronous work.
    window.addEventListener(
      "popstate",
      () =>
        requestAnimationFrame(() =>
          Reflect.set(window, key, location.pathname + location.search + location.hash),
        ),
      { once: true, capture: true },
    );
  }, HREF_AFTER_POPSTATE);
}

function hrefAfterPopstate(page: Page): Promise<unknown> {
  return page.evaluate((key) => Reflect.get(window, key) ?? null, HREF_AFTER_POPSTATE);
}

function hrefOf(page: Page): Promise<string> {
  return page.evaluate(() => location.pathname + location.search + location.hash);
}

function entryStatus(page: Page): Promise<{ href: string; isCommitted: boolean }> {
  return page.evaluate(() => {
    const state: unknown = window.history.state;
    return {
      href: location.pathname + location.search + location.hash,
      isCommitted:
        typeof state === "object" && state !== null && "__NA" in state && state.__NA === true,
    };
  });
}

test("E-nv5-tab: Back and Forward within a practice step keep the tab shown and write it onto the entry (NV5, AC107)", async ({
  page,
}) => {
  const path = practicePath(practiceLesson);
  const lessonTabs = page.getByRole("tablist", { name: lessonTabsLabel });
  const checksTab = lessonTabs.getByRole("tab", { name: checksTabLabel, exact: true });
  const taskTab = lessonTabs.getByRole("tab", { name: taskTabLabel, exact: true });

  await page.goto(`${path}?tab=task`);
  await waitForHydration(checksTab, "hydrated before the skip link");
  await pressSkipLink(page);
  await checksTab.click();
  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  expect(await hrefOf(page)).toBe(`${path}?tab=checks#main`);
  const lengthBefore = await page.evaluate(() => window.history.length);
  await setReloadMarker(page);
  // Next marks an entry (`__NA`) only in the router's commit after the tab write, and its popstate handler reloads
  // the document on a return to an entry whose state is neither null nor marked. A Back before that commit hits
  // this product defect, which this test does not cover (#766).
  await expect
    .poll(() => entryStatus(page), { message: "the router's commit on the skip link's entry" })
    .toEqual({ href: `${path}?tab=checks#main`, isCommitted: true });
  await recordHrefAfterPopstate(page);

  await page.goBack();

  await expect
    .poll(() => hrefAfterPopstate(page), { message: "the URL in the frame after popstate" })
    .toBe(`${path}?tab=checks`);
  expect(await selectedTab(page), "the tab shown after Back").toBe(checksTabLabel);
  await expect(checksTab).toBeFocused();
  expect(await page.evaluate(() => window.history.length), "history length").toBe(lengthBefore);
  expect(await hasReloadMarker(page), "the document was not reloaded").toBe(true);
  await afterRendering(page);
  expect(await hrefOf(page), "the URL after the router's commit").toBe(`${path}?tab=checks`);

  await taskTab.click();
  await expect(taskTab).toHaveAttribute("aria-selected", "true");
  expect(await hrefOf(page)).toBe(`${path}?tab=task`);
  await recordHrefAfterPopstate(page);

  await page.goForward();

  await expect
    .poll(() => hrefAfterPopstate(page), {
      message: "the URL in the frame after popstate, Forward (null also after a reload)",
    })
    .toBe(`${path}?tab=task#main`);
  const tabAfterForward = await selectedTab(page);
  await afterRendering(page);
  const hrefAfterForward = await hrefOf(page);
  expect(await hasReloadMarker(page), "the document was not reloaded, Forward").toBe(true);
  expect(tabAfterForward, "the tab shown after Forward").toBe(taskTabLabel);
  expect(hrefAfterForward, "the URL after the router's commit, Forward").toBe(
    `${path}?tab=task#main`,
  );
});

// The theory step draws its table of contents twice (components/lesson/toc.tsx): from 80rem as a list named
// tableOfContentsHeading inside the rail's nav, below it as a nav of its own at the top of the text, `xl:hidden`.
// Each width reads the copy it shows, so both links are clicked.
const TOC_CASES: { width: number; tableOfContents: (page: Page) => Locator }[] = [
  {
    width: 1280,
    tableOfContents: (page) =>
      page
        .getByRole("navigation", { name: moduleNavigationLabel })
        .getByRole("list", { name: tableOfContentsHeading }),
  },
  {
    width: 1024,
    tableOfContents: (page) => page.getByRole("navigation", { name: tableOfContentsHeading }),
  },
];

for (const { width, tableOfContents } of TOC_CASES) {
  test(`the table of contents and the copy button keep the theory URL at ${width} (AC18)`, async ({
    page,
  }) => {
    const path = theoryPath(lessonWithCode);
    const [firstSection] = sectionsOf(lessonWithCode.theory);
    if (firstSection === undefined) throw new Error("the lesson's theory needs a ## section");

    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    const tocLink = tableOfContents(page).getByRole("link", {
      name: firstSection.text,
      exact: true,
    });
    await waitForHydration(tocLink, "hydrated before the TOC click");
    await tocLink.click();

    await expect(page.locator(`#${firstSection.id}`)).toBeFocused();
    expect(
      new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash,
    ).toBe(path);
    await page.getByRole("button", { name: copyLabel }).first().click();
    expect(
      new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash,
    ).toBe(path);
  });
}

// The practice lesson has a `workspace`, so its practice step has the environment region (#32 design
// 3.6, 10.5), and a counted check, so the check bar comes after the lesson pane in DOM order (#416);
// from 80rem the rail follows the environment. Nothing is typed into the terminal: plain
// `pnpm test:e2e` must not run commands in a workspace (D12).
test("the environment lesson: three regions, F6 stops, no sideways scroll (AC1, AC3)", async ({
  page,
}) => {
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("link", { name: brandName }), "hydrated before F6");

  const lessonRegion = page.getByRole("region", { name: lessonRegionHeading });
  const environmentRegion = page.getByRole("region", { name: environmentRegionHeading });
  const checkRegion = page.getByRole("region", { name: checkRegionHeading });
  await expect(lessonRegion).toBeVisible();
  await expect(environmentRegion).toBeVisible();
  await expect(checkRegion).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(3);
  await expect(
    lessonRegion.getByRole("tablist", { name: lessonTabsLabel }).getByRole("tab"),
  ).toHaveText([taskTabLabel, checksTabLabel]);
  await expect(
    environmentRegion.getByRole("tablist", { name: environmentTabsLabel }).getByRole("tab"),
  ).toHaveText([terminalTabLabel]);
  const crumb = page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .getByRole("link", { name: practiceLesson.view.courseTitle, exact: true });

  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();
  await page.keyboard.press("F6");
  await expect(crumb).toBeFocused();
  expect(await focusedRegionName(page), "the region holding the crumb").toBe(lessonRegionHeading);
  await page.keyboard.press("F6");
  await expect(runChecksButton(page)).toBeFocused();
  await page.keyboard.press("F6");
  expect(await focusedRegionName(page), "the fourth F6 stop").toBe(environmentRegionHeading);
  await page.keyboard.press("F6");
  expect(await focusedRegionName(page), "the fifth F6 stop").toBe(moduleNavigationLabel);
  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();

  // Below 64rem one pane shows at a time (#106 design 2.2): the switch brings in the other one.
  for (const { width, height } of [
    { width: 375, height: 667 },
    { width: 320, height: 500 },
  ]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await waitForHydration(
      lessonRegion.getByRole("tab", { name: environmentPaneTabLabel }),
      `hydrated before the switch at ${width}x${height}`,
    );
    await expect(lessonRegion).toBeVisible();
    await expect(environmentRegion).toBeHidden();
    await expect(checkRegion).toBeVisible();
    expect(await scrollWidthOf(page), `scrollWidth at ${width}x${height}, lesson`).toBe(width);
    await lessonRegion.getByRole("tab", { name: environmentPaneTabLabel }).click();
    await expect(environmentRegion).toBeVisible();
    await expect(lessonRegion).toBeHidden();
    await expect(checkRegion).toBeVisible();
    expect(await scrollWidthOf(page), `scrollWidth at ${width}x${height}, environment`).toBe(width);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(lessonRegion).toBeVisible();
  await expect(environmentRegion).toBeVisible();
  expect(await scrollWidthOf(page), "scrollWidth at 1280x800").toBe(1280);
});

function runChecksButton(page: Page): Locator {
  return page
    .getByRole("region", { name: checkRegionHeading })
    .getByRole("button", { name: runChecksLabel });
}

function scrollWidthOf(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

/** The name of the `[data-region]` that holds focus: its hidden heading, or its `aria-label`. */
function focusedRegionName(page: Page): Promise<string | null | undefined> {
  return page.evaluate(() => {
    const region = document.activeElement?.closest("[data-region]");
    const labelId = region?.getAttribute("aria-labelledby");
    if (labelId) return document.getElementById(labelId)?.textContent;
    return region?.getAttribute("aria-label") ?? null;
  });
}

test("the module crumb, the tab trigger and the tab panel draw the global focus ring (E-ring)", async ({
  page,
}) => {
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("tab", { name: taskTabLabel }), "hydrated before the Tab");
  const crumbs = page.getByRole("navigation", { name: breadcrumbLabel, exact: true });
  // The module crumb has the same named hover fade as Item (breadcrumb.tsx), so its ring is read right
  // after the Tab, before any retrying assertion.
  await crumbs.getByRole("link", { name: practiceLesson.view.courseTitle, exact: true }).focus();

  await page.keyboard.press("Tab");
  const crumbRing = await page.evaluate(() => {
    const element = document.activeElement;
    if (element === null) return { ring: {}, ringColor: "" };
    const style = getComputedStyle(element);
    const ring = {
      isFocusVisible: element.matches(":focus-visible"),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset,
      outlineColor: style.outlineColor,
    };
    const probe = document.createElement("span");
    probe.style.outlineColor = "var(--ring)";
    element.append(probe);
    const ringColor = getComputedStyle(probe).outlineColor;
    probe.remove();
    return { ring, ringColor };
  });
  await expect(crumbs.getByRole("link", { name: practiceLesson.view.module.title })).toBeFocused();
  // The lesson crumb links the bare URL (A525-16), one more stop before the tabs.
  await page.keyboard.press("Tab");
  await expect(
    crumbs.getByRole("link", { name: practiceLesson.view.title, exact: true }),
  ).toBeFocused();

  await page.keyboard.press("Tab");
  const trigger = page.getByRole("tab", { name: taskTabLabel });
  await expect(trigger).toBeFocused();
  const triggerRing = await ringOf(page);
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("region", { name: lessonRegionHeading }).getByRole("tabpanel"),
  ).toBeFocused();
  const panelRing = await ringOf(page);

  const ring = {
    isFocusVisible: true,
    outlineStyle: "solid",
    outlineWidth: "2px",
    outlineOffset: "2px",
  };
  expect(crumbRing.ring, "module crumb").toEqual({ ...ring, outlineColor: crumbRing.ringColor });
  expect(triggerRing, "tab trigger").toEqual(ring);
  expect(panelRing, "tab panel").toEqual(ring);
});

async function ringOf(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null) return {};
    const style = getComputedStyle(element);
    return {
      isFocusVisible: element.matches(":focus-visible"),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset,
    };
  });
}

test("a refused clipboard renames the copy button and keeps focus (AC14)", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
  });
  await page.goto(theoryPath(lessonWithCode));
  const button = page.getByRole("button", { name: copyLabel }).first();
  await waitForHydration(button, "hydrated before the copy button");
  await button.focus();

  await page.keyboard.press("Enter");

  const denied = page.getByRole("button", { name: copyDeniedLabel });
  await expect(denied).toHaveCount(1);
  await expect(denied).toBeFocused();
});

// The local models block AC75 names (course/ai-for-developers/00-introduction/01-models-and-effort/theory.md);
// looked up by its line so a course edit fails here instead of testing another block.
const AC75_LINE = "export ANTHROPIC_BASE_URL=http://localhost:11434";
const lessonWithAc75Block = lessonWith(
  (lesson) => lesson.theory.includes(AC75_LINE),
  "with AC75's local models block",
);

// A code line this long is far wider than the code pane at 320px; whether it overflows in the app is
// asserted by each test's premise, not assumed from the length.
const LONG_CODE_LINE_CHARS = 60;

/** The first line of at least LONG_CODE_LINE_CHARS inside a ``` fence, trimmed. */
function longFenceLine(markdown: string): string | undefined {
  let isInFence = false;
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      isInFence = !isInFence;
      continue;
    }
    if (isInFence && trimmed.length >= LONG_CODE_LINE_CHARS) return trimmed;
  }
  return undefined;
}

// On a practice step no quiz state closes, so the seeded user sees the task tab.
const taskLessonWithLongCode = lessonWith(
  (lesson) => isAlwaysOpenPractice(lesson) && longFenceLine(lesson.task) !== undefined,
  `with practice, no quiz and a task code line of at least ${LONG_CODE_LINE_CHARS} characters`,
);
const taskFenceLine = longFenceLine(taskLessonWithLongCode.task);
if (taskFenceLine === undefined) throw new Error("unreachable: the lesson was picked by this line");

function codeBlock(page: Page, line: string): { pre: Locator; copyButton: Locator } {
  const block = page.locator(".code-block", { hasText: line });
  return { pre: block.locator("pre"), copyButton: block.getByRole("button", { name: copyLabel }) };
}

function overflowOf(pre: Locator): Promise<{ scrollWidth: number; clientWidth: number }> {
  return pre.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
}

async function isOverflowing(pre: Locator): Promise<boolean> {
  const { scrollWidth, clientWidth } = await overflowOf(pre);
  return scrollWidth > clientWidth;
}

/**
 * Two animation frames and a task, so a ResizeObserver delivery and React's commit of its update have had
 * their frame. Only "none" and "kept" asserts need it: they would pass before the decision ran.
 */
function afterRendering(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)));
      }),
  );
}

async function expectScrollStop(pre: Locator): Promise<void> {
  await expect(pre).toHaveAttribute("tabindex", "0");
  await expect(pre).toHaveAttribute("role", "group");
  await expect(pre).toHaveAttribute("aria-label", codeBlockLabel);
}

async function expectNoScrollStop(pre: Locator): Promise<void> {
  await expect(pre).not.toHaveAttribute("tabindex");
  await expect(pre).not.toHaveAttribute("role");
  await expect(pre).not.toHaveAttribute("aria-label");
}

test("an overflowing theory code block takes Tab, scrolls by arrow key and returns focus (AC75)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await page.goto(theoryPath(lessonWithAc75Block));
  const { pre, copyButton } = codeBlock(page, AC75_LINE);
  await expect.poll(() => isOverflowing(pre), "overflows at 320").toBe(true);

  await expectScrollStop(pre);
  expect(await scrollWidthOf(page), "page scrollWidth at 320").toBe(320);
  await copyButton.focus();
  await page.keyboard.press("Tab");
  await expect(pre).toBeFocused();
  const ring = await ringOf(page);
  const borderRadius = await pre.evaluate((el) => getComputedStyle(el).borderRadius);
  expect({ ...ring, borderRadius }).toEqual({
    isFocusVisible: true,
    outlineStyle: "solid",
    outlineWidth: "2px",
    outlineOffset: "-2px",
    borderRadius: "0px 0px 7px 7px",
  });
  await page.keyboard.press("ArrowRight");
  // Smooth scrolling: scrollLeft is still 0 right after the key press.
  await expect.poll(() => pre.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.keyboard.press("Shift+Tab");
  await expect(copyButton).toBeFocused();

  await page.setViewportSize({ width: 375, height: 667 });
  await expect.poll(() => isOverflowing(pre), "overflows at 375").toBe(true);
  await expectScrollStop(pre);
});

test("a theory code block that fits is no Tab stop (AC75)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(theoryPath(lessonWithAc75Block));
  const { pre, copyButton } = codeBlock(page, AC75_LINE);
  await waitForHydration(copyButton, "hydrated before the fit check");
  await afterRendering(page);
  expect(await isOverflowing(pre), "fits at 1280").toBe(false);

  await expectNoScrollStop(pre);
  expect(await scrollWidthOf(page), "page scrollWidth at 1280").toBe(1280);
  await copyButton.focus();
  await page.keyboard.press("Tab");
  await expect(copyButton).not.toBeFocused();
  await expect(pre).not.toBeFocused();
});

test("a focused code block keeps its stop through a resize until focus leaves (AC75)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await page.goto(theoryPath(lessonWithAc75Block));
  const { pre, copyButton } = codeBlock(page, AC75_LINE);
  await expect.poll(() => isOverflowing(pre), "overflows at 320").toBe(true);

  await expectScrollStop(pre);
  await copyButton.focus();
  await page.keyboard.press("Tab");
  await expect(pre).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => isOverflowing(pre), "fits at 1280").toBe(false);
  await afterRendering(page);
  await expect(pre).toBeFocused();
  await expectScrollStop(pre);
  await page.keyboard.press("Tab");
  await expect(pre).not.toBeFocused();
  await expectNoScrollStop(pre);
});

test("an overflowing task code block takes the same stop (AC75)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await page.goto(`${practicePath(taskLessonWithLongCode)}?tab=task`);
  const { pre, copyButton } = codeBlock(page, taskFenceLine);
  await expect.poll(() => isOverflowing(pre), "overflows at 320").toBe(true);

  await expectScrollStop(pre);
  await copyButton.focus();
  await page.keyboard.press("Tab");
  await expect(pre).toBeFocused();
});

test("a prerequisite shows the warning Alert with links that open the lesson (F6.2, F6.3)", async ({
  page,
}) => {
  const { view } = lessonWithPrerequisite;
  const [prerequisite] = view.prerequisites;
  if (prerequisite === undefined) throw new Error("unreachable: checked above");

  await page.goto(theoryPath(lessonWithPrerequisite));
  const alert = page.locator("main").getByText(prerequisiteNotePrefix);

  await expect(alert).toHaveText(
    prerequisiteNotePrefix + view.prerequisites.map((p) => p.title).join(", "),
  );
  const link = alert.getByRole("link", { name: prerequisite.title, exact: true });
  // design 8.4 "Links" (proto.css `a`, `a:hover`): a 0.2em offset at the Alert's text-sm, 2px on hover.
  await expect(link).toHaveCSS("text-underline-offset", "2.8px");
  await link.hover();
  await expect(link).toHaveCSS("text-decoration-thickness", "2px");
  await link.click();
  // The link opens the bare URL; the seeded user has not started the prerequisite, so it redirects to theory.
  await page.waitForURL(lessonStepPath(view.courseId, prerequisite.id, "theory"));
  await expect(page.getByRole("heading", { level: 1, name: prerequisite.title })).toBeVisible();
});

// #106 design 7.4: the two-pane layout. jsdom has no layout, so the cascade, the sizes and the pointer rules are
// checked here; nothing is typed into a terminal.

function separator(page: Page): Locator {
  return page.getByRole("separator", { name: splitHandleLabel });
}

function pane(page: Page, which: "lesson" | "environment"): Locator {
  return page.locator(`#${which}-pane`);
}

interface FrameSizes {
  frameWidth: number;
  contentWidth: number;
  paneScrollWidth: number;
  paneClientWidth: number;
  paneScrollHeight: number;
  paneClientHeight: number;
  parentWidth: number;
  parentHeight: number;
  screenWidth: number;
  screenHeight: number;
}

/** Every size of the terminal's boxes from one layout; a hidden pane is measured too (design 7.4). */
function frameSizes(page: Page): Promise<FrameSizes | null> {
  return page.evaluate(measureFrame);
}

function measureFrame(): FrameSizes | null {
  const frame = document.querySelector<HTMLElement>("[data-terminal-frame]");
  const content = frame?.parentElement;
  const environment = document.getElementById("environment-pane");
  const screen = frame?.querySelector(".xterm-screen");
  const parent = screen?.closest(".xterm")?.parentElement;
  if (!frame || !content || !environment || !screen || !parent) return null;
  const contentStyle = getComputedStyle(content);
  const screenBox = screen.getBoundingClientRect();
  return {
    frameWidth: frame.getBoundingClientRect().width,
    contentWidth:
      content.clientWidth -
      Number.parseFloat(contentStyle.paddingLeft) -
      Number.parseFloat(contentStyle.paddingRight),
    paneScrollWidth: environment.scrollWidth,
    paneClientWidth: environment.clientWidth,
    paneScrollHeight: environment.scrollHeight,
    paneClientHeight: environment.clientHeight,
    parentWidth: parent.clientWidth,
    parentHeight: parent.clientHeight,
    screenWidth: screenBox.width,
    screenHeight: screenBox.height,
  };
}

/** W1: the frame fills its row, the pane does not scroll sideways, and xterm is fitted to the frame. */
function isFitted(sizes: FrameSizes): boolean {
  const slack = sizes.parentWidth - sizes.screenWidth;
  return (
    Math.abs(sizes.frameWidth - sizes.contentWidth) <= 1 &&
    sizes.paneScrollWidth === sizes.paneClientWidth &&
    slack >= 0 &&
    slack < FITTED_SLACK_PX
  );
}

// Less than one cell (under 10 px at the frame's 14 px mono font) plus FitAddon's 14 px scrollbar allowance; a
// collapsing fit leaves hundreds of pixels, an overflowing one a negative value.
const FITTED_SLACK_PX = 40;

// The frame and the pane are server-rendered, so a null measurement means xterm has not mounted yet. A
// string verdict makes a failed poll print what was missing or the sizes it measured.
function fitVerdict(sizes: FrameSizes | null): string {
  if (sizes === null) return "no xterm screen in [data-terminal-frame]";
  return isFitted(sizes) ? "fitted" : `not fitted: ${JSON.stringify(sizes)}`;
}

async function expectFitted(page: Page, what: string): Promise<void> {
  await expect
    .poll(async () => fitVerdict(await frameSizes(page)), { message: what })
    .toBe("fitted");
}

/** Focuses the last drawn focusable element under `selector`, so the next Tab leaves it. */
async function focusLastIn(page: Page, selector: string): Promise<void> {
  const isFocused = await page.evaluate((rootSelector) => {
    const candidates = Array.from(
      document
        .querySelector(rootSelector)
        ?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]') ?? [],
    ).filter((element) => element.checkVisibility({ visibilityProperty: true }));
    const last = candidates.at(-1);
    last?.focus();
    return last !== undefined && document.activeElement === last;
  }, selector);
  expect(isFocused, `the last focusable of ${selector} has focus`).toBe(true);
}

async function splitValue(page: Page): Promise<string | null> {
  return separator(page).getAttribute("aria-valuenow");
}

/** The grip's centre, where a press on the handle lands. */
async function gripCentre(page: Page): Promise<{ x: number; y: number }> {
  const box = await separator(page).boundingBox();
  if (box === null) throw new Error("the separator is not laid out");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function pressHandle(page: Page, dx: number): Promise<void> {
  const { x, y } = await gripCentre(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  if (dx !== 0) await page.mouse.move(x + dx, y);
  await page.mouse.up();
}

test("E-layout: two panes from 64rem, one pane with the switch below, the URL kept (A8, AC18)", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${practicePath(practiceLesson)}?tab=task`);
  const url = page.url();

  await expect(separator(page)).toHaveAttribute("aria-valuenow", "50");
  await expect(page.locator(".pane-switch")).toHaveCount(2);
  for (const paneSwitch of await page.locator(".pane-switch").all()) {
    await expect(paneSwitch).toBeHidden();
  }
  // Top bar 52, the frame's top gutter 16, the practice box, its bottom gutter 24.
  expect(await page.evaluate(() => document.documentElement.scrollHeight), "scrollHeight").toBe(
    800,
  );
  // The box fills the window below the top bar (3.25rem) and the frame's gutters (space-10): a box
  // sized to its content fails here.
  const layout = page.locator(".lesson-layout");
  const layoutBox = await layout.boundingBox();
  expect(Math.abs((layoutBox?.height ?? 0) - 708), "practice box height").toBeLessThanOrEqual(1);
  // The box's 1px border makes its bounding box 2px taller than the panes; clientHeight is the
  // height inside the border, and the box has no padding.
  const layoutInnerHeight = await layout.evaluate((element) => element.clientHeight);
  const environmentBox = await pane(page, "environment").boundingBox();
  expect(
    Math.abs((environmentBox?.height ?? 0) - layoutInnerHeight),
    "pane height",
  ).toBeLessThanOrEqual(1);
  await waitForHydration(separator(page), "hydrated before the handle click");
  await pressHandle(page, 0);
  await page.getByRole("button", { name: actionsMenuLabel }).click();
  await page.keyboard.press("Escape");
  expect(page.url(), "URL after a handle click and the menu").toBe(url);

  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await testInfo.attach(`lesson-1280-${theme}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
  await setTheme(page, "light");

  for (const width of [1023, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(separator(page), `separator at ${width}`).toBeHidden();
    await expect(switchTab(page, lessonPaneTabLabel), `switch at ${width}`).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(pane(page, "environment")).toBeHidden();
    await switchTab(page, environmentPaneTabLabel).click();
    await expect(pane(page, "environment")).toBeVisible();
    await expect(pane(page, "lesson")).toBeHidden();
    await switchTab(page, lessonPaneTabLabel).click();
    await expect(pane(page, "lesson")).toBeVisible();
    expect(page.url(), `URL after the switch at ${width}`).toBe(url);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await testInfo.attach(`lesson-375-${theme}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }

  await page.setViewportSize({ width: 320, height: 200 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight), {
      message: "a short viewport scrolls as one document",
    })
    .toBeGreaterThan(200);
});

test("E-layout cascade: the unlayered layout rules beat utilities, the hidden pane is out of reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(practicePath(practiceLesson));

  await expect(separator(page)).toBeHidden();
  // From the check bar's last control: the bar sits between the lesson pane and the handle in DOM
  // order (#416), so a Tab from the lesson pane would always land on the bar's run button.
  await focusLastIn(page, ".check-bar");
  await page.keyboard.press("Tab");
  const landing = await page.evaluate(() => ({
    isSeparator: document.activeElement?.getAttribute("role") === "separator",
    isInEnvironment: document.getElementById("environment-pane")?.contains(document.activeElement),
  }));
  expect(landing, "Tab after the check bar").toEqual({
    isSeparator: false,
    isInEnvironment: false,
  });

  // A cascade layer name is document-wide, so these join Tailwind's utilities layer.
  await page.addStyleTag({
    content:
      "@layer utilities { .e2e-probe-display { display: flex } .e2e-probe-visible { visibility: visible } }",
  });
  const probes = await page.evaluate(() => {
    const handle = document.querySelector('[role="separator"]');
    handle?.classList.add("e2e-probe-display");
    const span = document.createElement("span");
    span.className = "e2e-probe-visible";
    span.textContent = "probe";
    document.querySelector("#environment-pane [role='status']")?.parentElement?.append(span);
    return {
      display: handle === null ? null : getComputedStyle(handle).display,
      visibility: getComputedStyle(span).visibility,
    };
  });
  expect(probes, "layer probes").toEqual({ display: "none", visibility: "hidden" });
});

test("E-layout frame: 12rem high in short viewports, hidden or shown", async ({ page }) => {
  const frameHeight = (): Promise<number> =>
    page.evaluate(
      () => document.querySelector("[data-terminal-frame]")?.getBoundingClientRect().height ?? 0,
    );
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto(practicePath(practiceLesson));
  await expect.poll(frameHeight, { message: "1280x400" }).toBe(192);

  await page.setViewportSize({ width: 375, height: 400 });
  await expect.poll(frameHeight, { message: "375x400, hidden" }).toBe(192);
  const environmentSwitch = switchTab(page, environmentPaneTabLabel);
  await waitForHydration(environmentSwitch, "hydrated before the switch at 375x400");
  await environmentSwitch.click();
  await expect.poll(frameHeight, { message: "375x400, shown" }).toBe(192);
});

test("E-layout sizing: the terminal fits its frame at every size, narrows and shrinks (W1, W2, H1)", async ({
  page,
}) => {
  await page.goto(practicePath(practiceLesson));
  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 1280, height: 400 },
    { width: 375, height: 400 },
    { width: 320, height: 200 },
  ]) {
    await page.setViewportSize({ width, height });
    if (width < 1024) {
      const environmentSwitch = switchTab(page, environmentPaneTabLabel);
      await waitForHydration(environmentSwitch, `hydrated before the switch at ${width}x${height}`);
      await environmentSwitch.click();
    }
    await expectFitted(page, `W1 at ${width}x${height}`);
    await page.reload();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await expectFitted(page, "W1 before W2");
  // getBoundingClientRect lays out at once, while the panel's ResizeObserver runs only at the next rendering
  // update, so this reads the frame before xterm is refitted. 73 % is past splitRange's maximum here (62 % at 1280
  // beside the rail), so the grid's minmax(20rem, 1fr) holds the environment pane at its 20rem floor, the
  // narrowest the layout draws it.
  const narrowed = await page.evaluate(() => {
    document.querySelector<HTMLElement>(".lesson-layout")?.style.setProperty("--split-left", "73%");
    const frame = document.querySelector<HTMLElement>("[data-terminal-frame]");
    const content = frame?.parentElement;
    const environment = document.getElementById("environment-pane");
    if (!frame || !content || !environment) throw new Error("no terminal frame");
    const style = getComputedStyle(content);
    const contentWidth =
      content.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    return {
      isFrameInRow: Math.abs(frame.getBoundingClientRect().width - contentWidth) <= 1,
      isPaneUnscrolled: environment.scrollWidth === environment.clientWidth,
    };
  });
  expect(narrowed, "W2 before the refit").toEqual({ isFrameInRow: true, isPaneUnscrolled: true });
  await expectFitted(page, "W1 after W2");
  await page.reload();

  await expectFitted(page, "W1 before H1");
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect
    .poll(
      async () => {
        const sizes = await frameSizes(page);
        return (
          sizes !== null &&
          sizes.paneScrollHeight === sizes.paneClientHeight &&
          sizes.screenHeight <= sizes.parentHeight
        );
      },
      { message: "H1: the terminal shrinks with the window" },
    )
    .toBe(true);
});

// splitRange keeps 20rem (320 px) per pane beside the 1.5rem handle, so 65 % stays unclamped only on a layout at
// least (320 + 24) / 0.35 = 983 px wide. Beside the 18rem rail and the practice frame's gutters the layout is
// about 366 px narrower than the window (914 px at 1280, where 65 % clamps to 62), so the window needs about
// 1349 px; at 1440 the layout is about 1074 px and its range about 30-67, which holds 35 and 65.
const SPLIT_PRESETS_VIEWPORT_WIDTH = 1440;

test("E-split: clicks cycle the presets, a drag moves the split, keys step it (F9.3)", async ({
  page,
}) => {
  await page.setViewportSize({ width: SPLIT_PRESETS_VIEWPORT_WIDTH, height: 800 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(separator(page), "hydrated after the goto");

  for (const expected of ["35", "65", "50"]) {
    await pressHandle(page, 0);
    expect(await splitValue(page), "click cycle").toBe(expected);
  }
  await page.reload();
  await waitForHydration(separator(page), "hydrated after reload 1");
  await pressHandle(page, 3);
  expect(await splitValue(page), "a 3 px press is a click").toBe("35");
  await page.reload();
  await waitForHydration(separator(page), "hydrated after reload 2");
  await pressHandle(page, 4);
  expect(await splitValue(page), "a 4 px press is a drag").toBe("50");
  await page.reload();
  await waitForHydration(separator(page), "hydrated after reload 3");
  await pressHandle(page, 100);
  const dragged = await splitValue(page);
  expect(["50", "35", "65"], `a 100 px drag gives no preset (${dragged})`).not.toContain(dragged);
  await pressHandle(page, 0);
  expect(await splitValue(page), "a click after a drag").toBe("50");
  await page.reload();
  await waitForHydration(separator(page), "hydrated after reload 4");
  const { x, y } = await gripCentre(page);
  await page.mouse.dblclick(x, y);
  expect(
    await splitValue(page),
    "a double click at one spot cycles once: the second press lands where the handle was",
  ).toBe("35");
  await page.reload();
  await waitForHydration(separator(page), "hydrated after reload 5");
  await pressHandle(page, 0);
  await pressHandle(page, 0);
  await separator(page).dispatchEvent("dblclick");
  expect(await splitValue(page), "a double click on the handle cycles twice and never resets").toBe(
    "65",
  );

  await page.reload();
  await waitForHydration(separator(page), "hydrated after reload 6");
  await separator(page).focus();
  await page.keyboard.press("ArrowRight");
  expect(await splitValue(page), "ArrowRight").toBe("55");
  await page.keyboard.press("Enter");
  expect(await splitValue(page), "Enter").toBe("50");
  const measured = await page.evaluate(() => ({
    width: document.querySelector(".lesson-layout")?.getBoundingClientRect().width ?? 0,
    rootFont: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
    handle: document.querySelector('[role="separator"]')?.getBoundingClientRect().width ?? 0,
  }));
  const range = splitRange(measured.width, 20 * measured.rootFont, measured.handle);
  await expect(separator(page)).toHaveAttribute("aria-valuemin", String(range.min));
  await expect(separator(page)).toHaveAttribute("aria-valuemax", String(range.max));
  await page.keyboard.press("Home");
  expect(await splitValue(page), "Home").toBe(String(range.min));
  await page.keyboard.press("End");
  expect(await splitValue(page), "End").toBe(String(range.max));
  const lessonBox = await pane(page, "lesson").boundingBox();
  expect(
    Math.abs((lessonBox?.width ?? 0) / measured.width - range.max / 100),
    "the lesson pane follows the split",
  ).toBeLessThanOrEqual(0.01);
});

test("E-tooltip: hover and keyboard focus open it, it is hoverable, Esc closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(practicePath(practiceLesson));
  const tip = page.getByRole("tooltip");
  await waitForHydration(separator(page), "hydrated before the hover");

  const { x, y } = await gripCentre(page);
  await page.mouse.move(x, y);
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(splitHandleTooltip);
  const tipBox = await tip.boundingBox();
  if (tipBox === null) throw new Error("the tooltip is not laid out");
  await page.mouse.move(tipBox.x + tipBox.width / 2, tipBox.y + tipBox.height / 2, { steps: 10 });
  await expect(tip, "over the tip").toBeVisible();
  const focusedBefore = await page.evaluate(() => document.activeElement?.tagName);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.tagName), "focus unchanged").toBe(
    focusedBefore,
  );

  await page.mouse.move(0, 0);
  // The check bar comes between the lesson pane and the handle in DOM order (#416).
  await focusLastIn(page, ".check-bar");
  await page.keyboard.press("Tab");
  await expect(separator(page)).toBeFocused();
  await expect(tip).toBeVisible();
  await expect(separator(page)).toHaveAccessibleDescription(splitHandleTooltip);
});

test("E-f6-handle: from the handle F6 goes to the environment, Shift+F6 to the check bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("link", { name: brandName }), "hydrated before F6");

  await separator(page).focus();
  await page.keyboard.press("F6");
  expect(await focusedRegionName(page), "F6 from the handle").toBe(environmentRegionHeading);
  await separator(page).focus();
  await page.keyboard.press("Shift+F6");
  await expect(runChecksButton(page)).toBeFocused();
});

test("E-f6-one-pane: F6 shows the hidden pane and lands on its switch tab", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("link", { name: brandName }), "hydrated before F6");
  await page.getByRole("link", { name: brandName }).focus();

  await page.keyboard.press("F6");
  await expect(switchTab(page, lessonPaneTabLabel)).toBeFocused();
  await page.keyboard.press("F6");
  await expect(runChecksButton(page)).toBeFocused();
  await page.keyboard.press("F6");
  await expect(pane(page, "environment")).toBeVisible();
  await expect(switchTab(page, environmentPaneTabLabel)).toBeFocused();
  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();
});

// AC13 on load: the load states of the first lesson with the environment as it comes up. The states of
// a run are in check-run.spec.ts (#420): a run going, its result lost, and after a failing run.
test("E-ac13: a focused run button is the element at its centre, in view, at every size", async ({
  page,
}) => {
  for (const size of AC13_SIZES) {
    await page.setViewportSize(size);
    await page.goto(practicePath(practiceLesson));
    await waitForHydration(runChecksButton(page), `hydrated at ${size.width}x${size.height}`);

    await expectRunButtonHit(page, size, "on load");
  }
});

const statusGrowthText = "e2e status growth";

/**
 * Shows the environment status again if it was hidden and appends a block as tall as the viewport to it, so no
 * starting position keeps the run button in view unless the page scrolls.
 */
async function growEnvironmentStatus(page: Page): Promise<void> {
  await page.evaluate((text) => {
    const status = document.querySelector<HTMLElement>('#environment-pane [role="status"]');
    if (status === null) throw new Error("the environment pane has no status to grow");
    status.style.removeProperty("display");
    const block = document.createElement("span");
    block.textContent = text;
    block.style.display = "block";
    block.style.height = `${window.innerHeight}px`;
    status.append(block);
  }, statusGrowthText);
  await expect(page.getByText(statusGrowthText)).toBeVisible();
}

test("E-ac13-growth: the focused run button stays in view when the environment status above it grows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 200 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(runChecksButton(page), "hydrated before the switch at 320x200");
  await switchTab(page, environmentPaneTabLabel).click();
  await runChecksButton(page).focus();
  await expectRunButtonInView(page, "after focus");

  await growEnvironmentStatus(page);

  await expectRunButtonInView(page, "after the status grew");
});

// #447: the sizes that lost the focused run button; 480 px is the tallest height at which the page scrolls as one
// document (globals.css `height <= 30rem`).
const GROWTH_AT_TOP_SIZES: readonly ViewportSize[] = [
  { width: 640, height: 480 },
  { width: 900, height: 480 },
];

// E-ac13-growth focuses with the status at full height, so at these sizes the focus scrolls the top bar out of view,
// and there scroll anchoring holds the button without a fix. Here the status text is hidden while the button is
// focused, close to the short status of a starting environment, so the top bar stays in view as it did when the
// button was lost; the growth then pushes the button down unless the page scrolls after it.
test("E-ac13-growth-top: at 480 px of height the focused run button stays in view when the status grows with the top bar in view", async ({
  page,
}) => {
  for (const size of GROWTH_AT_TOP_SIZES) {
    const at = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await page.goto(practicePath(practiceLesson));
    await waitForHydration(runChecksButton(page), `hydrated before the switch at ${at}`);
    await switchTab(page, environmentPaneTabLabel).click();
    await page.evaluate(() => {
      const status = document.querySelector<HTMLElement>('#environment-pane [role="status"]');
      if (status === null) throw new Error("the environment pane has no status to hide");
      status.style.display = "none";
      window.scrollTo(0, 0);
    });
    await runChecksButton(page).focus();
    await expectRunButtonInView(page, `after focus at ${at}`);
    expect(
      await page.getByRole("banner").evaluate((banner) => banner.getBoundingClientRect().bottom),
      `precondition: the top bar is in view after the focus at ${at}`,
    ).toBeGreaterThan(0);

    await growEnvironmentStatus(page);

    await expectRunButtonInView(page, `after the status grew at ${at}`);
  }
});

// #750: a focus scroll stops on whole pixels, so an overhang below half a pixel is rounded away and the button stays
// past the edge. 0.25 is a multiple of Chromium's 1/64 px layout unit and rounds down; the test builds it itself, so
// it does not depend on the fixture prose that happens to give K2 (fixture-checks.spec.ts) a fractional offset.
const subpixelOverhangPx = 0.25;
const layoutUnitPx = 1 / 64;

test("E-ac13-subpixel: at 640x480 a run button 0.25 px past the bottom edge is fully in view after the focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 480 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(runChecksButton(page), "hydrated before the switch at 640x480");
  await switchTab(page, lessonPaneTabLabel).click();
  // Focus must not be in the bar, so keepFocusedCheckInView cannot scroll on its own; the spacer cannot shrink in
  // the pane's column flex, and it gives the button's document bottom the fractional part 0.25.
  const { bottomBefore, spacerPx } = await runChecksButton(page).evaluate((button, overhang) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
    const bottom = button.getBoundingClientRect().bottom + window.scrollY;
    const pane = document.querySelector<HTMLElement>('.lesson-layout > [data-pane="lesson"]');
    if (pane === null)
      throw new Error("the lesson layout has no lesson pane to prepend the spacer to");
    const height = (((overhang - (bottom % 1)) % 1) + 1) % 1;
    const spacer = document.createElement("div");
    spacer.style.flex = "none";
    spacer.style.height = `${height}px`;
    pane.prepend(spacer);
    return { bottomBefore: bottom, spacerPx: height };
  }, subpixelOverhangPx);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const placed = await runChecksButton(page).evaluate((button, overhang) => {
    const bottom = button.getBoundingClientRect().bottom + window.scrollY;
    const target = bottom - window.innerHeight - overhang;
    window.scrollTo(0, target);
    const box = button.getBoundingClientRect();
    return {
      bottom,
      target,
      scrollY: window.scrollY,
      overhang: box.bottom - window.innerHeight,
      isTopInView: box.top < window.innerHeight,
    };
  }, subpixelOverhangPx);
  const measured = `B0=${bottomBefore}, h=${spacerPx}, B=${placed.bottom}, N=${placed.target}, scrollY=${placed.scrollY}, overhang=${placed.overhang}`;
  expect(placed.scrollY, `precondition: the page scrolled to N (${measured})`).toBe(placed.target);
  expect(
    Math.abs(placed.overhang - subpixelOverhangPx),
    `precondition: the run button is 0.25 px past the bottom edge (${measured})`,
  ).toBeLessThanOrEqual(layoutUnitPx);
  expect(placed.isTopInView, `precondition: the run button's top is in view (${measured})`).toBe(
    true,
  );

  await runChecksButton(page).focus();

  await expectRunButtonInView(page, "after focus with a 0.25 px overhang at 640x480");
});

// Separate from E-f6-one-pane: its next F6 starts from the switch tab, which a Tab here would move.
test("E-f6-one-pane-crumb: in one pane the course crumb is the next Tab after the lesson pane's switch tab (AC76)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("link", { name: brandName }), "hydrated before F6");
  await page.getByRole("link", { name: brandName }).focus();
  await page.keyboard.press("F6");
  await expect(switchTab(page, lessonPaneTabLabel)).toBeFocused();

  await page.keyboard.press("Tab");

  await expect(
    page
      .getByRole("navigation", { name: breadcrumbLabel, exact: true })
      .getByRole("link", { name: firstLesson.view.courseTitle, exact: true }),
  ).toBeFocused();
});

interface LiveContainers {
  live: (string | null)[];
  isUnhidden: boolean[];
  lessonPaneHidden: string | null | undefined;
  liveDescendants: (number | null)[];
  hasText: boolean[];
}

// Inside parseIdleWarningDetail's 1-1439 range and not the stack's default warning of 5 (docker-compose.yml), so a real
// warning never passes for this one.
const syntheticWarningMinutes = 7;

const noticeTexts: [string, string] = [
  sessionExpiredMessage,
  idleWarningMessage(syntheticWarningMinutes),
];
const withoutNotices: LiveContainers = {
  live: ["assertive", "polite", "polite"],
  isUnhidden: [true, true, true],
  lessonPaneHidden: "true",
  liveDescendants: [0, 0, 0],
  hasText: [false, false],
};
const withNotices: LiveContainers = { ...withoutNotices, hasText: [true, true] };

/** The events the producers dispatch, so the notices arrive while a menu or the dialog is open, as in the real case. */
async function showNotices(page: Page): Promise<void> {
  await page.evaluate(
    ({ warningEvent, expiredEvent, minutes }) => {
      window.dispatchEvent(new CustomEvent(warningEvent, { detail: { minutes } }));
      window.dispatchEvent(new Event(expiredEvent));
    },
    {
      warningEvent: IDLE_WARNING_EVENT,
      expiredEvent: SESSION_EXPIRED_EVENT,
      minutes: syntheticWarningMinutes,
    },
  );
  await expect(page.locator('[data-notifications] > [role="alert"]')).toContainText(
    sessionExpiredMessage,
  );
  await expect(page.locator('[data-notifications] > [role="status"]')).toContainText(
    idleWarningMessage(syntheticWarningMinutes),
  );
}

/** The two notification containers and the environment status: what a modal leaves announced (ia.md R2). */
function liveContainers(page: Page, texts: [string, string]): Promise<LiveContainers> {
  return page.evaluate((notices) => {
    const containers = [
      document.querySelector('[data-notifications] > [role="alert"]'),
      document.querySelector('[data-notifications] > [role="status"]'),
      document.querySelector('#environment-pane [role="status"]'),
    ];
    return {
      live: containers.map((element) => element?.getAttribute("aria-live") ?? null),
      isUnhidden: containers.map(
        (element) => element !== null && element.closest('[aria-hidden="true"]') === null,
      ),
      lessonPaneHidden: document.getElementById("lesson-pane")?.getAttribute("aria-hidden"),
      liveDescendants: containers.map(
        (element) => element?.querySelectorAll('[role="alert"], [role="status"]').length ?? null,
      ),
      hasText: notices.map(
        (text, index) => containers[index]?.textContent?.includes(text) ?? false,
      ),
    };
  }, texts);
}

test("E-live: the live containers stay announced under the user menu and the modal Действия menu (AC51, AC52)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(practicePath(practiceLesson));

  const userMenu = page
    .getByRole("banner")
    .getByRole("button", { name: credentials().email, exact: true });
  await waitForHydration(userMenu, "hydrated before the user menu");
  await userMenu.click();
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await liveContainers(page, noticeTexts), "under the user menu").toEqual(withoutNotices);
  await showNotices(page);
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await liveContainers(page, noticeTexts), "under the user menu, notices shown").toEqual(
    withNotices,
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // Opened from the keyboard, so Radix focuses the first item.
  await page.getByRole("button", { name: actionsMenuLabel }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await liveContainers(page, noticeTexts), "under the actions menu").toEqual(withNotices);
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => document.activeElement?.closest('[role="menu"]') != null),
    "Tab stays in the modal menu",
  ).toBe(true);
  await page.keyboard.press("Escape");
});

test("E-live-reset: the live containers stay announced under the reset dialog (AC51)", async ({
  page,
}) => {
  // A start may take the service's whole PUT timeout.
  test.setTimeout(ENVIRONMENT_START_TIMEOUT_MS + 30_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await installDialogClickGuard(page);
  await page.goto(practicePath(practiceLesson));

  const trigger = page.getByRole("button", { name: actionsMenuLabel });
  await waitForHydration(trigger, "hydrated before the actions menu");
  await trigger.click();
  await expect(page.getByRole("menu")).toBeVisible();
  const item = page.getByRole("menuitem", { name: resetWorkspaceLabel, exact: true });
  await expect(item).toBeVisible();
  // Enabled while the environment runs and no check run is shown (actionsDisabledReason), a taken-over session
  // included; another spec's page on this lesson can take the session over, so the running status text may never
  // show.
  await expect(item).not.toHaveAttribute("aria-disabled", "true", {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
  await item.click();

  const dialog = page.getByRole("alertdialog", { name: resetDialogTitle });
  await expect(dialog).toBeVisible();
  // getByRole skips aria-hidden elements, and the dialog hides the rest of the page.
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
  const cancel = dialog.getByRole("button", { name: cancelLabel, exact: true });
  // Focus reaches Cancel only after the dialog's mount effect hid the rest of the page (react-dialog
  // DialogContentModal, react-focus-scope), so the reads below see the dialog's hide.
  await expect(cancel).toBeFocused();
  expect(await liveContainers(page, noticeTexts), "under the reset dialog").toEqual(withoutNotices);
  await showNotices(page);
  await expect(dialog).toBeVisible();
  expect(await liveContainers(page, noticeTexts), "under the reset dialog, notices shown").toEqual(
    withNotices,
  );

  // A guard that stops Cancel stops Reset: both are Radix Dialog.Close with an onClick.
  await cancel.dispatchEvent("click");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(await readDialogClickGuard(page), "the dialog click guard").toEqual({
    blocked: [cancelLabel],
    reachedDocument: [],
  });
});
