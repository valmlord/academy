import { join } from "node:path";
import { sessions } from "@academy/db";
import {
  expect,
  type Locator,
  type Page,
  type Request as PageRequest,
  type Response as PageResponse,
  type Route,
  type TestInfo,
  test,
} from "@playwright/test";
import { eq } from "drizzle-orm";
import {
  cancelLabel,
  environmentPaneTabLabel,
  environmentStartingStatus,
  environmentStoppedStatus,
  paneSwitchLabel,
  resetConfirmLabel,
  resetWorkspaceLabel,
  restartEnvironmentLabel,
  screenReaderModeLabel,
  sessionExpiredMessage,
  signInAgainFirstReason,
  signInAgainLabel,
  workspaceResetNote,
} from "../lib/copy";
import { SCREEN_READER_MODE_KEY } from "../lib/environment/screen-reader-mode";
import { TERMINAL_SOCKET_PATH } from "../lib/terminal/protocol";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { ACTION_TIMEOUT_MS } from "./check-run-page";
import { credentials, SESSION_COOKIE, signInByApi, useOwnBucket, withDatabase } from "./fixtures";
import { QueryFailedError } from "./query-error";
import { escapeRegExp, runningStatusPattern } from "./running-status";
import {
  actionsTrigger,
  attachCount,
  countRows,
  dialogButton,
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentStatus,
  expectOutputRow,
  openResetDialog,
  pathOf,
  runInTerminal,
  screenshotWidthsAndThemes,
  terminalLessons,
  terminalRows,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";

// Restart, reset, the reset dialog in a small viewport and the remembered screen reader mode end to end (#106
// design 7.4). The spec restarts and resets a working folder of the signed-in user, so it runs only on a
// disposable stack (isolated-stack.sh --e2e, CI) and skips anywhere else with the reason (design 2.8). The
// tests share one lesson's workspace, so they run in order, and each one creates the files it reads.
// The isolated stack's shell is busybox: matches are whole rendered rows or the bare error text, never a tool's
// message prefix, and never the raw socket stream, whose colour codes xterm renders away.
// E-keep-restart holds the restart's server action in the browser and checks that the connection is kept through
// it (#570, AC119).
// E-revoked-restart signs the seeded user in again in a context of its own, deletes that session's row and presses
// restart: the answer must set no cookie and the page must stay (#649).
// E-keep-401-restart clears the cookies, holds the restart's server action and checks that its 401 keeps the
// socket and the shell and locks the actions (#674, AC117, AC119).

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.describe.configure({ mode: "serial" });
// Each test may wait for a workspace start (the 120 s PUT timeout) on top of a stop or a delete.
test.setTimeout(240_000);

const { environmentActions: lesson } = await terminalLessons();
const path = pathOf(lesson);

const NO_SUCH_FILE = "No such file or directory";
const STATUS_TEXTS_KEY = "__e2eEnvironmentStatusTexts";

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
});

async function openLesson(page: Page): Promise<void> {
  trackAttaches(page);
  await page.goto(path);
  await waitForAttach(page, 0);
  await waitForShell(page);
}

/** Records every text the environment status takes from now on, read back by `recordedStatusTexts`. */
async function recordStatusTexts(page: Page): Promise<void> {
  await page.evaluate((key) => {
    const texts: string[] = [];
    Reflect.set(window, key, texts);
    const pane = document.getElementById("environment-pane");
    if (pane === null) throw new Error("no environment pane");
    new MutationObserver(() => {
      texts.push(pane.querySelector('[role="status"]')?.textContent ?? "");
    }).observe(pane, { childList: true, characterData: true, subtree: true });
  }, STATUS_TEXTS_KEY);
}

async function recordedStatusTexts(page: Page): Promise<string[]> {
  const texts = await page.evaluate((key): unknown => Reflect.get(window, key), STATUS_TEXTS_KEY);
  if (!Array.isArray(texts)) throw new Error("the status texts were not recorded");
  return texts.filter((text): text is string => typeof text === "string");
}

