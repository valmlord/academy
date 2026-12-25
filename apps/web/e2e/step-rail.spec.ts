import { expect, type Locator, type Page, test } from "@playwright/test";
import { brandName, moduleNavigationLabel, stepNextLabel, stepTitle } from "../lib/copy";
import { hasStep, type LessonStep } from "../lib/lesson-steps/steps";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { repoLessons } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { openRailModuleDialog } from "./module-dialog";
import {
  attachCount,
  ENVIRONMENT_START_TIMEOUT_MS,
  expectOutputRow,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";
import { openTheoryDialog } from "./theory-dialog";

// The rail of the step pages (reference-structure.md A764-2), whose controls are in the page twice while CSS draws one
// copy. Each test signs up a fresh user, and the practice step starts a workspace, so it runs only on a disposable
// stack.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });
// A workspace start may take the service's whole PUT timeout.
test.setTimeout(ENVIRONMENT_START_TIMEOUT_MS + 60_000);

const LESSON_ID = "intro-models-effort";
const STEPS: readonly LessonStep[] = ["theory", "quiz", "practice"];
const WIDTHS = [320, 375, 768, 1024, 1280, 1440] as const;
const HEIGHT = 800;

const lesson = (await repoLessons()).find((candidate) => candidate.view.id === LESSON_ID);
if (lesson === undefined || !STEPS.every((step) => hasStep(lesson.steps, step))) {
  throw new Error(`the first course needs a visible lesson ${LESSON_ID} with all three steps`);
}
const { courseId, title } = lesson.view;

async function signUp(page: Page): Promise<void> {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  await createConfirmedUser(page, address);
}

async function openStep(page: Page, step: LessonStep): Promise<void> {
  await page.goto(lessonStepPath(courseId, LESSON_ID, step));
  await expect(page.locator("h1", { hasText: stepTitle(step, title) })).toBeVisible();
}

function repeatedIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll("[id]"), (element) => element.id);
    return ids.filter((id, index) => ids.indexOf(id) !== index);
  });
}

/**
 * The widths at which the document, or the box the drawn rail controls scroll in, scrolls sideways, with how far. That
 * box is the rail from its breakpoint on, which keeps an overflow from the document.
 */
async function sidewaysScrolls(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    const overflows = await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('[data-rail-trigger="module"]')).find(
        (candidate) => candidate.getClientRects().length > 0,
      );
      if (row === undefined) throw new Error("no rail row is drawn");
      const boxes: Element[] = [document.documentElement];
      for (let box = row.parentElement; box !== null; box = box.parentElement) {
        if (["auto", "scroll"].includes(getComputedStyle(box).overflowX)) boxes.push(box);
      }
      return boxes
        .filter((box) => box.scrollWidth > box.clientWidth)
        .map((box) => `${box.tagName.toLowerCase()} ${box.scrollWidth} > ${box.clientWidth}`);
    });
    found.push(...overflows.map((overflow) => `${overflow} at ${width}`));
  }
  return found;
}

// The rail follows main; on the practice step the row in main is a navigation of the same name.
function railRow(page: Page): Locator {
  return page.locator('main + nav [data-rail-trigger="module"]');
}

for (const step of ["theory", "practice"] as const) {
  test(`SR-focus: Esc after the window crossed the rail breakpoint on the ${step} step focuses the module row drawn now`, async ({
    page,
  }) => {
    await signUp(page);
    await page.setViewportSize({ width: 768, height: HEIGHT });
    await openStep(page, step);
    const dialog = await openRailModuleDialog(page);

    await page.setViewportSize({ width: 1280, height: HEIGHT });
    await expect(railRow(page)).toBeVisible();
    await page.keyboard.press("Escape");

    await expect(dialog).toBeHidden();
    await expect(railRow(page)).toBeFocused();
  });
}

test("SR-f6: below the rail breakpoint F6 goes from the top bar to the controls drawn above the workspace", async ({
  page,
}) => {
  await signUp(page);
  await page.setViewportSize({ width: 1024, height: HEIGHT });
  await openStep(page, "practice");
  const brand = page.getByRole("link", { name: brandName });
  await waitForHydration(brand, "practice hydrated before F6");
  await brand.focus();

  await page.keyboard.press("F6");

  await expect(
    page
      .getByRole("main")
      .getByRole("navigation", { name: moduleNavigationLabel })
      .getByRole("link", { name: stepNextLabel, exact: true }),
  ).toBeFocused();
});

for (const step of STEPS) {
  test(`SR-ids: every id of the ${step} step is unique, with each dialog closed and open`, async ({
    page,
  }) => {
    await signUp(page);
    await openStep(page, step);

    expect(await repeatedIds(page), "dialog closed").toEqual([]);
    await openRailModuleDialog(page);
    expect(await repeatedIds(page), "module dialog open").toEqual([]);
    if (step === "theory") return;
    await page.keyboard.press("Escape");
    await openTheoryDialog(page, title);
    expect(await repeatedIds(page), "theory dialog open").toEqual([]);
  });

  test(`SR-width: the ${step} step never scrolls sideways, with "Теория" closed or open`, async ({
    page,
  }) => {
    await signUp(page);
    await openStep(page, step);

    expect(await sidewaysScrolls(page)).toEqual([]);
    if (step === "theory") return;
    await page.setViewportSize({ width: 1280, height: HEIGHT });
    await openTheoryDialog(page, title);
    expect(await sidewaysScrolls(page), "theory dialog open").toEqual([]);
  });
}

test("SR-terminal: the terminal stays attached and takes keys after the theory dialog was open", async ({
  page,
}) => {
  await signUp(page);
  trackAttaches(page);
  await openStep(page, "practice");
  await waitForAttach(page, 0);
  await waitForShell(page);
  const attached = attachCount(page);

  const dialog = await openTheoryDialog(page, title);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await expectOutputRow(page, "echo rail-$((40 + 2))", "rail-42");
  expect(attachCount(page), "no new attach").toBe(attached);
});
