import { setTimeout as sleep } from "node:timers/promises";
import { type CDPSession, expect, type Locator, type Page, test } from "@playwright/test";
import { brandName, homeTitle, learningTitle, myCoursesTitle } from "../lib/copy";
import { catalogPath, lessonStepPath, MY_COURSES_PATH } from "../lib/routes";
import { repoCourse, repoDashboard } from "./course";
import { trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { menuButton, menuDialog, sidebarLink } from "./frame";
import {
  isPrefetchOfPath,
  isRequestForPath,
  PREFETCH_CHECK_TIMEOUT_MS,
  PREFETCH_SETTLE_MS,
  type RequestWatch,
  watchRequests,
} from "./request-watch";

// #646 (ia.md FU30 "Decided by #495"): the links to / send no request for / at all, neither after the
// document load (for the Sheet's link, the load and the Sheet's opening) nor on a hover or a touch. The router cache is
// made stale before the action, because on a fresh cache the links that prefetch sent nothing on a hover or a touch
// either (#449), so only a stale one lets the action's own window go red. The myCoursesTitle link of the same place
// keeps Next's prefetch and is the control: its polls fail the test when a step did nothing (no prefetch pass after
// the load, a clock that did not stale the cache, a hover or touch that never reached the link). The tests never
// navigate to /, so every request for it counts.

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
  trackLoadFailures(page);
});
test.setTimeout(PREFETCH_CHECK_TIMEOUT_MS);

class NoNextLessonError extends Error {
  constructor(courseId: string) {
    super(`the repo course ${courseId} needs a next lesson for the Sheet tests`);
    this.name = "NoNextLessonError";
  }
}

class NoBoundingBoxError extends Error {
  constructor(what: string) {
    super(`${what} has no bounding box to touch`);
    this.name = "NoBoundingBoxError";
  }
}

type Action = "hover" | "touch";

interface HomeLinks {
  /** The link to / under test. */
  home: Locator;
  /** The myCoursesTitle link of the same place, which keeps its prefetch. */
  control: Locator;
}

interface HomeLinkCase {
  id: "header" | "header-learning" | "sidebar" | "sheet" | "sheet-learning";
  what: string;
  /** Loads the page and returns both links. */
  open(page: Page): Promise<HomeLinks>;
}

async function openCatalog(page: Page): Promise<void> {
  await page.goto(catalogPath((await repoCourse()).id));
}

const NARROW = { width: 375, height: 812 };

/** A link to / of the menu Sheet, which opens below 64rem only. */
function sheetCase(id: HomeLinkCase["id"], name: string, key: string): HomeLinkCase {
  return {
    id,
    what: `the Sheet's ${key} link`,
    open: async (page) => {
      const { courseId, next } = await repoDashboard();
      if (next === null) throw new NoNextLessonError(courseId);
      await page.setViewportSize(NARROW);
      await page.goto(lessonStepPath(courseId, next.id, "theory"));
      await waitForHydration(
        menuButton(page),
        "the menu button hydrated before it opens the Sheet",
      );
      await menuButton(page).click();
      const dialog = menuDialog(page);
      await expect(dialog).toBeVisible();
      return {
        home: dialog.getByRole("link", { name, exact: true }),
        control: dialog.getByRole("link", { name: myCoursesTitle, exact: true }),
      };
    },
  };
}

const CASES: HomeLinkCase[] = [
  {
    id: "header",
    what: "the header's brandName link",
    open: async (page) => {
      await openCatalog(page);
      return {
        home: page.getByRole("banner").getByRole("link", { name: brandName, exact: true }),
        control: sidebarLink(page, myCoursesTitle),
      };
    },
  },
  {
    id: "header-learning",
    what: "the header's learningTitle link",
    open: async (page) => {
      await openCatalog(page);
      return {
        home: page.getByRole("banner").getByRole("link", { name: learningTitle, exact: true }),
        control: sidebarLink(page, myCoursesTitle),
      };
    },
  },
  {
    id: "sidebar",
    what: "the sidebar's homeTitle link",
    open: async (page) => {
      await openCatalog(page);
      return { home: sidebarLink(page, homeTitle), control: sidebarLink(page, myCoursesTitle) };
    },
  },
  sheetCase("sheet", homeTitle, "homeTitle"),
  sheetCase("sheet-learning", learningTitle, "learningTitle"),
];

// A touchStart and a touchCancel with no click (#449): it reaches the link's onTouchStart and navigates nowhere.
async function touchWithoutClick(cdp: CDPSession, target: Locator, what: string): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) throw new NoBoundingBoxError(what);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await sleep(PREFETCH_SETTLE_MS);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
}

/** `cdp` is the test's own session; only a touch uses it. */
async function act(cdp: CDPSession | undefined, target: Locator, what: string): Promise<void> {
  if (cdp === undefined) await target.hover();
  else await touchWithoutClick(cdp, target, what);
}

/** Runs the check with a CDP session of its own for a touch, detached at the end. */
async function runPrefetchCheck(page: Page, testCase: HomeLinkCase, action: Action): Promise<void> {
  const cdp = action === "touch" ? await page.context().newCDPSession(page) : undefined;
  try {
    await expectNoRequestForRoot(page, testCase, action, cdp);
  } finally {
    await cdp?.detach();
  }
}

async function expectNoRequestForRoot(
  page: Page,
  testCase: HomeLinkCase,
  action: Action,
  cdp: CDPSession | undefined,
): Promise<void> {
  await page.clock.install();
  const root: RequestWatch = watchRequests(page, isRequestForPath("/"));
  const control: RequestWatch = watchRequests(page, isPrefetchOfPath(MY_COURSES_PATH));
  const { home, control: controlLink } = await testCase.open(page);
  await waitForHydration(home, `${testCase.what} hydrated`);

  await expect
    .poll(control.count, { message: "the load's prefetch pass prefetched the control link" })
    .toBeGreaterThanOrEqual(1);
  await sleep(PREFETCH_SETTLE_MS);
  const afterLoad = root.count();
  const controlBase = control.count();

  // Past Next's 5 min stale time (#334 S4, #449 "stale").
  await page.clock.fastForward("06:00");
  await act(cdp, home, testCase.what);
  await sleep(PREFETCH_SETTLE_MS);
  await act(cdp, controlLink, "the control link");
  await expect
    .poll(control.count, { message: `the ${action} on the stale control link prefetched it` })
    .toBeGreaterThan(controlBase);
  await sleep(PREFETCH_SETTLE_MS);

  const afterAction = root.count() - afterLoad;
  console.log(
    `#646 PF-${testCase.id}-${action}: requests for / after load=${afterLoad} after ${action}=${afterAction}; control prefetches after load=${controlBase} after ${action}=${control.count() - controlBase}`,
  );
  expect({ afterLoad, afterAction }, root.lines().join("\n")).toEqual({
    afterLoad: 0,
    afterAction: 0,
  });
}

function title(testCase: HomeLinkCase, action: Action): string {
  return `PF-${testCase.id}-${action} ${testCase.what} sends no request for / after the document load or on a ${action} with a stale router cache (#646)`;
}

for (const testCase of CASES) {
  test(title(testCase, "hover"), async ({ page }) => {
    await runPrefetchCheck(page, testCase, "hover");
  });
}

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  for (const testCase of CASES) {
    test(title(testCase, "touch"), async ({ page }) => {
      await runPrefetchCheck(page, testCase, "touch");
    });
  }
});
