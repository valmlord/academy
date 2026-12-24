import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  actionsMenuLabel,
  environmentRegionHeading,
  environmentTabsLabel,
  resetDialogTitle,
  resetWorkspaceLabel,
  terminalTabLabel,
} from "../lib/copy";
import { hasStep } from "../lib/lesson-steps/steps";
import { lessonStepPath } from "../lib/routes";
import { TERMINAL_SOCKET_PATH } from "../lib/terminal/protocol";
import { type RepoLesson, repoLessons } from "./course";
import { runningStatusPattern } from "./running-status";
import { setTheme } from "./theme";

// Shared by the specs that drive a lesson's terminal (#32 design 10.5). Not a spec file itself, so neither
// Playwright project matches it.

/** A start creates the workspace container; the service's own PUT timeout is 120 s (ADR-0010). */
export const ENVIRONMENT_START_TIMEOUT_MS = 120_000;

export interface TerminalLessons {
  /** The last lesson with practice and no quiz: terminal.spec.ts and service-down.spec.ts. */
  terminal: RepoLesson;
  /** The one before it: region-keys.spec.ts, so the two terminal specs never share a session. */
  regionKeys: RepoLesson;
  /** The one before that: environment-actions.spec.ts, whose restart and reset touch no other spec's workspace. */
  environmentActions: RepoLesson;
  /** The fourth from the end: volume-recreated.spec.ts, which removes that lesson's workspace container and volume. */
  volumeRecreated: RepoLesson;
  /** The fifth from the end: stable-terminal.spec.ts, so no other spec takes its session over. */
  stable: RepoLesson;
  /**
   * check-run.spec.ts, which runs as a fresh user per worker whose quiz it passes first, never as the seeded user;
   * where python3 runs the grader its last test leaves that user's lesson passed. Chosen by id: it is the only lesson
   * with reference answers, its starter fails and its answer is one small file.
   */
  checkRun: RepoLesson;
}

const CHECK_RUN_LESSON_ID = "intro-cost-economics";
/** bug-hunt.spec.ts's lesson, which no other spec that writes to a workspace may share. */
export const BUG_HUNT_LESSON_ID = "intro-context-planning";

/**
 * A lesson with practice and no quiz. The terminal specs run as the seeded user, each on a lesson of its own; keeping
 * them to lessons with no quiz keeps that user's quizzes unsent, which leak.spec.ts needs.
 */
export function isAlwaysOpenPractice(lesson: RepoLesson): boolean {
  return hasStep(lesson.steps, "practice") && !hasStep(lesson.steps, "quiz");
}

export async function terminalLessons(): Promise<TerminalLessons> {
  const lessons = await repoLessons();
  const openPractice = lessons.filter(isAlwaysOpenPractice);
  const terminal = openPractice.at(-1);
  const regionKeys = openPractice.at(-2);
  const environmentActions = openPractice.at(-3);
  const volumeRecreated = openPractice.at(-4);
  const stable = openPractice.at(-5);
  const checkRun = lessons.find((lesson) => lesson.view.id === CHECK_RUN_LESSON_ID);
  if (
    terminal === undefined ||
    regionKeys === undefined ||
    environmentActions === undefined ||
    volumeRecreated === undefined ||
    stable === undefined ||
    checkRun === undefined
  ) {
    throw new Error(
      `the terminal specs need five visible lessons with practice and no quiz, and the lesson ${CHECK_RUN_LESSON_ID}`,
    );
  }
  const ids = new Set([
    terminal.view.id,
    regionKeys.view.id,
    environmentActions.view.id,
    volumeRecreated.view.id,
    stable.view.id,
    checkRun.view.id,
    BUG_HUNT_LESSON_ID,
  ]);
  if (ids.size !== 7) {
    throw new Error(
      `the terminal specs need six different lessons, none of them ${BUG_HUNT_LESSON_ID}`,
    );
  }
  return { terminal, regionKeys, environmentActions, volumeRecreated, stable, checkRun };
}

/**
 * lesson.spec.ts's environment lesson: the first one with practice, no quiz and a counted check that no spec typing
 * into a terminal or running checks uses, so its page shows the task and checks tabs to the seeded user.
 */
export async function firstPracticeLesson(): Promise<RepoLesson> {
  const taken = await terminalLessons();
  const takenIds = new Set([
    ...Object.values(taken).map((lesson) => lesson.view.id),
    BUG_HUNT_LESSON_ID,
  ]);
  const found = (await repoLessons()).find(
    (lesson) =>
      isAlwaysOpenPractice(lesson) && lesson.view.hasCountedCheck && !takenIds.has(lesson.view.id),
  );
  if (found === undefined) {
    throw new Error(
      "the course needs a lesson with practice, no quiz and a counted check that no terminal spec uses",
    );
  }
  return found;
}

