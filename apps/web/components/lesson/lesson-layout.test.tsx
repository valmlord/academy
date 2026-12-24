import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactElement, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckRunProvider } from "@/components/check-bar/check-run-provider";
import { EnvironmentPanel } from "@/components/environment/environment-panel";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import {
  actionsMenuLabel,
  checkRunningStatus,
  environmentStartingReason,
  resetConfirmLabel,
  resetDialogTitle,
  resetWorkspaceLabel,
  restartEnvironmentLabel,
  runChecksLabel,
  startEnvironmentFirstReason,
  waitForCheckReason,
} from "@/lib/copy";
import { idleState, stateResult } from "@/test/check-bar-machine";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import { FakeWebSocket, FakeXterm, fakePanelActions, type PanelActions } from "@/test/panel-fakes";
import { Strip } from "@/test/practice-workspace";
import type { Deferred } from "@/test/terminal-machine";
import { LessonLayout } from "./lesson-layout";
import { type LessonLayoutContextValue, useLessonLayout } from "./lesson-layout-context";

// LL6, LL9 (#416): the environment's state as the run button reads it through the layout.
// LL10-LL13 (#420): a check run and the actions menu, over both real panels and their machines.

async function answer<T>(queue: Deferred<T>[], value: T): Promise<void> {
  const pending = queue.at(-1);
  if (pending === undefined) throw new Error("no call to answer");
  await act(async () => pending.resolve(value));
}

/** The check run with actions that never answer: these tests do not press its run button. */
function withCheckRun(
  children: ReactElement,
  openStream: OpenCheckStream = () => ({ close: () => undefined }),
): ReactElement {
  return (
    <CheckRunProvider
      actions={{
        readCheckState: () => new Promise(() => undefined),
        startCheck: () => new Promise(() => undefined),
      }}
      openStream={openStream}
      initial={stateResult(idleState())}
      readId={crypto.randomUUID()}
      gapMs={150}
      reconnectAttempts={5}
      quizHref={null}
      refreshPage={() => undefined}
    >
      {children}
    </CheckRunProvider>
  );
}

/** `terminals` collects every terminal the panel creates. */
function environmentPanel(fakes: PanelActions, terminals: FakeXterm[] = []): ReactElement {
  return (
    <EnvironmentPanel
      actions={fakes.actions}
      createTerminal={(options) => {
        const terminal = new FakeXterm(options);
        terminals.push(terminal);
        return terminal;
      }}
      courseHref="/courses/c1"
      reconnectAttempts={5}
      startSlowSeconds={7}
      statusTextGapMs={150}
      task={null}
    />
  );
}

/** Peek running, a ticket, `attached`: the running state. */
async function reachRunning(fakes: PanelActions): Promise<FakeWebSocket> {
  await answer(fakes.peeks, { kind: "running", outcome: "running", isVolumeRecreated: false });
  await answer(fakes.opens, { kind: "ticket", ticket: "t", renewInMs: null });
  const socket = FakeWebSocket.instances.at(-1);
  if (socket === undefined) throw new Error("no socket");
  act(() => socket.receive({ t: "attached", resumed: false }));
  return socket;
}

/** The running state, then the socket closes and the peek finds the environment stopped. */
async function reachStopped(fakes: PanelActions): Promise<void> {
  const socket = await reachRunning(fakes);
  act(() => socket.closedBy(4002));
  await answer(fakes.peeks, { kind: "stopped" });
}

interface AttachProbe {
  element: ReactElement;
  /** Hands the check bar a run through the layout, rendered and with its effects run on return. */
  attach(attemptId: string): void;
}

function attachProbe(): AttachProbe {
  const seen: { layout: LessonLayoutContextValue | null } = { layout: null };
  function Probe(): null {
    const layout = useLessonLayout();
    useEffect(() => {
      seen.layout = layout;
    }, [layout]);
    return null;
  }
  return {
    element: <Probe />,
    attach: (attemptId) => {
      act(() => seen.layout?.attachCheckRun(attemptId));
    },
  };
}

function actionsTrigger(): HTMLElement {
  return screen.getByRole("button", { name: actionsMenuLabel });
}

/** Radix opens the menu on Enter at its trigger and focuses the first item. */
function openMenu(): void {
  actionsTrigger().focus();
  fireEvent.keyDown(actionsTrigger(), { key: "Enter" });
}

function menuItem(name: string): HTMLElement {
  return screen.getByRole("menuitem", { name });
}

