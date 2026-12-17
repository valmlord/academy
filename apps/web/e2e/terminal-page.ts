import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  actionsMenuLabel,
  environmentPaneTabLabel,
  environmentRegionHeading,
  paneSwitchLabel,
  resetDialogTitle,
  resetWorkspaceLabel,
} from "../lib/copy";
import { lessonPath } from "../lib/routes";
import { TERMINAL_SOCKET_PATH } from "../lib/terminal/protocol";
import { type RepoLesson, repoLessons } from "./course";
import { runningStatusPattern } from "./running-status";

// Shared by the specs that drive a lesson's terminal (#32 design 10.5). Not a spec file itself, so neither
// Playwright project matches it.

/** A start creates the workspace container; the service's own PUT timeout is 120 s (ADR-0010). */
export const ENVIRONMENT_START_TIMEOUT_MS = 120_000;

export interface TerminalLessons {
  /** The last lesson: terminal.spec.ts and service-down.spec.ts. */
  terminal: RepoLesson;
  /** The one before it: region-keys.spec.ts, so the two terminal specs never share a session. */
  regionKeys: RepoLesson;
  /** The one before that: environment-actions.spec.ts, whose restart and reset touch no other spec's workspace. */
  environmentActions: RepoLesson;
  /** The fourth from the end: volume-recreated.spec.ts, which removes that lesson's workspace container and volume. */
  volumeRecreated: RepoLesson;
  /**
   * check-run.spec.ts, which leaves its command check passed where the workspace has python3; the lesson stays in
   * progress while its quiz is open. Chosen by id: its starter fails and its answer is one small file.
   */
  checkRun: RepoLesson;
}

const CHECK_RUN_LESSON_ID = "intro-cost-economics";

export async function terminalLessons(): Promise<TerminalLessons> {
  const lessons = await repoLessons();
  const terminal = lessons.at(-1);
  const regionKeys = lessons.at(-2);
  const environmentActions = lessons.at(-3);
  const volumeRecreated = lessons.at(-4);
  const checkRun = lessons.find((lesson) => lesson.view.id === CHECK_RUN_LESSON_ID);
  if (
    terminal === undefined ||
    regionKeys === undefined ||
    environmentActions === undefined ||
    volumeRecreated === undefined ||
    checkRun === undefined
  ) {
    throw new Error(
      `the terminal specs need at least four visible lessons and the lesson ${CHECK_RUN_LESSON_ID}`,
    );
  }
  const ids = new Set([
    terminal.view.id,
    regionKeys.view.id,
    environmentActions.view.id,
    volumeRecreated.view.id,
    checkRun.view.id,
  ]);
  if (ids.size !== 5) {
    throw new Error("the terminal specs need five different lessons");
  }
  return { terminal, regionKeys, environmentActions, volumeRecreated, checkRun };
}

export function pathOf(lesson: RepoLesson): string {
  return lessonPath(lesson.view.courseId, lesson.view.id);
}

export function environmentRegion(page: Page): Locator {
  return page.getByRole("region", { name: environmentRegionHeading });
}

export function environmentStatus(page: Page): Locator {
  return environmentRegion(page).getByRole("status");
}

/** True for the service's `attached` text frame (ADR-0011 item 6). */
export function isAttachedFrame(payload: string | Buffer): boolean {
  if (typeof payload !== "string") return false;
  try {
    const frame: unknown = JSON.parse(payload);
    return typeof frame === "object" && frame !== null && Reflect.get(frame, "t") === "attached";
  } catch {
    return false;
  }
}

const attaches = new WeakMap<Page, { count: number }>();

/**
 * Counts the `attached` frames the page's terminal sockets receive; call it before the page opens a socket. The
 * running status alone does not tell attached from connecting (both read the same, design 3.6), and keys typed
 * before `attached` are dropped (3.6.1 row 32).
 */
export function trackAttaches(page: Page): void {
  if (attaches.has(page)) return;
  const state = { count: 0 };
  attaches.set(page, state);
  page.on("websocket", (socket) => {
    if (!socket.url().includes(TERMINAL_SOCKET_PATH)) return;
    socket.on("framereceived", ({ payload }) => {
      if (isAttachedFrame(payload)) state.count += 1;
    });
  });
}