// How many times the busybox and coreutils error text shows on the screen. xterm wraps a long line into several
// rows with no separator, and at 1280 beside the rail the terminal is about 50 columns, so a line such as
// coreutils' "ls: cannot access '...': No such file or directory" can be split across rows, also at a space that
// terminalRows trims. The rows are joined and every whitespace dropped from both sides, so the count holds however
// the line wraps.
async function noSuchFileCount(page: Page): Promise<number> {
  const screen = (await terminalRows(page)).join("").replace(/\s/g, "");
  return screen.split(NO_SUCH_FILE.replace(/\s/g, "")).length - 1;
}

test("E-restart: the environment restarts without a stopped state and keeps the files", async ({
  page,
}) => {
  await openLesson(page);
  await runInTerminal(page, "echo keep > keep-106.txt");
  await expectOutputRow(page, "cat keep-106.txt", "keep");
  await recordStatusTexts(page);
  const attached = attachCount(page);

  await actionsTrigger(page).click();
  await page.getByRole("menuitem", { name: restartEnvironmentLabel }).click();
  await waitForAttach(page, attached);
  await waitForShell(page);

  const texts = await recordedStatusTexts(page);
  expect(
    texts.some((text) => text.includes(environmentStoppedStatus)),
    "never stopped",
  ).toBe(false);
  expect(
    texts.some((text) => text.startsWith(environmentStartingStatus)),
    "starting",
  ).toBe(true);
  await expectOutputRow(page, "cat keep-106.txt", "keep");
});

test("E-reset-cancel: Cancel keeps the folder, F6 stays in the dialog, Esc ends on Действия", async ({
  page,
}) => {
  await openLesson(page);
  await runInTerminal(page, "echo stay > stay-106.txt");

  const dialog = await openResetDialog(page);
  const cancel = dialogButton(dialog, cancelLabel);
  await expect(cancel).toBeFocused();
  await page.keyboard.press("F6");
  await expect(cancel, "F6 inside the dialog").toBeFocused();
  await page.keyboard.press("Escape");

  await expect(dialog).toBeHidden();
  await expect(actionsTrigger(page)).toBeFocused();
  await expectOutputRow(page, "cat stay-106.txt", "stay");
});