async function openResetDialog(): Promise<HTMLElement> {
  openMenu();
  fireEvent.keyDown(menuItem(resetWorkspaceLabel), { key: "Enter" });
  return screen.findByRole("alertdialog", { name: resetDialogTitle });
}

function runButton(): HTMLElement {
  return screen.getByRole("button", { name: runChecksLabel });
}

beforeEach(() => {
  FakeWebSocket.instances.length = 0;
  RecordingResizeObserver.instances.length = 0;
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LessonLayout", () => {
  it("LL6 gives the check bar the environment panel's state for its R1 reason (B20)", async () => {
    const fakes = fakePanelActions();
    render(
      <LessonLayout>
        {withCheckRun(
          <>
            {environmentPanel(fakes)}
            <Strip />
          </>,
        )}
      </LessonLayout>,
    );
    expect(runButton()).toHaveAccessibleDescription(environmentStartingReason);

    await reachStopped(fakes);

    expect(runButton()).toHaveAccessibleDescription(startEnvironmentFirstReason);
  });

  it("LL9 reads the environment as starting until the environment panel reports (B20)", () => {
    render(<LessonLayout>{withCheckRun(<Strip />)}</LessonLayout>);

    expect(runButton()).toHaveAccessibleDescription(environmentStartingReason);
  });

  it("LL10 follows the run that refused a reset and gives the wait reason on both items (F11, B7)", async () => {
    const fakes = fakePanelActions();
    const terminals: FakeXterm[] = [];
    const followed: string[] = [];
    const openStream: OpenCheckStream = (attemptId) => {
      followed.push(attemptId);
      return { close: () => undefined };
    };
    render(
      <LessonLayout>
        {withCheckRun(
          <>
            {environmentPanel(fakes, terminals)}
            <Strip />
          </>,
          openStream,
        )}
      </LessonLayout>,
    );
    await reachRunning(fakes);
    const dialog = await openResetDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: resetConfirmLabel }));

    await answer(fakes.resets, { kind: "check-running", runningAttemptId: "a7" });

    await waitFor(() => expect(actionsTrigger()).toHaveFocus());
    expect(followed).toEqual(["a7"]);
    expect(document.getElementById("check-status")).toHaveTextContent(checkRunningStatus);
    openMenu();
    for (const name of [restartEnvironmentLabel, resetWorkspaceLabel]) {
      expect(menuItem(name)).toHaveAttribute("aria-disabled", "true");
      expect(menuItem(name)).toHaveAccessibleDescription(waitForCheckReason);
    }
    // The terminal the learner types in is the one created on load.
    expect(terminals).toHaveLength(1);
  });

  it("LL11 closes an open reset dialog onto the trigger when a run becomes known (F11)", async () => {
    const fakes = fakePanelActions();
    const probe = attachProbe();
    render(
      <LessonLayout>
        {withCheckRun(
          <>
            {probe.element}
            {environmentPanel(fakes)}
            <Strip />
          </>,
        )}
      </LessonLayout>,
    );
    await reachRunning(fakes);
    await openResetDialog();

    probe.attach("a7");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(actionsTrigger()).toHaveFocus());
    expect(fakes.resets).toHaveLength(0);
  });

  it("LL12 opens no reset dialog when a run becomes known between the reset item and the menu's close", async () => {
    const fakes = fakePanelActions();
    const probe = attachProbe();
    render(
      <LessonLayout>
        {withCheckRun(
          <>
            {probe.element}
            {environmentPanel(fakes)}
            <Strip />
          </>,
        )}
      </LessonLayout>,
    );
    await reachRunning(fakes);
    openMenu();
    fireEvent.keyDown(menuItem(resetWorkspaceLabel), { key: "Enter" });

    // Radix runs the menu's close handler in a setTimeout(0); the run lands before it.
    probe.attach("a7");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("LL13 disables the items of an open menu in place when a run becomes known (R1)", async () => {
    const fakes = fakePanelActions();
    const probe = attachProbe();
    render(
      <LessonLayout>
        {withCheckRun(
          <>
            {probe.element}
            {environmentPanel(fakes)}
            <Strip />
          </>,
        )}
      </LessonLayout>,
    );
    await reachRunning(fakes);
    openMenu();
    const restart = menuItem(restartEnvironmentLabel);
    expect(restart).not.toHaveAttribute("aria-disabled");

    probe.attach("a7");

    expect(restart).toHaveFocus();
    expect(restart).toHaveAccessibleDescription(waitForCheckReason);
    fireEvent.keyDown(restart, { key: "Enter" });
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(fakes.restarts).toHaveLength(0);
  });
});
