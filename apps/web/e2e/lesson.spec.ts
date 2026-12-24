import { expect, type Locator, type Page, test } from "@playwright/test";
import { sectionsOf } from "../components/markdown/headings";
import {
  actionsMenuLabel,
  bottomPanelToggleLabel,
  bottomSplitterLabel,
  brandName,
  cancelLabel,
  checksHeading,
  checksTabLabel,
  codeBlockLabel,
  copyDeniedLabel,
  copyLabel,
  environmentRegionHeading,
  environmentTabsLabel,
  filesHeading,
  filesSplitterLabel,
  filesToggleLabel,
  idleWarningMessage,
  lessonRegionHeading,
  lessonTabsLabel,
  moduleNavigationLabel,
  newFileLabel,
  nextLessonHeading,
  pageGuideTabLabel,
  prerequisiteNotePrefix,
  resetDialogTitle,
  resetWorkspaceLabel,
  secondTerminalTabLabel,
  sessionExpiredMessage,
  signInAgainLabel,
  startLessonLabel,
  stepNextLabel,
  stepTitle,
  tableOfContentsHeading,
  taskTabLabel,
  terminalTabLabel,
  toolStripLabel,
} from "../lib/copy";
import { IDLE_WARNING_EVENT } from "../lib/environment/idle";
import { hasStep } from "../lib/lesson-steps/steps";
import { catalogPath, lessonStepPath } from "../lib/routes";
import { SESSION_EXPIRED_EVENT } from "../lib/terminal/state";
import { AC13_SIZES, expectRunButtonHit, runButton } from "./check-run-page";
import { type RepoLesson, repoCatalog, repoDashboard, repoLessons } from "./course";
import { installDialogClickGuard, readDialogClickGuard } from "./dialog-click-guard";
import {
  credentials,
  pressSkipLink,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";
import { coursesMenuButton, coursesMenuItem, expectNoHorizontalScroll } from "./frame";
import { dialogLessonLink, moduleButton, openModuleDialog } from "./module-dialog";
import { isLastRowInsidePanel } from "./stable-terminal";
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

// The theory tests open the first lesson's theory step, the environment and tab tests a lesson with practice and no
// quiz.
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
  const { courseId, id: lessonId, module } = firstLesson.view;
  const [firstSection] = sectionsOf(firstLesson.theory);
  if (firstSection === undefined) throw new Error("the first lesson's theory needs a ## section");

  await page.goto(`${catalogPath(courseId)}#${module.id}`);
  await expect(moduleButton(page, module.id)).toBeFocused();
  const dialog = await openModuleDialog(page, module.id);
  await dialogLessonLink(dialog, courseId, lessonId).click();

  // The dialog links the bare URL; a lesson the seeded user has not started redirects to its theory step.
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
      .getByRole("heading", { level: 3, name: checksHeading, exact: true }),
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
  await page
    .getByRole("tablist", { name: lessonTabsLabel })
    .getByRole("tab", { name: taskTabLabel })
    .click();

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
  const { courseId, id: lessonId, module } = firstLesson.view;
  const catalogHeading = page.getByRole("heading", { level: 1, name: catalog.title });
  const lessonHeading = page.getByRole("heading", { level: 1, name: firstLesson.view.title });

  await page.goto(catalogPath(catalog.id));
  await waitForHydration(
    moduleButton(page, module.id),
    "the module button hydrated before the skip link",
  );
  await pressSkipLink(page);
  const dialog = await openModuleDialog(page, module.id);
  await dialogLessonLink(dialog, courseId, lessonId).click();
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

  await page.goto(practicePath(practiceLesson));
  await waitForHydration(checksTab, "hydrated before the checks tab click");
  await checksTab.click();
  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).search).toBe("?tab=checks");
  await coursesMenuButton(page).click();
  await coursesMenuItem(page, catalog.title).click();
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