test("E-reset: the folder goes back to the lesson's files and the note says so", async ({
  page,
}, testInfo: TestInfo) => {
  await openLesson(page);
  await runInTerminal(page, "echo gone > reset-106.txt");
  // The file exists before the reset, so its absence afterwards is the reset's doing.
  await expectOutputRow(page, "ls reset-106.txt", "reset-106.txt");
  const attached = attachCount(page);

  const dialog = await openResetDialog(page);
  await dialogButton(dialog, resetConfirmLabel).click();

  // Never waitForShell here: its whole-text match fails while the note follows the status.
  await expect(environmentStatus(page)).toHaveText(runningStatusPattern(workspaceResetNote), {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
  await expect(actionsTrigger(page)).toBeFocused();
  await waitForAttach(page, attached);
  await expect
    .poll(async () => (await terminalRows(page)).some((row) => row.trim() !== ""), {
      message: "the new shell printed its prompt",
      timeout: 30_000,
    })
    .toBe(true);
  // The reset-done state at 1280 and 375, light and dark (F11.4). Taken before the ls below, so the terminal
  // shows only the fresh prompt (prototype.html:3126-3128).
  await screenshotWidthsAndThemes(
    page,
    join(testInfo.project.outputDir, "design", "lesson"),
    "app",
  );
  const before = await noSuchFileCount(page);
  await runInTerminal(page, "ls reset-106.txt");
  await expect
    .poll(() => noSuchFileCount(page), { message: "ls reports no such file" })
    .toBe(before + 1);
  expect(await countRows(page, "reset-106.txt"), "the name is not listed").toBe(0);
});

test("E-dialog-small: at 320x200 the dialog's buttons are inside it and on screen", async ({
  page,
}) => {
  await openLesson(page);
  await page.setViewportSize({ width: 320, height: 200 });
  await page
    .getByRole("tablist", { name: paneSwitchLabel })
    .getByRole("tab", { name: environmentPaneTabLabel })
    .click();

  const dialog = await openResetDialog(page);
  const isInside = async (button: Locator): Promise<boolean> => {
    const box = await button.boundingBox();
    const frame = await dialog.boundingBox();
    if (box === null || frame === null) return false;
    const isInDialog =
      box.x >= frame.x &&
      box.y >= frame.y &&
      box.x + box.width <= frame.x + frame.width &&
      box.y + box.height <= frame.y + frame.height;
    const isOnScreen =
      box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 200;
    return isInDialog && isOnScreen;
  };
  const cancel = dialogButton(dialog, cancelLabel);
  await expect(cancel).toBeFocused();
  await expect.poll(() => isInside(cancel), { message: "Отмена in view" }).toBe(true);
  await page.keyboard.press("Tab");
  const confirm = dialogButton(dialog, resetConfirmLabel);
  await expect(confirm).toBeFocused();
  await expect.poll(() => isInside(confirm), { message: "Сбросить in view" }).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("E-sr-mode: the screen reader mode turns on, is remembered across a reload, and turns off", async ({
  page,
}) => {
  await openLesson(page);
  const accessibility = page.locator(".xterm .xterm-accessibility");
  const stored = (): Promise<string | null> =>
    page.evaluate((key) => window.localStorage.getItem(key), SCREEN_READER_MODE_KEY);

  await actionsTrigger(page).click();
  await page.getByRole("menuitemcheckbox", { name: screenReaderModeLabel }).click();
  await expect(accessibility).toHaveCount(1);
  expect(await stored()).toBe("on");

  await page.reload();
  await waitForShell(page);
  await expect(accessibility, "remembered after a reload").toHaveCount(1);

  await actionsTrigger(page).click();
  await page.getByRole("menuitemcheckbox", { name: screenReaderModeLabel }).click();
  await expect(accessibility).toHaveCount(0);
  expect(await stored()).toBe("off");
});

const SOCKETS_KEY = "__e2eTerminalSockets";
const MARKED_SOCKET_KEY = "__e2eMarkedTerminalSocket";
const PANEL_RECORDS_KEY = "__e2ePanelRecords";
/** AC119: the restart held 3 s by the fixture. */
const HOLD_MS = 3_000;
/** `WebSocket.OPEN`: the `readyState` the socket open at the press must still have during the hold. */
const WEBSOCKET_OPEN = 1;

/**
 * Records every terminal socket the page opens. Installed before the lesson opens; it works because the panel reads
 * the global `WebSocket` when its effect opens a socket, not at import.
 */
async function recordTerminalSockets(page: Page): Promise<void> {
  await page.addInitScript(
    ({ key, socketPath }) => {
      const sockets: WebSocket[] = [];
      Reflect.set(window, key, sockets);
      const NativeWebSocket = window.WebSocket;
      class RecordingWebSocket extends NativeWebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          if (String(url).includes(socketPath)) sockets.push(this);
        }
      }
      window.WebSocket = RecordingWebSocket;
    },
    { key: SOCKETS_KEY, socketPath: TERMINAL_SOCKET_PATH },
  );
}

/** Marks the last terminal socket opened so far and returns how many were opened. */
async function markLastSocket(page: Page): Promise<number> {
  return page.evaluate(
    ({ key, markedKey }) => {
      const sockets: unknown = Reflect.get(window, key);
      if (!Array.isArray(sockets) || sockets.length === 0)
        throw new Error("no terminal socket was recorded");
      Reflect.set(window, markedKey, sockets.at(-1));
      return sockets.length;
    },
    { key: SOCKETS_KEY, markedKey: MARKED_SOCKET_KEY },
  );
}

interface KeptSocket {
  count: number;
  isMarkedLast: boolean;
  readyState: number;
}

async function keptSocket(page: Page): Promise<KeptSocket> {
  return page.evaluate(
    ({ key, markedKey }) => {
      const sockets: unknown = Reflect.get(window, key);
      const marked: unknown = Reflect.get(window, markedKey);
      if (!Array.isArray(sockets) || !(marked instanceof WebSocket))
        throw new Error("the marked terminal socket was not recorded");
      return {
        count: sockets.length,
        isMarkedLast: sockets.at(-1) === marked,
        readyState: marked.readyState,
      };
    },
    { key: SOCKETS_KEY, markedKey: MARKED_SOCKET_KEY },
  );
}

/** The tab panel's `aria-busy` and the frame's `data-connection`, as the panel set them. */
interface PanelRecord {
  busy: string | null;
  connection: string | null;
  isAfterRelease: boolean;
}

/** Records the busy state and the frame mark now and at every change, read back by `panelRecords`. */
async function recordPanelBusy(page: Page): Promise<void> {
  await page.evaluate((key) => {
    const panel = document.querySelector('#environment-pane [role="tabpanel"]');
    const frame = document.querySelector("[data-terminal-frame]");
    if (panel === null || frame === null) throw new Error("no terminal tab panel or frame");
    const records: unknown[] = [];
    const state = { records, isAfterRelease: false };
    Reflect.set(window, key, state);
    const record = (): void => {
      records.push({
        busy: panel.getAttribute("aria-busy"),
        connection: frame.getAttribute("data-connection"),
        isAfterRelease: state.isAfterRelease,
      });
    };
    record();
    const observer = new MutationObserver(record);
    observer.observe(panel, { attributes: true, attributeFilter: ["aria-busy"] });
    observer.observe(frame, { attributes: true, attributeFilter: ["data-connection"] });
  }, PANEL_RECORDS_KEY);
}

/** From now on the panel records count as after the release. */
async function markRelease(page: Page): Promise<void> {
  await page.evaluate((key) => {
    const state: unknown = Reflect.get(window, key);
    if (typeof state !== "object" || state === null) throw new Error("the panel was not recorded");
    Reflect.set(state, "isAfterRelease", true);
  }, PANEL_RECORDS_KEY);
}

function isPanelRecord(value: unknown): value is PanelRecord {
  if (typeof value !== "object" || value === null) return false;
  const busy: unknown = Reflect.get(value, "busy");
  const connection: unknown = Reflect.get(value, "connection");
  return (
    (busy === null || typeof busy === "string") &&
    (connection === null || typeof connection === "string") &&
    typeof Reflect.get(value, "isAfterRelease") === "boolean"
  );
}

async function panelRecords(page: Page): Promise<PanelRecord[]> {
  const records = await page.evaluate((key): unknown => {
    const state: unknown = Reflect.get(window, key);
    return typeof state === "object" && state !== null ? Reflect.get(state, "records") : null;
  }, PANEL_RECORDS_KEY);
  if (!Array.isArray(records)) throw new Error("the panel was not recorded");
  return records.filter(isPanelRecord);
}

interface ActionHold {
  /** Holds the next server action the page posts, and only that one. */
  arm(): void;
  held: Route[];
  release(): Promise<void>;
}

/**
 * Only the first action after `arm()` is held: the idle read and the agent key read must not wait behind the
 * test's hold. Every other request falls back, so `useOwnBucket` still applies. `release()` never unroutes:
 * `page.unroute` hands a held route on, and a `continue()` after it throws "Route is already handled!".
 */
async function holdServerActions(page: Page): Promise<ActionHold> {
  const held: Route[] = [];
  let isArmed = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (isArmed && request.method() === "POST" && request.headers()["next-action"] !== undefined) {
      isArmed = false;
      held.push(route);
      return;
    }
    await route.fallback();
  });
  return {
    arm: () => {
      isArmed = true;
    },
    held,
    release: async () => {
      isArmed = false;
      // Settled, not awaited one by one: a route whose page is gone can no longer be continued.
      await Promise.allSettled(held.splice(0).map((route) => route.continue()));
    },
  };
}

