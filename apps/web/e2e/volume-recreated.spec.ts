import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { createDb, lessonProgress, users } from "@academy/db";
import { expect, type Locator, type Page, type TestInfo, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { toOklch } from "../lib/computed-colour";
import { resetConfirmLabel, volumeRecreatedNote } from "../lib/copy";
import { type DockerRun, resolveStackWebContainer } from "../lib/stack-web-container";
import {
  checkServiceInstance,
  checkStackTarget,
  removeLessonWorkspace,
} from "../lib/stack-workspace-objects";
import {
  baseURL,
  DESTRUCTIVE_E2E,
  isSwitchOn,
  STACK_COMPOSE_PROJECT,
  STACK_WORKSPACE_INSTANCE,
} from "../playwright.config";
import { credentials, useOwnBucket } from "./fixtures";
import { runningStatusPattern } from "./running-status";
import {
  dialogButton,
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentStatus,
  expectOutputRow,
  expectTheme,
  openResetDialog,
  pathOf,
  screenshotWidthsAndThemes,
  terminalLessons,
  terminalRows,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";

// The lesson page after its working folder was removed (#192). One test: it types into one lesson's terminal so
// its lesson_progress row exists, closes the page, removes that lesson's workspace container and then its volume
// (lib/stack-workspace-objects.ts decides which, and removes nothing unless exactly one of each matches), opens the
// lesson again and expects the running status, then the recreated note, then optionally the agent key note
// (runningStatusPattern). On that page it writes the screenshots at 1280 and 375, light and dark, and the destructive
// button's computed colours in both themes, each as read and converted to oklch, read with the reset dialog open and
// closed with Escape. Runs only with E2E_VOLUME_RECREATED=1; with the switch on, a refused destructive decision or
// lookup fails the test.

test.skip(
  !isSwitchOn("E2E_VOLUME_RECREATED"),
  "removes a lesson's workspace container and volume on a disposable stack: E2E_VOLUME_RECREATED=1, with E2E_COMPOSE_PROJECT and E2E_WORKSPACE_INSTANCE naming that stack",
);
// Up to two workspace starts (the 120 s PUT timeout each) plus the screenshots.
test.setTimeout(300_000);

const { volumeRecreated: lesson } = await terminalLessons();
const path = pathOf(lesson);

const SHOTS_VARIABLE = "E2E_DESIGN_SHOTS_DIR";
const COLOURS_FILE = "app-recreated-destructive-colours.json";

class VolumeRecreatedRefusedError extends Error {
  constructor(reason: string) {
    super(`the destructive e2e decision refused this stack: ${reason}`);
    this.name = "VolumeRecreatedRefusedError";
  }
}

class MissingDatabaseUrlError extends Error {
  constructor() {
    super(
      "DATABASE_URL is not set: V1 reads the user id from lesson_progress (isolated-stack.sh --e2e sets it)",
    );
    this.name = "MissingDatabaseUrlError";
  }
}

class NoProgressRowError extends Error {
  constructor() {
    super(
      `no lesson_progress row of the seeded user for ${lesson.view.courseId}/${lesson.view.id}`,
    );
    this.name = "NoProgressRowError";
  }
}

class RelativeShotsDirError extends Error {
  constructor() {
    super(`${SHOTS_VARIABLE} is not an absolute path`);
    this.name = "RelativeShotsDirError";
  }
}

const execFileAsync = promisify(execFile);
const docker: DockerRun = async (args) => (await execFileAsync("docker", [...args])).stdout;

/** The seeded user's id from this lesson's lesson_progress row, or null without a row. */
async function startedRowUserId(): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url === "") throw new MissingDatabaseUrlError();
  const handle = createDb(url);
  try {
    const rows = await handle.db
      .select({ id: users.id })
      .from(lessonProgress)
      .innerJoin(users, eq(users.id, lessonProgress.userId))
      .where(
        and(
          eq(users.email, credentials().email),
          eq(lessonProgress.courseId, lesson.view.courseId),
          eq(lessonProgress.lessonId, lesson.view.id),
        ),
      );
    return rows[0]?.id ?? null;
  } finally {
    await handle.close();
  }
}

/** E2E_DESIGN_SHOTS_DIR when it is absolute, the project's output otherwise; a relative value throws. */
function shotsRoot(testInfo: TestInfo): string {
  const value = process.env[SHOTS_VARIABLE];
  if (value === undefined) return join(testInfo.project.outputDir, "design");
  if (!isAbsolute(value)) throw new RelativeShotsDirError();
  return value;
}