// The practice lesson has a `workspace`, so its practice step has the environment region (#32 design 3.6, 10.5). F6
// stops follow the DOM order: the files, the lesson, the environment, the tool strip, and from 80rem the rail. Nothing
// is typed into the terminal: plain `pnpm test:e2e` must not run commands in a workspace (D12).
test("the environment lesson: three regions, F6 stops, no sideways scroll (AC1, AC3)", async ({
  page,
}) => {
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("link", { name: brandName }), "hydrated before F6");

  const filesRegion = page.getByRole("region", { name: filesHeading });
  const lessonRegion = page.getByRole("region", { name: lessonRegionHeading });
  const environmentRegion = page.getByRole("region", { name: environmentRegionHeading });
  const toolStrip = page.getByRole("toolbar", { name: toolStripLabel });
  await expect(filesRegion).toBeVisible();
  await expect(lessonRegion).toBeVisible();
  await expect(environmentRegion).toBeVisible();
  await expect(toolStrip).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(3);
  const taskTab = lessonRegion.getByRole("tab", { name: taskTabLabel, exact: true });
  await expect(
    lessonRegion.getByRole("tablist", { name: lessonTabsLabel }).getByRole("tab"),
  ).toHaveText([taskTabLabel, checksTabLabel]);
  await expect(
    environmentRegion.getByRole("tablist", { name: environmentTabsLabel }).getByRole("tab"),
  ).toHaveText([pageGuideTabLabel, terminalTabLabel, secondTerminalTabLabel, taskTabLabel]);

  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();
  await page.keyboard.press("F6");
  await expect(filesRegion.getByRole("button", { name: newFileLabel })).toBeFocused();
  await page.keyboard.press("F6");
  await expect(taskTab).toBeFocused();
  await page.keyboard.press("F6");
  // Its status action or its selected tab, by the state the environment is in.
  expect(await focusedRegionName(page), "the fourth F6 stop").toBe(environmentRegionHeading);
  await page.keyboard.press("F6");
  await expect(runButton(page)).toBeFocused();
  await page.keyboard.press("F6");
  expect(await focusedRegionName(page), "the sixth F6 stop").toBe(moduleNavigationLabel);
  await page.keyboard.press("F6");
  await expect(page.getByRole("link", { name: brandName })).toBeFocused();

  // Below 64rem the files are in a Sheet and the other parts stand under each other.
  for (const { width, height } of [
    { width: 375, height: 667 },
    { width: 320, height: 500 },
  ]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await waitForHydration(runButton(page), `hydrated at ${width}x${height}`);
    await expect(filesRegion).toHaveCount(0);
    await expect(toolStrip).toBeVisible();
    await expect(lessonRegion).toBeVisible();
    await expect(environmentRegion).toBeVisible();
    expect(await scrollWidthOf(page), `scrollWidth at ${width}x${height}`).toBe(width);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(filesRegion).toBeVisible();
  await expect(lessonRegion).toBeVisible();
  await expect(environmentRegion).toBeVisible();
  expect(await scrollWidthOf(page), "scrollWidth at 1280x800").toBe(1280);
});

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

test("the tab trigger, the tab panel and a tool draw the global focus ring (E-ring)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(practicePath(practiceLesson));
  const lessonRegion = page.getByRole("region", { name: lessonRegionHeading });
  const trigger = lessonRegion.getByRole("tab", { name: taskTabLabel });
  await waitForHydration(trigger, "hydrated before the Tab");
  // The splitter stands right before the lesson region.
  await filesSplitter(page).focus();

  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  const triggerRing = await ringOf(page);
  const triggerColours = await ringColours(page);
  await page.keyboard.press("Tab");
  await expect(lessonRegion.getByRole("tabpanel")).toBeFocused();
  const panelRing = await ringOf(page);
  await focusLastIn(page, "#environment-pane");
  await page.keyboard.press("Tab");
  await expect(runButton(page)).toBeFocused();
  const toolRing = await ringOf(page);

  const ring = { isFocusVisible: true, outlineStyle: "solid", outlineWidth: "2px" };
  // Inset on the strip and its panel, whose edges their region cuts.
  expect(triggerRing, "tab trigger").toEqual({ ...ring, outlineOffset: "-2px" });
  expect(triggerColours.outline, "the ring's colour").toBe(triggerColours.token);
  expect(panelRing, "tab panel").toEqual({ ...ring, outlineOffset: "-2px" });
  expect(toolRing, "tool").toEqual({ ...ring, outlineOffset: "2px" });
});

