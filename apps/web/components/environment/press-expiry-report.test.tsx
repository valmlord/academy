import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LessonLayout } from "@/components/lesson/lesson-layout";
import { Notifications } from "@/components/notifications";
import {
  actionsMenuLabel,
  continueWorkLabel,
  environmentRunningStatus,
  environmentStartingStatus,
  openHereLabel,
  resetConfirmLabel,
  resetDialogTitle,
  resetWorkspaceLabel,
  restartEnvironmentLabel,
  retryLabel,
  sessionExpiredMessage,
  signInAgainLabel,
  startAgainLabel,
} from "@/lib/copy";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import type { IdleResult } from "@/lib/workspace/environment";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import { FakeWebSocket, FakeXterm, fakePanelActions, type PanelActions } from "@/test/panel-fakes";
import { Strip } from "@/test/practice-workspace";
import type { Deferred } from "@/test/terminal-machine";
import { EnvironmentPanel } from "./environment-panel";

// ia.md R2 "A press answered 401" through the real panel, machine, idle watcher and Notifications: a 401 that
// answers a press of the panel (a status action, restart, reset, continue working) sends the press report, so a
// session alert that showed at the press is set again; every other 401 sends the plain event, which never does.

vi.mock("next/navigation", () => ({
  usePathname: () => "/courses/c1/lessons/l1",
  useSearchParams: () => new URLSearchParams(""),
}));

const RUNNING = { kind: "running", outcome: "running", isVolumeRecreated: false } as const;
const UNAUTHENTICATED = { kind: "unauthenticated" } as const;
const WARNING: IdleResult = { kind: "idle", warnInMs: 0, stopInMs: 240_000, warningMinutes: 5 };
const STATUS_TEXT_GAP_MS = 150;

/** Each session event's detail: the report's, or "plain" for the plain event. */
let sessionEvents: unknown[] = [];
const recordSessionEvent = (event: Event): void => {
  sessionEvents.push(event instanceof CustomEvent ? event.detail : "plain");
};

beforeEach(() => {
  FakeWebSocket.instances.length = 0;
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  // A live session, so Notifications shows no alert after its mount read.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ session: {} }), { status: 200 })),
  );
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  sessionEvents = [];
  window.addEventListener(SESSION_EXPIRED_EVENT, recordSessionEvent);
});

afterEach(() => {
  window.removeEventListener(SESSION_EXPIRED_EVENT, recordSessionEvent);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Notifications, the panel, then the strip with its actions, as the page orders them; the mount read settled. */
async function setup(): Promise<PanelActions> {
  const fakes = fakePanelActions();
  render(
    <LessonLayout>
      <Notifications />
      <EnvironmentPanel
        actions={fakes.actions}
        createTerminal={(options) => new FakeXterm(options)}
        courseHref="/courses/c1"
        reconnectAttempts={5}
        startSlowSeconds={7}
        statusTextGapMs={STATUS_TEXT_GAP_MS}
        task={null}
      />
      <Strip />
    </LessonLayout>,
  );
  await act(async () => undefined);
  return fakes;
}

async function answer<T>(queue: Deferred<T>[], value: NoInfer<T>): Promise<void> {
  const pending = queue.at(-1);
  if (pending === undefined) throw new Error("no call to answer");
  await act(async () => pending.resolve(value));
}

function lastSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances.at(-1);
  if (socket === undefined) throw new Error("no socket");
  return socket;
}

/** Peek running, a ticket, `attached`: the running state. */
async function reachRunning(fakes: PanelActions): Promise<FakeWebSocket> {
  await answer(fakes.peeks, RUNNING);
  await answer(fakes.opens, { kind: "ticket", ticket: "t", renewInMs: null });
  const socket = lastSocket();
  act(() => socket.receive({ t: "attached", resumed: false }));
  return socket;
}

/** Another request of the page reports the session gone: Notifications shows its alert. */
function showAlertByPlainEvent(): void {
  act(() => {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  });
}

/** Alert shown at the press: shown by the plain event, which is left out of the recorded events. */
function showAlertBeforePress(): void {
  showAlertByPlainEvent();
  sessionEvents = [];
}

/** The session alert's container; the panel renders live containers of its own, so it is found by its place. */
function alertContainer(): Element {
  const container = document.querySelector('[data-notifications] > [role="alert"]');
  if (container === null) throw new Error("no session alert container");
  return container;
}

function alertTitle(): Element {
  const title = alertContainer().querySelector('[data-slot="alert-title"]');
  if (title === null) throw new Error("the session alert has no title");
  return title;
}

/** Records every change of the alert title's text from now on; read with `takeRecords()`. */
function observeTitle(): MutationObserver {
  const observer = new MutationObserver(() => undefined);
  observer.observe(alertTitle(), { childList: true, characterData: true, subtree: true });
  return observer;
}

/** The environment's live text; Notifications has a status container of its own, so it is found by its id. */
function statusBarText(): string {
  const status = document.getElementById("env-status");
  if (status === null) throw new Error("no live element for the environment");
  return status.textContent ?? "";
}

function advanceFrames(count: number): void {
  for (let frame = 0; frame < count; frame += 1) {
    act(() => {
      vi.advanceTimersToNextFrame();
    });
  }
}

function actionsTrigger(): HTMLElement {
  return screen.getByRole("button", { name: actionsMenuLabel });
}

/** Radix opens the menu on Enter at its trigger and focuses the first item. */
function openMenu(): void {
  actionsTrigger().focus();
  fireEvent.keyDown(actionsTrigger(), { key: "Enter" });
}

/** Radix selects a menu item on Enter, through the item's click. */
function pressEnter(element: Element): void {
  fireEvent.keyDown(element, { key: "Enter" });
}

async function pressRestart(): Promise<void> {
  openMenu();
  pressEnter(screen.getByRole("menuitem", { name: restartEnvironmentLabel }));
  await waitFor(() => expect(actionsTrigger()).toHaveFocus());
}

async function pressReset(): Promise<void> {
  openMenu();
  pressEnter(screen.getByRole("menuitem", { name: resetWorkspaceLabel }));
  const dialog = await screen.findByRole("alertdialog", { name: resetDialogTitle });
  fireEvent.click(within(dialog).getByRole("button", { name: resetConfirmLabel }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(actionsTrigger()).toHaveFocus());
}

/** Running, then the idle read shows the warning with its continue working button. */
async function reachWarning(fakes: PanelActions): Promise<void> {
  await reachRunning(fakes);
  await answer(fakes.idleReads, WARNING);
  await act(async () => undefined);
}

function pressContinue(): void {
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: continueWorkLabel }));
  });
}