test("E-keep-restart: the restart answered running keeps the panel usable while pending, then opens a new session (AC119)", async ({
  page,
}) => {
  await recordTerminalSockets(page);
  await openLesson(page);
  await runInTerminal(page, "export MARK570=old");
  await expectOutputRow(page, 'echo "mark:$MARK570"', "mark:old");
  await recordStatusTexts(page);
  await recordPanelBusy(page);
  const marked = await markLastSocket(page);
  const attached = attachCount(page);
  const hold = await holdServerActions(page);

  try {
    await actionsTrigger(page).click();
    // Armed after the menu opened and right before the click, so the held action is the restart's.
    hold.arm();
    await page.getByRole("menuitem", { name: restartEnvironmentLabel }).click();
    await expect
      .poll(() => hold.held.length, {
        message: "E-keep-restart arrange: the restart's server action was not held",
      })
      .toBe(1);
    const heldAt = Date.now();

    const kept = await keptSocket(page);
    expect(kept.readyState, "E-keep-restart hold: the socket open at the press was closed").toBe(
      WEBSOCKET_OPEN,
    );
    expect(
      kept.isMarkedLast,
      "E-keep-restart hold: a new terminal socket opened during the hold",
    ).toBe(true);
    expect(attachCount(page), "E-keep-restart hold: the terminal attached again").toBe(attached);
    // A456-3: the bar keeps the starting text while the call is pending.
    await expect(environmentStatus(page)).toHaveText(
      new RegExp(`^${escapeRegExp(environmentStartingStatus)}`),
    );
    await expectOutputRow(page, "echo pending", "pending");
    await page.waitForTimeout(Math.max(HOLD_MS - (Date.now() - heldAt), 0));
    const duringHold = await panelRecords(page);
    expect(
      duringHold.every((record) => record.busy === null && record.connection === null),
      "E-keep-restart hold: the panel was busy or marked during the hold",
    ).toBe(true);

    await markRelease(page);
    await hold.release();
    await waitForAttach(page, attached);
    await waitForShell(page);

    const afterRelease = (await panelRecords(page)).filter((record) => record.isAfterRelease);
    // F8.2: the new session waits for its attach like any other.
    expect(
      afterRelease.some((record) => record.busy === "true"),
      "E-keep-restart after: busy while the new session attached",
    ).toBe(true);
    expect(
      afterRelease.some((record) => record.connection === "lost"),
      "E-keep-restart after: the frame was marked lost",
    ).toBe(false);
    expect(afterRelease.at(-1), "E-keep-restart after: the panel ends attached").toEqual({
      busy: null,
      connection: null,
      isAfterRelease: true,
    });
    expect((await keptSocket(page)).count, "E-keep-restart after: one new terminal socket").toBe(
      marked + 1,
    );
    // The shell where `echo pending` ran has ended, so the variable is gone.
    await expectOutputRow(page, 'echo "mark:$MARK570"', "mark:");
    const texts = await recordedStatusTexts(page);
    expect(
      texts.some((text) => text.includes(environmentStoppedStatus)),
      "never stopped",
    ).toBe(false);
  } finally {
    await hold.release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

class RevokedSessionSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RevokedSessionSetupError";
  }
}

function isServerAction(request: PageRequest): boolean {
  return request.method() === "POST" && request.headers()["next-action"] !== undefined;
}

/** Fails naming only the cookies the answers set: a value or a header list could carry a session token. */
async function expectNoSetCookie(answers: readonly PageResponse[]): Promise<void> {
  const names: string[] = [];
  for (const answer of answers) {
    for (const header of await answer.headersArray()) {
      if (header.name.toLowerCase() === "set-cookie")
        names.push(header.value.split("=", 1)[0] ?? "");
    }
  }
  expect(
    names.length,
    `set-cookie on a server action answer after revocation: ${names.join(", ")}`,
  ).toBe(0);
}

test.describe("a session revoked elsewhere", () => {
  // A context of its own, so the storage-state session every other spec shares is never revoked.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("E-revoked-restart: a restart after the session was revoked elsewhere keeps the page and shows the session alert (#649, B35, AC117)", async ({
    page,
  }) => {
    const address = await useOwnBucket(page);
    await signInByApi(page, address, { ...credentials(), name: "seed" });
    await openLesson(page);
    // Armed before the revocation: an idle read or a ticket renewal can answer between the delete and the press.
    const navigatedPaths: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) navigatedPaths.push(new URL(frame.url()).pathname);
    });
    const actionAnswers: PageResponse[] = [];
    page.on("response", (response) => {
      if (isServerAction(response.request())) actionAnswers.push(response);
    });
    const cookie = (await page.context().cookies()).find((each) => each.name === SESSION_COOKIE);
    if (cookie === undefined) {
      throw new RevokedSessionSetupError(`no ${SESSION_COOKIE} cookie after the sign-in`);
    }
    const token = decodeURIComponent(cookie.value).split(".")[0] ?? "";
    const deleted = await withDatabase(async (db) => {
      try {
        // The query is lazy and rejects only when awaited: a bare return would hand it to
        // withDatabase, which awaits it outside this try, and the raw error with the params
        // (the session token) would reach the test.
        return await db
          .delete(sessions)
          .where(eq(sessions.token, token))
          .returning({ id: sessions.id });
      } catch (error: unknown) {
        throw new QueryFailedError("E-revoked-restart arrange: the session row delete", error);
      }
    });
    // Zero rows would make this the no-cookie case, which never expired a cookie.
    expect(deleted, "E-revoked-restart arrange: the session row was deleted").toHaveLength(1);
    const firstAnswer = page.waitForResponse(
      (response) => isServerAction(response.request()) && new URL(response.url()).pathname === path,
    );

    await actionsTrigger(page).click();
    await page.getByRole("menuitem", { name: restartEnvironmentLabel }).click();
    await firstAnswer;

    expect(
      actionAnswers.length,
      "E-revoked-restart: no server action answer was seen",
    ).toBeGreaterThan(0);
    await expectNoSetCookie(actionAnswers);
    await expect(page.locator('[data-notifications] > [role="alert"]')).toContainText(
      sessionExpiredMessage,
      { timeout: ACTION_TIMEOUT_MS },
    );
    await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
      timeout: ACTION_TIMEOUT_MS,
    });
    expect(navigatedPaths, "E-revoked-restart: the page went to sign-in").not.toContain("/sign-in");
    expect(new URL(page.url()).pathname).toBe(path);
    // The first answer can be an idle read that landed before the press; by now the restart's own answer and every
    // answer while the status returned are collected too.
    await expectNoSetCookie(actionAnswers);
  });
});