export function attachCount(page: Page): number {
  return attaches.get(page)?.count ?? 0;
}

/** Waits until the page's terminal attached more often than `since` times. */
export async function waitForAttach(page: Page, since: number): Promise<void> {
  await expect
    .poll(() => attachCount(page), {
      message: "the terminal socket is attached",
      timeout: ENVIRONMENT_START_TIMEOUT_MS,
    })
    .toBeGreaterThan(since);
}

/** The visible terminal rows as text, non-breaking spaces as spaces, trailing blanks dropped. */
export async function terminalRows(page: Page): Promise<string[]> {
  const rows = await page.locator(".xterm-rows > div").allTextContents();
  return rows.map((row) => row.replace(/\u00a0/g, " ").trimEnd());
}

export async function countRows(page: Page, text: string): Promise<number> {
  return (await terminalRows(page)).filter((row) => row === text).length;
}

/**
 * Waits for the running status and the shell's first output: binary output is written only once the socket is
 * attached, so a non-empty row means typed keys are sent rather than dropped (design 3.6.1 row 32).
 */
export async function waitForShell(page: Page): Promise<void> {
  await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
  await expect
    .poll(async () => (await terminalRows(page)).some((row) => row.trim() !== ""), {
      message: "the shell printed its prompt",
      timeout: 30_000,
    })
    .toBe(true);
}

/** Focuses the terminal by a click (it never focuses itself) and types a line followed by Enter. */
export async function runInTerminal(page: Page, line: string): Promise<void> {
  await page.locator(".xterm-screen").click();
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
}

/** Runs a line and waits until one more row reads exactly `output` than before. */
export async function expectOutputRow(page: Page, line: string, output: string): Promise<void> {
  const before = await countRows(page, output);
  await runInTerminal(page, line);
  await expect
    .poll(() => countRows(page, output), { message: `a row reading exactly ${output}` })
    .toBe(before + 1);
}

export function actionsTrigger(page: Page): Locator {
  return page.getByRole("button", { name: actionsMenuLabel });
}

export async function openResetDialog(page: Page): Promise<Locator> {
  await actionsTrigger(page).click();
  await page.getByRole("menuitem", { name: resetWorkspaceLabel }).click();
  const dialog = page.getByRole("alertdialog", { name: resetDialogTitle });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The dialog's own buttons: "Сбросить" is also a part of the menu item's name. */
export function dialogButton(dialog: Locator, name: string): Locator {
  return dialog.getByRole("button", { name, exact: true });
}

/** Waits until `<html>` carries the applied theme. */
export async function expectTheme(page: Page, colorScheme: "light" | "dark"): Promise<void> {
  if (colorScheme === "dark") {
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  } else {
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  }
}

/** One screenshot per theme at the current viewport, each taken once `<html>` carries the applied theme. */
async function screenshotThemes(
  page: Page,
  directory: string,
  prefix: string,
  width: number,
): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await expectTheme(page, colorScheme);
    await page.screenshot({ path: join(directory, `${prefix}-${width}-${colorScheme}.png`) });
  }
}

/**
 * Expects the page at the 1280-wide default viewport. Writes `<prefix>-<width>-<theme>.png` at 1280 and at 375 (with
 * the environment pane's tab selected), light and dark, then leaves the page light, without the motion emulation,
 * at 1280x720.
 */
export async function screenshotWidthsAndThemes(
  page: Page,
  directory: string,
  prefix: string,
): Promise<void> {
  mkdirSync(directory, { recursive: true });
  await screenshotThemes(page, directory, prefix, 1280);
  await page.setViewportSize({ width: 375, height: 800 });
  await page
    .getByRole("tablist", { name: paneSwitchLabel })
    .getByRole("tab", { name: environmentPaneTabLabel })
    .click();
  await screenshotThemes(page, directory, prefix, 375);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: null });
  await expectTheme(page, "light");
  await page.setViewportSize({ width: 1280, height: 720 });
}