describe("the press report of the environment panel (ia.md R2)", () => {
  it.each([
    { name: "restart", press: pressRestart, calls: (fakes: PanelActions) => fakes.restarts },
    { name: "reset", press: pressReset, calls: (fakes: PanelActions) => fakes.resets },
  ])(
    "sets a shown alert again when the $name call answers unauthenticated, with the same nodes and focus (PR-1)",
    async ({ press, calls }) => {
      const fakes = await setup();
      await reachRunning(fakes);
      showAlertBeforePress();
      const alert = alertContainer().firstElementChild;
      const title = alertTitle();
      const link = screen.getByRole("link", { name: signInAgainLabel });
      await press();

      vi.useFakeTimers();
      await answer(calls(fakes), UNAUTHENTICATED);

      expect(sessionEvents).toEqual([{ isAlertShownAtPress: true }]);
      expect(title.textContent).toBe("");
      advanceFrames(1);
      expect(title.textContent).toBe("");
      advanceFrames(1);
      expect(title.textContent).toBe(sessionExpiredMessage);
      expect(alertContainer().firstElementChild).toBe(alert);
      expect(alertTitle()).toBe(title);
      expect(screen.getByRole("link", { name: signInAgainLabel })).toBe(link);
      expect(actionsTrigger()).toHaveFocus();
    },
  );

  it.each([
    {
      name: "Retry from docker-down answers unauthenticated to the start",
      pressAndAnswer: async (fakes: PanelActions): Promise<void> => {
        await answer(fakes.peeks, { kind: "docker-down" });
        showAlertBeforePress();
        fireEvent.click(screen.getByRole("button", { name: retryLabel }));
        await answer(fakes.starts, UNAUTHENTICATED);
      },
    },
    {
      name: "Open here from taken-over answers unauthenticated to the ticket",
      pressAndAnswer: async (fakes: PanelActions): Promise<void> => {
        const socket = await reachRunning(fakes);
        act(() => socket.closedBy(4001));
        showAlertBeforePress();
        fireEvent.click(screen.getByRole("button", { name: openHereLabel }));
        await answer(fakes.opens, UNAUTHENTICATED);
      },
    },
    {
      name: "Start again from stopped answers unauthenticated to the ticket after its start answered running",
      pressAndAnswer: async (fakes: PanelActions): Promise<void> => {
        const socket = await reachRunning(fakes);
        act(() => socket.closedBy(4002));
        await answer(fakes.peeks, { kind: "stopped" });
        showAlertBeforePress();
        fireEvent.click(screen.getByRole("button", { name: startAgainLabel }));
        await answer(fakes.starts, RUNNING);
        await answer(fakes.opens, UNAUTHENTICATED);
      },
    },
  ])(
    "sends exactly one event, the report saying the alert showed, when $name (PR-2)",
    async ({ pressAndAnswer }) => {
      const fakes = await setup();

      await pressAndAnswer(fakes);

      expect(sessionEvents).toEqual([{ isAlertShownAtPress: true }]);
    },
  );

  it("sends the report saying the alert did not show when it first shows at the 401, and leaves the title alone (PR-3)", async () => {
    const fakes = await setup();
    await answer(fakes.peeks, { kind: "docker-down" });
    fireEvent.click(screen.getByRole("button", { name: retryLabel }));

    vi.useFakeTimers();
    await answer(fakes.starts, UNAUTHENTICATED);
    const observer = observeTitle();
    advanceFrames(2);

    expect(sessionEvents).toEqual([{ isAlertShownAtPress: false }]);
    expect(alertTitle().textContent).toBe(sessionExpiredMessage);
    expect(observer.takeRecords()).toEqual([]);
  });

  it("does not set the alert again when another request brought it while the restart was pending (PR-4)", async () => {
    const fakes = await setup();
    await reachRunning(fakes);
    await pressRestart();
    showAlertByPlainEvent();
    const observer = observeTitle();

    vi.useFakeTimers();
    await answer(fakes.restarts, UNAUTHENTICATED);
    advanceFrames(2);

    expect(observer.takeRecords()).toEqual([]);
  });

  it("sends the plain event for a dropped connection's try answered unauthenticated with the alert shown (PR-5)", async () => {
    const fakes = await setup();
    const socket = await reachRunning(fakes);
    showAlertBeforePress();
    const observer = observeTitle();
    vi.useFakeTimers();
    act(() => socket.closedBy(1006));
    await act(async () => vi.advanceTimersByTime(1000));

    await answer(fakes.opens, UNAUTHENTICATED);
    advanceFrames(2);

    expect(sessionEvents.at(-1)).toBe("plain");
    expect(observer.takeRecords()).toEqual([]);
  });

  it("holds the status text for the gap after the alert's text is set again, not after the 401 (PR-10)", async () => {
    // Arrange
    const fakes = await setup();
    await reachRunning(fakes);
    showAlertBeforePress();
    await pressRestart();
    expect(statusBarText()).toBe(environmentStartingStatus);
    vi.useFakeTimers();

    // Act
    await answer(fakes.restarts, UNAUTHENTICATED); // fake 0: hold starts, title emptied, timer armed
    expect(alertTitle().textContent).toBe("");
    advanceFrames(2); // fake 32: the title's text is set again
    expect(alertTitle().textContent).toBe(sessionExpiredMessage);
    await act(async () => vi.advanceTimersByTime(STATUS_TEXT_GAP_MS - 1)); // fake 181

    // Assert
    expect(statusBarText()).toBe(environmentStartingStatus);
    await act(async () => vi.advanceTimersByTime(1)); // fake 182 = set + gap
    expect(statusBarText()).toBe(environmentRunningStatus);
  });
});