test("E-keep-401-restart: a restart answered 401 keeps the same socket and shell, locks the actions and shows the session alert (AC117, AC119, AC120)", async ({
  page,
  context,
}) => {
  await recordTerminalSockets(page);
  await openLesson(page);
  // A name of its own, so no variable left by an earlier test's shell can satisfy the same-shell check.
  await runInTerminal(page, "export MARK674=old");
  await expectOutputRow(page, 'echo "mark:$MARK674"', "mark:old");
  await recordStatusTexts(page);
  await recordPanelBusy(page);
  const marked = await markLastSocket(page);
  const attached = attachCount(page);
  // Without a cookie the action answers 401 before any stop, so the workspace and the session row stay unchanged.
  await context.clearCookies();
  const hold = await holdServerActions(page);

  try {
    await actionsTrigger(page).click();
    // Armed after the menu opened and right before the click, so the held action is the restart's.
    hold.arm();
    await page.getByRole("menuitem", { name: restartEnvironmentLabel }).click();
    await expect
      .poll(() => hold.held.length, {
        message: "E-keep-401-restart arrange: the restart's server action was not held",
      })
      .toBe(1);
    const heldAt = Date.now();
    const restartRequest = hold.held[0]?.request();
    if (restartRequest === undefined) {
      throw new Error("E-keep-401-restart arrange: the held restart route is missing");
    }

    const keptDuringHold = await keptSocket(page);
    expect(
      keptDuringHold.readyState,
      "E-keep-401-restart hold: the socket open at the press was closed",
    ).toBe(WEBSOCKET_OPEN);
    expect(
      keptDuringHold.isMarkedLast,
      "E-keep-401-restart hold: a new terminal socket opened",
    ).toBe(true);
    expect(attachCount(page), "E-keep-401-restart hold: the terminal attached again").toBe(
      attached,
    );
    // The press sets the text synchronously and the hold lasts HOLD_MS, so the default timeout is enough.
    await expect(
      environmentStatus(page),
      "E-keep-401-restart hold: the bar did not show the starting text",
    ).toHaveText(new RegExp(`^${escapeRegExp(environmentStartingStatus)}`));
    await expectOutputRow(page, "echo pending", "pending");
    await page.waitForTimeout(Math.max(HOLD_MS - (Date.now() - heldAt), 0));

    // Matched by the request object: the idle read posts to the same path with the same headers.
    const answered = page.waitForResponse((response) => response.request() === restartRequest, {
      timeout: ACTION_TIMEOUT_MS,
    });
    await hold.release();
    await answered;

    // The lock comes first: only the page applying the restart's own 401 sets this description, so once it shows,
    // every read below sees the state that answer left. While the call is pending the items are aria-disabled
    // already, with another reason, so the description is what waits.
    await actionsTrigger(page).click();
    for (const label of [restartEnvironmentLabel, resetWorkspaceLabel]) {
      const item = page.getByRole("menuitem", { name: label });
      await expect(
        item,
        "E-keep-401-restart after: the actions are not locked by the restart's own 401",
      ).toHaveAccessibleDescription(signInAgainFirstReason, { timeout: ACTION_TIMEOUT_MS });
      await expect(
        item,
        "E-keep-401-restart after: a locked action is not aria-disabled",
      ).toHaveAttribute("aria-disabled", "true");
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: restartEnvironmentLabel })).toBeHidden();

    const keptAfterAnswer = await keptSocket(page);
    expect(
      keptAfterAnswer.readyState,
      "E-keep-401-restart after: the socket open at the press was closed",
    ).toBe(WEBSOCKET_OPEN);
    expect(
      keptAfterAnswer.isMarkedLast,
      "E-keep-401-restart after: a new terminal socket opened",
    ).toBe(true);
    expect(keptAfterAnswer.count, "E-keep-401-restart after: a new terminal socket opened").toBe(
      marked,
    );
    expect(attachCount(page), "E-keep-401-restart after: the terminal attached again").toBe(
      attached,
    );

    // Before the shell check: the alert is an in-flow block that can change the terminal's height.
    await expect(
      page.locator('[data-notifications] > [role="alert"]'),
      "E-keep-401-restart after: the session alert did not show",
    ).toContainText(sessionExpiredMessage, { timeout: ACTION_TIMEOUT_MS });
    await expect(
      page.getByRole("link", { name: signInAgainLabel }),
      "E-keep-401-restart after: the sign-in link does not lead back to the step",
    ).toHaveAttribute("href", `/sign-in?next=${encodeURIComponent(path)}`);

    // A row text not seen before, so a refit that scrolls earlier rows away cannot change its count.
    await expectOutputRow(page, 'echo "after:$MARK674"', "after:old");

    await expect(
      environmentStatus(page),
      "E-keep-401-restart after: the bar did not return to the running text",
    ).toHaveText(runningStatusPattern(), { timeout: ACTION_TIMEOUT_MS });
    const texts = await recordedStatusTexts(page);
    expect(
      texts.some((text) => text.includes(environmentStoppedStatus)),
      "E-keep-401-restart after: the bar showed the stopped text",
    ).toBe(false);

    // Read again after the latest wait: a change the 401 scheduled shows only later.
    const records = await panelRecords(page);
    expect(
      records.every((record) => record.busy === null && record.connection === null),
      "E-keep-401-restart after: the terminal tab panel was busy or the frame was marked",
    ).toBe(true);
    const keptAtEnd = await keptSocket(page);
    expect(
      keptAtEnd.readyState,
      "E-keep-401-restart after: the socket open at the press closed after the answer",
    ).toBe(WEBSOCKET_OPEN);
    expect(
      keptAtEnd.isMarkedLast,
      "E-keep-401-restart after: a terminal socket opened or attached late",
    ).toBe(true);
    expect(
      keptAtEnd.count,
      "E-keep-401-restart after: a terminal socket opened or attached late",
    ).toBe(marked);
    expect(
      attachCount(page),
      "E-keep-401-restart after: a terminal socket opened or attached late",
    ).toBe(attached);

    expect(
      new URL(page.url()).pathname,
      "E-keep-401-restart after: the page left the practice step",
    ).toBe(path);
  } finally {
    await hold.release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});