/** The practice step: the only step with the environment and the check run. */
export function pathOf(lesson: RepoLesson): string {
  return lessonStepPath(lesson.view.courseId, lesson.view.id, "practice");
}

export function environmentRegion(page: Page): Locator {
  return page.getByRole("region", { name: environmentRegionHeading });
}

export function environmentStatus(page: Page): Locator {
  return page.locator("#env-status");
}

// A press before hydration does nothing, so the tab is pressed until it is selected.
const TAB_SELECT_TIMEOUT_MS = 15_000;

/** Selects a tab of the bottom panel; without a press when it is selected already, so focus stays where it was. */
export async function openBottomTab(page: Page, name: string): Promise<void> {
  const tab = page
    .getByRole("tablist", { name: environmentTabsLabel })
    .getByRole("tab", { name, exact: true });
  await expect(async () => {
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass({ timeout: TAB_SELECT_TIMEOUT_MS });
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

export interface TerminalSize {
  cols: number;
  rows: number;
}

/** The size in a `resize` text frame the page sends, or null for any other frame. */
function resizeFrameSize(payload: string | Buffer): TerminalSize | null {
  if (typeof payload !== "string") return null;
  try {
    const frame: unknown = JSON.parse(payload);
    if (typeof frame !== "object" || frame === null || Reflect.get(frame, "t") !== "resize") {
      return null;
    }
    const cols: unknown = Reflect.get(frame, "cols");
    const rows: unknown = Reflect.get(frame, "rows");
    return typeof cols === "number" && typeof rows === "number" ? { cols, rows } : null;
  } catch {
    // A text frame that is not JSON is not a resize.
    return null;
  }
}

const terminalFrames = new WeakMap<Page, { attachCount: number; resizes: TerminalSize[] }>();

/**
 * Counts the `attached` frames the page's terminal sockets receive and records the `resize` frames they send; call it
 * before the page opens a socket. The running status alone does not tell attached from connecting (both read the
 * same, design 3.6), and keys typed before `attached` are dropped (3.6.1 row 32).
 */
export function trackAttaches(page: Page): void {
  if (terminalFrames.has(page)) return;
  const state: { attachCount: number; resizes: TerminalSize[] } = { attachCount: 0, resizes: [] };
  terminalFrames.set(page, state);
  page.on("websocket", (socket) => {
    if (!socket.url().includes(TERMINAL_SOCKET_PATH)) return;
    socket.on("framereceived", ({ payload }) => {
      if (isAttachedFrame(payload)) state.attachCount += 1;
    });
    socket.on("framesent", ({ payload }) => {
      const size = resizeFrameSize(payload);
      if (size !== null) state.resizes.push(size);
    });
  });
}

export function attachCount(page: Page): number {
  return terminalFrames.get(page)?.attachCount ?? 0;
}

/** The sizes the page's terminal sent to the shell so far, oldest first; empty without `trackAttaches`. */
export function resizeFrames(page: Page): readonly TerminalSize[] {
  return terminalFrames.get(page)?.resizes ?? [];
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

/** Opens the terminal's tab, focuses it by a click (it never focuses itself) and types a line followed by Enter. */
export async function runInTerminal(page: Page, line: string): Promise<void> {
  await openBottomTab(page, terminalTabLabel);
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

/** One screenshot per theme at the current viewport, each taken once `<html>` carries the applied theme. */
async function screenshotThemes(
  page: Page,
  directory: string,
  prefix: string,
  width: number,
): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    // Below 64rem the environment stands under the lesson and may be out of the window.
    await environmentRegion(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(directory, `${prefix}-${width}-${theme}.png`) });
  }
}

/**
 * Expects the page at the 1280-wide default viewport. Opens the terminal's tab and writes
 * `<prefix>-<width>-<theme>.png` at 1280 and at 375 (scrolled to the environment), light and dark, then leaves the page
 * light, without the motion emulation, at 1280x720.
 */
export async function screenshotWidthsAndThemes(
  page: Page,
  directory: string,
  prefix: string,
): Promise<void> {
  mkdirSync(directory, { recursive: true });
  await openBottomTab(page, terminalTabLabel);
  await screenshotThemes(page, directory, prefix, 1280);
  await page.setViewportSize({ width: 375, height: 800 });
  await screenshotThemes(page, directory, prefix, 375);
  await page.emulateMedia({ reducedMotion: null });
  await setTheme(page, "light");
  await page.setViewportSize({ width: 1280, height: 720 });
}