async function expectRecreatedNote(page: Page): Promise<void> {
  await expect(environmentStatus(page)).toHaveText(runningStatusPattern(volumeRecreatedNote), {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
}

interface ButtonColours {
  color: string;
  backgroundColor: string;
}

interface RecordedColours extends ButtonColours {
  colorOklch: string;
  backgroundColorOklch: string;
}

function withOklch(colours: ButtonColours): RecordedColours {
  return {
    ...colours,
    colorOklch: toOklch(colours.color),
    backgroundColorOklch: toOklch(colours.backgroundColor),
  };
}

/** The button's computed colours in `colorScheme`, read with the motion off and the pointer away from it. */
async function buttonColours(
  page: Page,
  button: Locator,
  colorScheme: "light" | "dark",
): Promise<ButtonColours> {
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
  await expectTheme(page, colorScheme);
  await page.mouse.move(0, 0);
  return button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { color: style.color, backgroundColor: style.backgroundColor };
  });
}

test("V1 a lesson whose working folder was removed opens with the recreated note; shots and destructive colours on that page", async ({
  page,
  context,
}, testInfo) => {
  const lessonShots = join(shotsRoot(testInfo), "lesson");
  if (!DESTRUCTIVE_E2E.isAllowed) throw new VolumeRecreatedRefusedError(DESTRUCTIVE_E2E.reason);
  const stack = { project: STACK_COMPOSE_PROJECT, instance: STACK_WORKSPACE_INSTANCE };
  checkStackTarget(stack);
  await checkServiceInstance(stack, docker);
  await resolveStackWebContainer(
    { hostPort: new URL(baseURL).port, expectedProject: STACK_COMPOSE_PROJECT },
    docker,
  );

  await useOwnBucket(page);
  trackAttaches(page);
  await page.goto(path);
  await waitForAttach(page, 0);
  await waitForShell(page);
  await expectOutputRow(page, "echo recreated-192", "recreated-192");

  await expect
    .poll(startedRowUserId, { message: "lesson_progress after the first input", timeout: 5000 })
    .not.toBeNull();
  const user = await startedRowUserId();
  if (user === null) throw new NoProgressRowError();
  const target = { ...stack, user, course: lesson.view.courseId, lesson: lesson.view.id };

  // Nothing of this test has the lesson open from here until it opens again, so no reconnect and no action of its
  // page can start the workspace between the two removals.
  await page.close();
  await removeLessonWorkspace(target, docker);

  const recreated = await context.newPage();
  await useOwnBucket(recreated);
  trackAttaches(recreated);
  await recreated.goto(path);
  // Never waitForShell here: its whole-text match fails while the note follows the status.
  await expectRecreatedNote(recreated);
  await waitForAttach(recreated, 0);
  await expect
    .poll(async () => (await terminalRows(recreated)).some((row) => row.trim() !== ""), {
      message: "the new shell printed its prompt",
      timeout: 30_000,
    })
    .toBe(true);

  // Taken before any command, so the terminal shows only the fresh prompt (prototype.html:3126-3128).
  await screenshotWidthsAndThemes(recreated, lessonShots, "app-recreated");
  await expectRecreatedNote(recreated);

  const dialog = await openResetDialog(recreated);
  const confirm = dialogButton(dialog, resetConfirmLabel);
  const light = await buttonColours(recreated, confirm, "light");
  const dark = await buttonColours(recreated, confirm, "dark");
  await recreated.emulateMedia({ colorScheme: "light", reducedMotion: null });
  await expectTheme(recreated, "light");
  const raw = { light, dark };
  mkdirSync(lessonShots, { recursive: true });
  const coloursFile = join(lessonShots, COLOURS_FILE);
  // Written before the assertions, so a failed capture is still on disk.
  writeFileSync(coloursFile, `${JSON.stringify(raw, null, 2)}\n`);
  expect(raw.dark).not.toEqual(raw.light);
  const record = { light: withOklch(light), dark: withOklch(dark) };
  writeFileSync(coloursFile, `${JSON.stringify(record, null, 2)}\n`);

  // A confirmed reset would replace the recreated note with the reset note.
  await recreated.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expectRecreatedNote(recreated);
});
