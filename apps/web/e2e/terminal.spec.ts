import { createDb, lessonProgress, users } from "@academy/db";
import { expect, type Page, type Route, test, type WebSocketRoute } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import {
  actionsMenuLabel,
  breadcrumbLabel,
  environmentStartingStatus,
  openHereLabel,
  openNewSessionLabel,
  regionKeyHint,
  regionKeyHintMac,
  shellExitedStatus,
  takenOverStatus,
  terminalName,
  terminalTabLabel,
} from "../lib/copy";
import { catalogPath } from "../lib/routes";
import { credentials, useOwnBucket, waitForHydration } from "./fixtures";
import { isNavigationRequest } from "./held-navigation";
import { runningStatusPattern } from "./running-status";
import {
  attachCount,
  countRows,
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentRegion,
  environmentStatus,
  expectOutputRow,
  isAttachedFrame,
  pathOf,
  runInTerminal,
  terminalLessons,
  terminalRows,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";

// The browser terminal end to end (#32 design 10.5): one lesson, one terminal session shared by the tests in
// order, so a later test sees the shell state an earlier one left. Only with E2E_TERMINAL=1 (CI and
// isolated-stack.sh --e2e): it runs commands in a workspace and writes lesson_progress (D12).

test.skip(process.env.E2E_TERMINAL !== "1", "types into a terminal: set E2E_TERMINAL=1 (D12)");
test.describe.configure({ mode: "serial" });
// Each test may wait for a workspace start (up to two minutes) before it does anything.
test.setTimeout(240_000);

const { terminal: lesson } = await terminalLessons();
const path = pathOf(lesson);

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
});

class MissingDatabaseUrlError extends Error {
  constructor() {
    super(
      "DATABASE_URL is not set: E-echo reads lesson_progress (CI and isolated-stack.sh --e2e set it)",
    );
    this.name = "MissingDatabaseUrlError";
  }
}

/** The seeded user's lesson_progress status for this lesson, or null without a row. */
async function progressStatus(): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url === "") throw new MissingDatabaseUrlError();
  const handle = createDb(url);
  try {
    const rows = await handle.db
      .select({ status: lessonProgress.status })
      .from(lessonProgress)
      .innerJoin(users, eq(users.id, lessonProgress.userId))
      .where(
        and(
          eq(users.email, credentials().email),
          eq(lessonProgress.courseId, lesson.view.courseId),
          eq(lessonProgress.lessonId, lesson.view.id),
        ),
      );
    return rows[0]?.status ?? null;
  } finally {
    await handle.close();
  }
}

async function openTerminalLesson(page: Page): Promise<void> {
  trackAttaches(page);
  await page.goto(path);
  await waitForAttach(page, 0);
  await waitForShell(page);
}

test("E-echo: echo ok prints ok, and the first input marks the lesson started", async ({
  page,
}) => {
  expect(await progressStatus(), "no lesson_progress row before any input").toBeNull();

  await openTerminalLesson(page);
  await expectOutputRow(page, "echo ok", "ok");

  await expect
    .poll(progressStatus, { message: "lesson_progress after the first input", timeout: 5000 })
    .toBe("in-progress");
});

/** Bounds the wait for the last resize, the drawn rows and `stty size` to agree. */
const STABLE_FRAME_TIMEOUT_MS = 30_000;