/** The focused element's outline colour and the --ring token as the browser computes it. */
function ringColours(page: Page): Promise<{ outline: string; token: string }> {
  return page.evaluate(() => {
    const element = document.activeElement ?? document.body;
    const probe = document.createElement("span");
    probe.style.outlineColor = "var(--ring)";
    element.append(probe);
    const token = getComputedStyle(probe).outlineColor;
    probe.remove();
    return { outline: getComputedStyle(element).outlineColor, token };
  });
}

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

// The layout of the practice workspace. jsdom has no layout, so the cascade, the sizes and the pointer rules are
// checked here; nothing is typed into a terminal.

function filesSplitter(page: Page): Locator {
  return page.getByRole("separator", { name: filesSplitterLabel });
}

function bottomSplitter(page: Page): Locator {
  return page.getByRole("separator", { name: bottomSplitterLabel });
}

function bottomPanelTool(page: Page): Locator {
  return page.getByRole("button", { name: bottomPanelToggleLabel, exact: true });
}

type WorkspacePart = "workspace" | "files" | "lesson" | "environment" | "strip";

interface PartBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function workspaceBoxes(page: Page): Promise<Record<WorkspacePart, PartBox>> {
  return page.evaluate(() => {
    const boxOf = (selector: string): PartBox => {
      const element = document.querySelector(selector);
      if (element === null) throw new Error(`no ${selector} on the practice step`);
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    return {
      workspace: boxOf(".workspace"),
      files: boxOf(".workspace-files"),
      lesson: boxOf("#lesson-pane"),
      environment: boxOf("#environment-pane"),
      strip: boxOf(".workspace-tools"),
    };
  });
}

type EdgePair = readonly [what: string, one: number, other: number];

/** From 64rem: the files, then the lesson above the environment, then the strip, edge to edge. */
function sideBySideEdges(boxes: Record<WorkspacePart, PartBox>): EdgePair[] {
  const { workspace, files, lesson, environment, strip } = boxes;
  return [
    ["the files start the workspace", files.left, workspace.left],
    ["the lesson follows the files", lesson.left, files.right],
    ["the environment follows the files", environment.left, files.right],
    ["the strip follows the lesson", strip.left, lesson.right],
    ["the strip follows the environment", strip.left, environment.right],
    ["the strip ends the workspace", strip.right, workspace.right],
    ["the lesson is at the top", lesson.top, workspace.top],
    ["the environment is under the lesson", environment.top, lesson.bottom],
    ["the environment ends at the bottom", environment.bottom, workspace.bottom],
    ["the files take the whole height", files.bottom - files.top, workspace.bottom - workspace.top],
    [
      "the strip takes the whole height",
      strip.bottom - strip.top,
      workspace.bottom - workspace.top,
    ],
  ];
}

/** Below 64rem: the strip, the lesson and the environment under each other at the full width. */
function stackedEdges(boxes: Record<WorkspacePart, PartBox>): EdgePair[] {
  const { workspace, lesson, environment, strip } = boxes;
  return [
    ["the strip is at the top", strip.top, workspace.top],
    ["the lesson is under the strip", lesson.top, strip.bottom],
    ["the environment is under the lesson", environment.top, lesson.bottom],
    ["the environment ends the workspace", environment.bottom, workspace.bottom],
    ...[strip, lesson, environment].flatMap((box): EdgePair[] => [
      ["a part starts at the left edge", box.left, workspace.left],
      ["a part ends at the right edge", box.right, workspace.right],
    ]),
  ];
}

async function expectPlaces(
  page: Page,
  edgesOf: (boxes: Record<WorkspacePart, PartBox>) => EdgePair[],
  what: string,
): Promise<void> {
  // Polled: the page moves the strip in the DOM after the window crossed 64rem.
  await expect
    .poll(
      async () =>
        edgesOf(await workspaceBoxes(page))
          .filter(([, one, other]) => Math.abs(one - other) > 1)
          .map(([edge, one, other]) => `${edge}: ${one} and ${other}`),
      { message: what },
    )
    .toEqual([]);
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

/** W1: the frame fills its panel, the pane does not scroll sideways, and xterm is fitted to the frame. */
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

async function splitValue(splitter: Locator): Promise<number> {
  return Number(await splitter.getAttribute("aria-valuenow"));
}

/** The grip's centre, where a press on the handle lands. */
async function gripCentre(splitter: Locator): Promise<{ x: number; y: number }> {
  const box = await splitter.boundingBox();
  if (box === null) throw new Error("the separator is not laid out");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function pressHandle(
  splitter: Locator,
  { dx = 0, dy = 0 }: { dx?: number; dy?: number } = {},
): Promise<void> {
  const { mouse } = splitter.page();
  const { x, y } = await gripCentre(splitter);
  await mouse.move(x, y);
  await mouse.down();
  if (dx !== 0 || dy !== 0) await mouse.move(x + dx, y + dy);
  await mouse.up();
}

test("E-layout: the regions stand side by side from 64rem and under each other below it, the URL kept (A8, AC18)", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${practicePath(practiceLesson)}?tab=task`);
  const url = page.url();

  await expect(filesSplitter(page)).toHaveAttribute("aria-valuenow", "19");
  await expect(bottomSplitter(page)).toHaveAttribute("aria-valuenow", "35");
  await waitForHydration(filesSplitter(page), "hydrated before the splitter click");
  for (const width of [1280, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    await expectPlaces(page, sideBySideEdges, `places at ${width}x800`);
    // The top bar is 52 px (3.25rem) high and `main` takes the rest, so the page itself does not scroll.
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight),
      `scrollHeight at ${width}x800`,
    ).toBe(800);
    const mainBox = await page.getByRole("main").boundingBox();
    expect(Math.abs((mainBox?.height ?? 0) - 748), `main at ${width}x800`).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await pressHandle(filesSplitter(page));
  await pressHandle(bottomSplitter(page));
  await page.getByRole("button", { name: actionsMenuLabel }).click();
  await page.keyboard.press("Escape");
  expect(page.url(), "URL after two splitter clicks and the menu").toBe(url);

  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await testInfo.attach(`lesson-1280-${theme}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
  await setTheme(page, "light");

  for (const { width, height } of [
    { width: 1023, height: 800 },
    { width: 375, height: 800 },
    { width: 320, height: 256 },
  ]) {
    const at = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await expect(page.locator(".workspace-files"), `files at ${at}`).toBeHidden();
    await expect(filesSplitter(page), `files splitter at ${at}`).toBeHidden();
    await expect(bottomSplitter(page), `bottom splitter at ${at}`).toBeHidden();
    await expectPlaces(page, stackedEdges, `places at ${at}`);
    await expectNoHorizontalScroll(page, at);
    expect(page.url(), `URL at ${at}`).toBe(url);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await testInfo.attach(`lesson-375-${theme}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  }

  // 30rem and less: the regions keep their height and the page scrolls instead.
  await page.setViewportSize({ width: 1280, height: 400 });
  await expectPlaces(page, sideBySideEdges, "places at 1280x400");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight), {
      message: "a short, wide window scrolls as one document",
    })
    .toBeGreaterThan(400);
});

test("E-layout cascade: the unlayered layout rules beat utilities, the hidden panel is out of reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(bottomPanelTool(page), "hydrated before the bottom panel is hidden");
  await bottomPanelTool(page).click();
  await expect(page.locator("#environment-pane")).toBeHidden();

  await expect(bottomSplitter(page)).toBeHidden();
  await focusLastIn(page, "#lesson-pane");
  await page.keyboard.press("Tab");
  const landing = await page.evaluate(() => ({
    isSeparator: document.activeElement?.getAttribute("role") === "separator",
    isInEnvironment: document.getElementById("environment-pane")?.contains(document.activeElement),
  }));
  expect(landing, "Tab after the lesson region").toEqual({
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
    document.getElementById("environment-pane")?.append(span);
    return {
      display: handle === null ? null : getComputedStyle(handle).display,
      visibility: getComputedStyle(span).visibility,
    };
  });
  expect(probes, "layer probes").toEqual({ display: "none", visibility: "hidden" });
});

test("E-layout frame: the terminal's last row is inside its panel at 1280x500", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto(practicePath(practiceLesson));

  await expect
    .poll(() => isLastRowInsidePanel(page), { message: "the last row at 1280x500" })
    .toBe(true);
});

test("E-layout sizing: the terminal fits its frame at every size, narrows and shrinks (W1, W2, H1)", async ({
  page,
}) => {
  await page.goto(practicePath(practiceLesson));
  // The terminal's tab is not selected: a terminal nobody has opened yet has its full size too.
  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 1280, height: 400 },
    { width: 375, height: 400 },
    { width: 320, height: 200 },
  ]) {
    await page.setViewportSize({ width, height });
    await expectFitted(page, `W1 at ${width}x${height}`);
    await page.reload();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await expectFitted(page, "W1 before W2");
  // getBoundingClientRect lays out at once, while the panel's ResizeObserver runs only at the next rendering
  // update, so this reads the frame before xterm is refitted. 70 % is past the files splitter's 40 %, so the terminal
  // gets narrower here than the learner can make it.
  const narrowed = await page.evaluate(() => {
    document.querySelector<HTMLElement>(".workspace")?.style.setProperty("--tree-share", "70%");
    const frame = document.querySelector<HTMLElement>("[data-terminal-frame]");
    const panel = frame?.parentElement;
    const environment = document.getElementById("environment-pane");
    if (!frame || !panel || !environment) throw new Error("no terminal frame");
    return {
      isFrameInPanel:
        Math.abs(frame.getBoundingClientRect().width - panel.getBoundingClientRect().width) <= 1,
      isPaneUnscrolled: environment.scrollWidth === environment.clientWidth,
    };
  });
  expect(narrowed, "W2 before the refit").toEqual({ isFrameInPanel: true, isPaneUnscrolled: true });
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

interface SplitCase {
  name: string;
  splitter: (page: Page) => Locator;
  /** The start value first, then the value of each click. */
  presets: readonly [number, number, number];
  growKey: string;
  min: number;
  max: number;
  /** The mouse move of `px` that grows the share. */
  grow: (px: number) => { dx?: number; dy?: number };
  /** The region's share of the workspace along the splitter's axis, in percent. */
  share: (boxes: Record<WorkspacePart, PartBox>) => number;
}

const SPLIT_CASES: readonly SplitCase[] = [
  {
    name: "the files splitter",
    splitter: filesSplitter,
    presets: [19, 28, 15],
    growKey: "ArrowRight",
    min: 15,
    max: 40,
    grow: (px) => ({ dx: px }),
    share: ({ files, workspace }) =>
      ((files.right - files.left) * 100) / (workspace.right - workspace.left),
  },
  {
    name: "the bottom splitter",
    splitter: bottomSplitter,
    presets: [35, 50, 20],
    growKey: "ArrowUp",
    min: 15,
    max: 75,
    grow: (px) => ({ dy: -px }),
    share: ({ environment, workspace }) =>
      ((environment.bottom - environment.top) * 100) / (workspace.bottom - workspace.top),
  },
];

for (const { name, splitter, presets, growKey, min, max, grow, share } of SPLIT_CASES) {
  test(`E-split: clicks on ${name} cycle the presets, a drag moves it, keys step it (F9.3)`, async ({
    page,
  }) => {
    const [start, second, third] = presets;
    const handle = splitter(page);
    const startOver = async (what: string): Promise<void> => {
      await page.reload();
      await waitForHydration(handle, `hydrated before ${what}`);
    };
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(practicePath(practiceLesson));
    await waitForHydration(handle, "hydrated after the goto");

    for (const expected of [second, third, start]) {
      await pressHandle(handle);
      expect(await splitValue(handle), "click cycle").toBe(expected);
    }
    await startOver("the 3 px press");
    await pressHandle(handle, grow(3));
    expect(await splitValue(handle), "a 3 px press is a click").toBe(second);
    await startOver("the 4 px press");
    await pressHandle(handle, grow(4));
    expect(
      Math.abs((await splitValue(handle)) - start),
      "a 4 px press is a drag, which moves by less than one percent",
    ).toBeLessThanOrEqual(1);
    await startOver("the 100 px drag");
    const shareBefore = share(await workspaceBoxes(page));
    await pressHandle(handle, grow(100));
    const dragged = await splitValue(handle);
    expect(dragged, "a 100 px drag grows the region").toBeGreaterThan(start);
    expect(presets, `a 100 px drag gives no preset (${dragged})`).not.toContain(dragged);
    expect(share(await workspaceBoxes(page)), "the region grew").toBeGreaterThan(shareBefore);
    await pressHandle(handle);
    expect(await splitValue(handle), "a click after a drag").toBe(start);
    await startOver("the double click");
    const { x, y } = await gripCentre(handle);
    await page.mouse.dblclick(x, y);
    expect(
      await splitValue(handle),
      "a double click at one spot cycles once: the second press lands where the handle was",
    ).toBe(second);
    await startOver("the double click on the handle");
    await pressHandle(handle);
    await pressHandle(handle);
    await handle.dispatchEvent("dblclick");
    expect(await splitValue(handle), "a double click on the handle cycles twice, no reset").toBe(
      third,
    );

    await startOver("the keys");
    await handle.focus();
    await page.keyboard.press(growKey);
    expect(await splitValue(handle), growKey).toBe(start + 5);
    await page.keyboard.press("Enter");
    expect(await splitValue(handle), "Enter").toBe(start);
    await expect(handle).toHaveAttribute("aria-valuemin", String(min));
    await expect(handle).toHaveAttribute("aria-valuemax", String(max));
    await page.keyboard.press("Home");
    expect(await splitValue(handle), "Home").toBe(min);
    await page.keyboard.press("End");
    expect(await splitValue(handle), "End").toBe(max);
    expect(
      Math.abs(share(await workspaceBoxes(page)) - max),
      "the region follows the splitter",
    ).toBeLessThanOrEqual(1);
  });
}

test("E-tooltip: hover and keyboard focus open a tool's tip, it is hoverable, Esc closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(practicePath(practiceLesson));
  const tip = page.getByRole("tooltip");
  const tool = page.getByRole("button", { name: filesToggleLabel, exact: true });
  await waitForHydration(tool, "hydrated before the hover");

  await tool.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(filesToggleLabel);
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
  // The strip follows the environment and is one Tab stop, its first tool; the arrow goes to the next one.
  await focusLastIn(page, "#environment-pane");
  await page.keyboard.press("Tab");
  await expect(runButton(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(tool).toBeFocused();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(filesToggleLabel);
});

test("E-f6-handle: from a splitter F6 goes to the region after it, Shift+F6 to the one before", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(practicePath(practiceLesson));
  await waitForHydration(page.getByRole("link", { name: brandName }), "hydrated before F6");

  for (const { splitter, before, after } of [
    { splitter: filesSplitter(page), before: filesHeading, after: lessonRegionHeading },
    {
      splitter: bottomSplitter(page),
      before: lessonRegionHeading,
      after: environmentRegionHeading,
    },
  ]) {
    await splitter.focus();
    await page.keyboard.press("F6");
    expect(await focusedRegionName(page), "F6 from the splitter").toBe(after);
    await splitter.focus();
    await page.keyboard.press("Shift+F6");
    expect(await focusedRegionName(page), "Shift+F6 from the splitter").toBe(before);
  }
});

// AC13 on load: the load states of the first lesson with the environment as it comes up. The states of
// a run are in check-run.spec.ts (#420): a run going, its result lost, and after a failing run.
test("E-ac13: a focused run button is the element at its centre, in view, at every size", async ({
  page,
}) => {
  for (const size of AC13_SIZES) {
    await page.setViewportSize(size);
    await page.goto(practicePath(practiceLesson));
    await waitForHydration(runButton(page), `hydrated at ${size.width}x${size.height}`);

    await expectRunButtonHit(page, size, "on load");
  }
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
  live: ["assertive", "polite", "polite", "polite"],
  isUnhidden: [true, true, true, true],
  lessonPaneHidden: "true",
  liveDescendants: [0, 0, 0, 0],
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

/** The notification containers, the environment and the check status: what a modal leaves announced (ia.md R2). */
function liveContainers(page: Page, texts: [string, string]): Promise<LiveContainers> {
  return page.evaluate((notices) => {
    const containers = [
      document.querySelector('[data-notifications] > [role="alert"]'),
      document.querySelector('[data-notifications] > [role="status"]'),
      document.querySelector("#env-status"),
      document.querySelector("#check-status"),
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