describe("the press report of continue working in the panel (ia.md R2)", () => {
  it("sets a shown alert again when continue working's activity call answers unauthenticated, and reads nothing more (PR-6)", async () => {
    const fakes = await setup();
    await reachWarning(fakes);
    showAlertBeforePress();
    const title = alertTitle();
    pressContinue();
    const readsBefore = fakes.idleReads.length;

    vi.useFakeTimers();
    await answer(fakes.activities, UNAUTHENTICATED);

    expect(sessionEvents.at(-1)).toEqual({ isAlertShownAtPress: true });
    expect(title.textContent).toBe("");
    advanceFrames(2);
    expect(title.textContent).toBe(sessionExpiredMessage);
    expect(fakes.idleReads).toHaveLength(readsBefore);
  });

  it("sets a shown alert again when the read after continue working answers unauthenticated (PR-7)", async () => {
    const fakes = await setup();
    await reachWarning(fakes);
    showAlertBeforePress();
    const title = alertTitle();
    pressContinue();
    await answer(fakes.activities, { kind: "recorded" });
    const readAfterContinue = fakes.idleReads.length;

    vi.useFakeTimers();
    await answer(fakes.idleReads, UNAUTHENTICATED);

    expect(readAfterContinue).toBe(2);
    expect(sessionEvents.at(-1)).toEqual({ isAlertShownAtPress: true });
    expect(title.textContent).toBe("");
    advanceFrames(2);
    expect(title.textContent).toBe(sessionExpiredMessage);
  });

  it("does not set the alert again when another request brought it while continue working's activity call was pending (PR-8)", async () => {
    const fakes = await setup();
    await reachWarning(fakes);
    pressContinue();
    showAlertByPlainEvent();
    const observer = observeTitle();

    vi.useFakeTimers();
    await answer(fakes.activities, UNAUTHENTICATED);
    advanceFrames(2);

    expect(observer.takeRecords()).toEqual([]);
  });

  it("sends the plain event for the idle watcher's scheduled read answered unauthenticated with the alert shown (PR-9)", async () => {
    const fakes = await setup();
    await reachRunning(fakes);
    showAlertBeforePress();
    const observer = observeTitle();

    vi.useFakeTimers();
    await answer(fakes.idleReads, UNAUTHENTICATED);
    advanceFrames(2);

    expect(sessionEvents.at(-1)).toBe("plain");
    expect(observer.takeRecords()).toEqual([]);
  });
});