test("E-size: the shell has the size of the visible frame, not 24x80", async ({ page }) => {
  const resizes: { cols: number; rows: number }[] = [];
  page.on("websocket", (socket) => {
    socket.on("framesent", ({ payload }) => {
      if (typeof payload !== "string") return;
      const frame: unknown = JSON.parse(payload);
      if (typeof frame !== "object" || frame === null) return;
      if (Reflect.get(frame, "t") !== "resize") return;
      const cols = Reflect.get(frame, "cols");
      const rows = Reflect.get(frame, "rows");
      if (typeof cols === "number" && typeof rows === "number") resizes.push({ cols, rows });
    });
  });

  await openTerminalLesson(page);
  // Retried until one attempt sees the last resize, the drawn rows and `stty size` agree, with no resize sent
  // in between.
  let attempt = 0;
  let stableSize = "";
  await expect(async () => {
    attempt += 1;
    const sent = resizes.at(-1);
    if (sent === undefined) throw new Error("the client sent no resize after attaching");
    const visibleRows = await page.locator(".xterm-rows > div").count();
    expect(sent.rows, "the resize sent equals the rows xterm draws").toBe(visibleRows);
    const printed = await printedSize(page, attempt);
    expect(printed, "stty size prints the size sent").toBe(`${visibleRows} ${sent.cols}`);
    expect(resizes.at(-1), "no resize was sent while stty size ran").toBe(sent);
    stableSize = printed;
  }).toPass({ timeout: STABLE_FRAME_TIMEOUT_MS });

  expect(stableSize).not.toBe("24 80");
});

/**
 * Prints `stty size` behind a marker unique to `attempt` and returns the printed "rows cols", so a row left by an
 * earlier attempt is never read.
 */
async function printedSize(page: Page, attempt: number): Promise<string> {
  const pattern = new RegExp(`^size-${attempt} (\\d+ \\d+)$`);
  await runInTerminal(page, `echo "size-${attempt} $(stty size)"`);
  let printed: string | undefined;
  await expect
    .poll(
      async () => {
        printed = (await terminalRows(page))
          .map((row) => pattern.exec(row)?.[1])
          .find((size) => size !== undefined);
        return printed;
      },
      { message: `the row size-${attempt} printed by stty size` },
    )
    .toBeDefined();
  return printed ?? "";
}

test("E-reconnect: a dropped connection resumes the same shell and screen", async ({ page }) => {
  const routes: WebSocketRoute[] = [];
  const servers: WebSocketRoute[] = [];
  let attached = 0;
  await page.routeWebSocket(/\/api\/terminal\/socket/, (route) => {
    routes.push(route);
    const server = route.connectToServer();
    servers.push(server);
    // Forwarded by hand so the test sees `attached`; the page's frames are still forwarded automatically.
    server.onMessage((message) => {
      route.send(message);
      if (isAttachedFrame(message)) attached += 1;
    });
  });

  await page.goto(path);
  await expect.poll(() => attached, { timeout: ENVIRONMENT_START_TIMEOUT_MS }).toBe(1);
  await waitForShell(page);
  await runInTerminal(page, "export T32=resumed");
  await expectOutputRow(page, "echo marker-before", "marker-before");
  const [pageSide] = routes;
  const [serverSide] = servers;
  if (pageSide === undefined || serverSide === undefined) throw new Error("no routed socket");
  await pageSide.close({ code: 4999 });
  await serverSide.close();

  await expect.poll(() => routes.length, { message: "the second routed connection" }).toBe(2);
  await expect.poll(() => attached, { message: "the second connection is attached" }).toBe(2);
  await expect.poll(() => countRows(page, "marker-before")).toBe(1);
  await expectOutputRow(page, "echo $T32", "resumed");
});

test("E-takeover: a second tab takes the session over, the first takes it back", async ({
  page,
  context,
}) => {
  await openTerminalLesson(page);
  const second = await context.newPage();
  await useOwnBucket(second);

  await openTerminalLesson(second);
  await expect(environmentStatus(page)).toHaveText(takenOverStatus);
  await expectOutputRow(second, 'echo "takeover-$T32"', "takeover-resumed");
  const attachedBefore = attachCount(page);
  await environmentRegion(page).getByRole("button", { name: openHereLabel }).click();

  await waitForAttach(page, attachedBefore);
  await expect(environmentStatus(second)).toHaveText(takenOverStatus);
});

