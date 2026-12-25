import { expect, type Page } from "@playwright/test";
import {
  bottomPanelToggleLabel,
  environmentTabsLabel,
  idleWarningMessage,
  lessonTabsLabel,
} from "../lib/copy";
import { IDLE_CLEARED_EVENT, IDLE_WARNING_EVENT } from "../lib/environment/idle";
import { openRailModuleDialog } from "./module-dialog";
import { actionsTrigger, resizeFrames } from "./terminal-page";
import { openTheoryDialog } from "./theory-dialog";

// The rule that the terminal's box changes only when the learner sees it change: each new size reaches the shell and
// counts as activity for the idle stop (ADR-0011 item 8). Not a spec file itself.

/** Wide enough that a scrollbar which comes or goes changes the terminal by a column. */
const SCROLLBAR_WIDTH_PX = 15;

/**
 * Gives the page scrollbars that take space, as on Windows and Linux: headless Chromium draws none unless the spec
 * drops `--hide-scrollbars`, and macOS draws them over the content. The control is a box of its own, so it does not
 * depend on what the page does with its scrollbar.
 */
export async function showScrollbars(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `::-webkit-scrollbar { width: ${SCROLLBAR_WIDTH_PX}px; }`,
  });
  const width = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.cssText = "position: absolute; width: 100px; height: 100px; overflow-y: scroll";
    document.body.append(probe);
    const taken = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return taken;
  });
  expect(width, "control: a scrollbar takes space").toBe(SCROLLBAR_WIDTH_PX);
}

/** Ten times the panel's own delay between a new size and its frame (machine.ts FIT_DEBOUNCE_MS). */
const QUIET_MS = 1_000;
const SETTLE_TIMEOUT_MS = 30_000;

/** Waits until the page sent no terminal size for QUIET_MS. */
export async function waitForQuietTerminal(page: Page): Promise<void> {
  await expect(async () => {
    const before = resizeFrames(page).length;
    await page.waitForTimeout(QUIET_MS);
    expect(resizeFrames(page).length, "no new terminal size for a second").toBe(before);
  }).toPass({ timeout: SETTLE_TIMEOUT_MS });
}

/** Where the check starts: the regions side by side, the rail beside them. */
export const WIDE_SIZE = { width: 1280, height: 800 } as const;
/** Below 64rem the regions stand under each other and the page scrolls. */
const STACKED_SIZE = { width: 1000, height: 800 } as const;
// Inside parseIdleWarningDetail's 1-1439 range and not the stack's default warning of 5 (docker-compose.yml), so a real
// warning never passes for this one.
const WARNING_MINUTES = 7;

async function pressEveryTab(page: Page, tabListName: string): Promise<void> {
  const tabs = page.getByRole("tablist", { name: tabListName, exact: true }).getByRole("tab");
  const count = await tabs.count();
  expect(count, `tabs of ${tabListName}`).toBeGreaterThan(1);
  // Backwards, so the first press leaves the first tab, which is the one selected before the step.
  for (let index = count - 1; index >= 0; index -= 1) {
    await tabs.nth(index).click();
    await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(QUIET_MS);
  }
}

async function pressBottomPanelTool(page: Page, isShownAfter: boolean): Promise<void> {
  const tool = page.getByRole("button", { name: bottomPanelToggleLabel, exact: true });
  await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", String(isShownAfter));
}

async function dispatch(page: Page, event: string, detail: object): Promise<void> {
  await page.evaluate(
    ({ name, value }) => window.dispatchEvent(new CustomEvent(name, { detail: value })),
    { name: event, value: detail },
  );
}

/** How far the page scrolls; 0 when it does not. */
function pageScrollRoom(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
}

/**
 * Hides, shows and covers parts of the practice page and names the steps during which the page sent a terminal size:
 * none may. The narrow size adds two entries of its own, about the page's height. Expects a page of WIDE_SIZE with
 * "Инструкция" and the bottom panel shown and no size sent for a while; leaves the page at STACKED_SIZE with the bottom
 * panel shown.
 */
export async function hidingViolations(page: Page, lessonTitle: string): Promise<string[]> {
  const violations: string[] = [];
  const step = async (name: string, act: () => Promise<void>): Promise<void> => {
    const before = resizeFrames(page).length;
    await act();
    await page.waitForTimeout(QUIET_MS);
    if (resizeFrames(page).length !== before) violations.push(name);
  };
  const warning = page
    .locator('[data-notifications] > [role="status"]')
    .getByText(idleWarningMessage(WARNING_MINUTES));

  await step("bottom-tabs", () => pressEveryTab(page, environmentTabsLabel));
  await step("lesson-tabs", () => pressEveryTab(page, lessonTabsLabel));
  await step("bottom-hide", () => pressBottomPanelTool(page, false));
  await step("bottom-show", () => pressBottomPanelTool(page, true));
  await step("notice", async () => {
    await dispatch(page, IDLE_WARNING_EVENT, { minutes: WARNING_MINUTES });
    await expect(warning, "the idle warning is on the page").toBeVisible();
  });
  await step("notice-gone", async () => {
    await dispatch(page, IDLE_CLEARED_EVENT, { isEnvironmentStopped: false });
    await expect(warning, "the idle warning is gone").toHaveCount(0);
  });
  await step("menu", async () => {
    await actionsTrigger(page).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await page.waitForTimeout(QUIET_MS);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });
  const rowDialogs = {
    "module-dialog": () => openRailModuleDialog(page),
    "theory-dialog": () => openTheoryDialog(page, lessonTitle),
  };
  for (const [name, open] of Object.entries(rowDialogs)) {
    await step(name, async () => {
      const dialog = await open();
      await page.waitForTimeout(QUIET_MS);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    });
  }

  await page.setViewportSize(STACKED_SIZE);
  await waitForQuietTerminal(page);
  if ((await pageScrollRoom(page)) === 0) violations.push("narrow: the page does not scroll");
  await step("narrow-hide", () => pressBottomPanelTool(page, false));
  if ((await pageScrollRoom(page)) !== 0) {
    violations.push("narrow-hide: the hidden panel still adds height to the page");
  }
  await step("narrow-show", () => pressBottomPanelTool(page, true));
  return violations;
}

/** Whether the terminal's last row lies whole inside the terminal's tab panel, so the learner can see it. */
export function isLastRowInsidePanel(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const frame = document.querySelector("[data-terminal-frame]");
    const row = frame?.querySelector(".xterm-rows > div:last-child");
    const panel = frame?.closest('[role="tabpanel"]');
    if (row === null || row === undefined || panel === null || panel === undefined) return false;
    const rowBox = row.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    return rowBox.height > 0 && rowBox.top >= panelBox.top && rowBox.bottom <= panelBox.bottom;
  });
}