test("E-exit: exit ends the session, a new session works", async ({ page }) => {
  await openTerminalLesson(page);

  await runInTerminal(page, "exit");
  await expect(environmentStatus(page)).toHaveText(shellExitedStatus);
  const attachedBefore = attachCount(page);
  await environmentRegion(page).getByRole("button", { name: openNewSessionLabel }).click();

  await waitForAttach(page, attachedBefore);
  // The new session's screen starts with an in-band reset (design G6); once this output shows, the old screen
  // is gone and the "ok" rows counted next are the new session's.
  await expectOutputRow(page, "echo new-session", "new-session");
  await expectOutputRow(page, "echo ok", "ok");
});

test("E-f6: the region keys never reach the shell", async ({ page }) => {
  await openTerminalLesson(page);
  const textarea = page.locator(".xterm-helper-textarea");

  await runInTerminal(page, "cat -v");
  await page.keyboard.press("F6");
  await expect(textarea).not.toBeFocused();
  await page.keyboard.press("Shift+F6");
  // The running region lands on its actions menu trigger, the first control of the status bar (AC3).
  await expect(
    environmentRegion(page).getByRole("button", { name: actionsMenuLabel }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(environmentRegion(page).getByRole("tab", { name: terminalTabLabel })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(textarea).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+D");

  const rows = await terminalRows(page);
  expect(rows.filter((row) => row.includes("[17~") || row.includes("[17;2~"))).toEqual([]);
});

test("E-hint: the terminal is named and described by the key hint", async ({ page }) => {
  await openTerminalLesson(page);
  const textarea = page.locator(".xterm-helper-textarea");

  await expect(textarea).toHaveAccessibleName(terminalName);
  const description = await textarea.evaluate((element) => {
    const id = element.getAttribute("aria-describedby");
    return id === null ? null : (document.getElementById(id)?.textContent ?? null);
  });
  expect([regionKeyHint, regionKeyHintMac]).toContain(description);
  // Playwright's description pads every child that is not display:inline with spaces, and each key is an
  // inline-flex Kbd, so only the characters are compared, in order, with any whitespace between them.
  await expect(textarea).toHaveAccessibleDescription(spacedPattern(description ?? ""));
});

function spacedPattern(text: string): RegExp {
  const characters = Array.from(text.replace(/\s/g, "")).map((character) =>
    character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  return new RegExp(`^${characters.join("\\s*")}$`);
}

// xterm 6.0.0 paints the theme background on its scrollable element (src/browser/Viewport.ts:74); the
// `.xterm-viewport` under it keeps xterm.css's #000, so that one is not what the learner sees.
test("E-theme: the terminal background is the --terminal token", async ({ page }) => {
  await openTerminalLesson(page);

  const colours = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("no 2d canvas");
    const rgb = (colour: string): number[] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    const painted = document.querySelector(".xterm-scrollable-element");
    if (painted === null) throw new Error("no .xterm-scrollable-element");
    const token = document.createElement("div");
    token.style.background = "var(--terminal)";
    document.body.append(token);
    const result = {
      terminal: rgb(getComputedStyle(painted).backgroundColor),
      token: rgb(getComputedStyle(token).backgroundColor),
    };
    token.remove();
    return result;
  });

  expect(colours.terminal).toEqual(colours.token);
});

// The release of the navigation's request is the only wait: the commit after it took 40-80 ms in #451's research, and
// 15 s covers a loaded host. Without the fix the commit cannot happen at all while the action the old page sent after
// the click is held, so this bound is not a race margin.
const NAVIGATION_AFTER_RELEASE_MS = 15_000;
// The peek goes out from the panel's mount effect, after hydration; generous for a loaded host.
const PEEK_HELD_TIMEOUT_MS = 30_000;
// The navigation's own request goes out in the click's handler; anything slower means the click was not a router one.
const NAVIGATION_REQUEST_TIMEOUT_MS = 10_000;
// The released peek starts nothing: one action whose workspace GET is bounded by GET_TIMEOUT_MS (10 s,
// lib/workspace/client.ts), plus Playwright's 5 s expect default, which covered the session and course reads and the
// render on main CI.
const PEEK_ANSWER_TIMEOUT_MS = 15_000;

function startsWithPattern(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
}

// #451 design 5.2. Holds, in the browser, the old page's peek and the navigation's own request (never a prefetch: Next
// waits for a prefetch in flight before committing, so holding one would hold the fixed build too), releases the peek
// after the click so the old terminal machine calls openTerminal while the navigation is pending, and holds every
// action sent after that. Without the gate that call is entangled with the navigation, which then never commits.
// Last in the file and it types nothing, so E-echo's "no lesson_progress row before any input" still holds.
test("E-nav: a link opens the next page while an action the old page sent after the click is still pending (#451)", async ({
  page,
}) => {
  const coursePath = catalogPath(lesson.view.courseId);
  const beforeRelease: Route[] = [];
  const afterRelease: Route[] = [];
  const navigation: Route[] = [];
  let isPeekReleased = false;
  let isNavigationHoldArmed = false;
  const courseLink = page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .getByRole("link", { name: lesson.view.courseTitle, exact: true });

  try {
    await test.step("step 1: the lesson's environment is running", async () => {
      await openTerminalLesson(page);
    });

    await test.step("step 2: hold server actions and the navigation's own request", async () => {
      await page.route("**/*", async (route) => {
        const request = route.request();
        // Matched by the header, not the URL: an action queued behind the navigation posts to the new page's URL.
        if (request.method() === "POST" && request.headers()["next-action"] !== undefined) {
          (isPeekReleased ? afterRelease : beforeRelease).push(route);
          return;
        }
        if (
          isNavigationHoldArmed &&
          request.method() === "GET" &&
          new URL(request.url()).pathname === coursePath &&
          isNavigationRequest(request)
        ) {
          navigation.push(route);
          return;
        }
        await route.fallback();
      });
    });

    await test.step("step 3: the new document's peek is held and the course link hydrated", async () => {
      await page.goto(path);
      await expect
        .poll(() => beforeRelease.length, {
          message: "step 3: the peek is held",
          timeout: PEEK_HELD_TIMEOUT_MS,
        })
        .toBeGreaterThan(0);
      await expect(environmentStatus(page)).toHaveText(
        startsWithPattern(environmentStartingStatus),
      );
      await waitForHydration(courseLink, "breadcrumb course link");
    });

    await test.step("step 4: click the course link", async () => {
      // Armed right before the click, so no earlier request is taken for the navigation's; a hover prefetch falls
      // through.
      isNavigationHoldArmed = true;
      await courseLink.click();
    });

    await test.step("step 5: the navigation's own request is held", async () => {
      await expect
        .poll(() => navigation.length, {
          message: "step 5: the navigation's own request is held",
          timeout: NAVIGATION_REQUEST_TIMEOUT_MS,
        })
        .toBeGreaterThan(0);
    });

    await test.step("step 6: release the peek; the old machine calls openTerminal", async () => {
      isPeekReleased = true;
      for (const route of beforeRelease.splice(0)) await route.continue();
      await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
        timeout: PEEK_ANSWER_TIMEOUT_MS,
      });
    });

    await test.step("step 7: release the navigation's request", async () => {
      // Disarmed first, so a later GET (a retry, a refresh) falls through instead of being held until the finally.
      isNavigationHoldArmed = false;
      for (const route of navigation.splice(0)) await route.continue();
    });

    await test.step("step 8: the course page commits", async () => {
      await expect(
        page.getByRole("heading", { level: 1, name: lesson.view.courseTitle }),
      ).toBeVisible({ timeout: NAVIGATION_AFTER_RELEASE_MS });
      expect(new URL(page.url()).pathname).toBe(coursePath);
    });
  } finally {
    isNavigationHoldArmed = false;
    const stillHeld = [...beforeRelease, ...afterRelease, ...navigation];
    // A request whose page is gone can no longer be continued; that is not this test's failure.
    await Promise.allSettled(stillHeld.map((route) => route.continue()));
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});
