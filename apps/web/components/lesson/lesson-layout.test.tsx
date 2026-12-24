import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactElement, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { CheckBarPanel } from "@/components/check-bar/check-bar-panel";
import { EnvironmentPanel } from "@/components/environment/environment-panel";
import { SHOW_PANE_EVENT } from "@/components/region-cycle";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  actionsMenuLabel,
  checkRegionHeading,
  checkRunningStatus,
  environmentStartingReason,
  openResultsLabel,
  resetConfirmLabel,
  resetDialogTitle,
  resetWorkspaceLabel,
  restartEnvironmentLabel,
  runChecksLabel,
  splitHandleLabel,
  startEnvironmentFirstReason,
  toEnvironmentLabel,
  waitForCheckReason,
} from "@/lib/copy";
import type { CheckStateView } from "@/lib/progress/check-state";
import { finishedState, idleState, stateResult } from "@/test/check-bar-machine";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import { FakeWebSocket, FakeXterm, fakePanelActions, type PanelActions } from "@/test/panel-fakes";
import type { Deferred } from "@/test/terminal-machine";
import { LessonLayout } from "./lesson-layout";
import { type LessonLayoutContextValue, useLessonLayout } from "./lesson-layout-context";
import { LESSON_PANE_IDS } from "./lesson-panels";
import { PaneSwitch } from "./pane-switch";

// LL1-LL4 (#106 design 7.1): the layout's context, its show-pane listener, its observer and the split value.
// LL5-LL9 (#416): the check bar's place, and what it shares with the panes through the context.
// LL10-LL13 (#420): a check run and the actions menu, over both real panels and their machines.
// LL14-LL16 (#447): a focused check bar control that a resize of the root moved out of the viewport.

const lessonPane = (
  <section id={LESSON_PANE_IDS.lesson} data-region data-pane="lesson" data-testid="lesson">
    <PaneSwitch />
    <button type="button">lesson</button>
  </section>
);

const environmentPane = (
  <section id={LESSON_PANE_IDS.environment} data-region data-pane="environment">
    <button type="button">environment</button>
  </section>
);

function layoutRoot(): HTMLElement {
  const element = document.querySelector<HTMLElement>(".lesson-layout");
  if (element === null) throw new Error("no lesson layout");
  return element;
}

async function answer<T>(queue: Deferred<T>[], value: T): Promise<void> {
  const pending = queue.at(-1);
  if (pending === undefined) throw new Error("no call to answer");
  await act(async () => pending.resolve(value));
}

/** The check bar with actions that never answer: these tests do not press its run button. */
function checkBar(
  initial: CheckStateResult = stateResult(idleState()),
  openStream: OpenCheckStream = () => ({ close: () => undefined }),
): ReactElement {
  return (
    <CheckBarPanel
      actions={{
        readCheckState: () => new Promise(() => undefined),
        startCheck: () => new Promise(() => undefined),
      }}
      openStream={openStream}
      initial={initial}
      readId={crypto.randomUUID()}
      gapMs={150}
      reconnectAttempts={5}
      quizHref={null}
      refreshPage={() => undefined}
    />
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
  pane: ReactElement;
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
    pane: <Probe />,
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

/** Renders the layout with a check bar that holds one control and returns that control. */
function renderWithCheckControl(): HTMLElement {
  render(
    <LessonLayout
      lesson={lessonPane}
      checks={
        <section className="check-bar">
          <button type="button">check control</button>
        </section>
      }
      environment={environmentPane}
    />,
  );
  return screen.getByRole("button", { name: "check control" });
}

// jsdom has no layout and no scrollIntoView, so the box and the scroll are set on the element itself.
function stubScrollIntoView(element: HTMLElement): Mock<HTMLElement["scrollIntoView"]> {
  const scrollIntoView = vi.fn<HTMLElement["scrollIntoView"]>();
  element.scrollIntoView = scrollIntoView;
  return scrollIntoView;
}

// Any size: the decision reads only the top and bottom edges.
const BOX_SIZE_PX = 36;

function placeTopAt(element: HTMLElement, top: number): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, BOX_SIZE_PX, BOX_SIZE_PX),
  );
}

function notifyRootResize(): void {
  const observer = RecordingResizeObserver.instances.find((instance) =>
    instance.observed.includes(layoutRoot()),
  );
  if (observer === undefined) throw new Error("nothing observes the layout root");
  act(() => observer.callback([], observer));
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
  it("names the environment tab stopped once the panel reports a stop (LL1)", async () => {
    const fakes = fakePanelActions();
    render(
      <LessonLayout
        lesson={lessonPane}
        environment={
          <EnvironmentPanel
            actions={fakes.actions}
            createTerminal={(options) => new FakeXterm(options)}
            courseHref="/courses/c1"
            reconnectAttempts={5}
            startSlowSeconds={7}
            statusTextGapMs={150}
          />
        }
      />,
    );
    await answer(fakes.peeks, { kind: "running", outcome: "running", isVolumeRecreated: false });
    await answer(fakes.opens, { kind: "ticket", ticket: "t", renewInMs: null });
    const socket = FakeWebSocket.instances.at(-1);
    if (socket === undefined) throw new Error("no socket");
    act(() => socket.receive({ t: "attached", resumed: false }));

    act(() => socket.closedBy(4002));
    await answer(fakes.peeks, { kind: "stopped" });

    expect(
      within(screen.getByTestId("lesson")).getByRole("tab", { name: "Окружение остановлено" }),
    ).toBeInTheDocument();
  });

  it("shows the pane a show-pane event names and ignores any other detail (LL2)", () => {
    render(<LessonLayout lesson={lessonPane} environment={environmentPane} />);

    act(() => {
      layoutRoot().dispatchEvent(
        new CustomEvent(SHOW_PANE_EVENT, { detail: { pane: "environment" } }),
      );
    });
    expect(layoutRoot()).toHaveAttribute("data-active-pane", "environment");

    for (const event of [
      new CustomEvent(SHOW_PANE_EVENT, { detail: { pane: "x" } }),
      new CustomEvent(SHOW_PANE_EVENT, { detail: {} }),
      new CustomEvent(SHOW_PANE_EVENT, { detail: null }),
      new Event(SHOW_PANE_EVENT),
    ]) {
      act(() => {
        layoutRoot().dispatchEvent(event);
      });
      expect(layoutRoot()).toHaveAttribute("data-active-pane", "environment");
    }
  });

  it("U-layout inside the step frame's main renders a div root, so the page keeps one main and the pane events", () => {
    render(
      <main id="main" tabIndex={-1}>
        <LessonLayout lesson={lessonPane} environment={environmentPane} />
      </main>,
    );
    const root = layoutRoot();

    act(() => {
      within(root)
        .getByRole("button", { name: "environment" })
        .dispatchEvent(
          new CustomEvent(SHOW_PANE_EVENT, { bubbles: true, detail: { pane: "environment" } }),
        );
    });

    expect(document.querySelectorAll("main")).toHaveLength(1);
    expect(root.tagName).toBe("DIV");
    expect(root).not.toHaveAttribute("id");
    expect(root).not.toHaveAttribute("tabindex");
    expect(root).toHaveAttribute("data-active-pane", "environment");
  });

  it("disconnects its observer of the layout root on unmount (LL3)", () => {
    const { unmount } = render(<LessonLayout lesson={lessonPane} environment={environmentPane} />);
    const element = layoutRoot();

    unmount();

    const observer = RecordingResizeObserver.instances.find((instance) =>
      instance.observed.includes(element),
    );
    expect(observer?.isDisconnected).toBe(true);
  });

  it("moves the split with the keys and applies it to the layout (LL4)", () => {
    render(<LessonLayout lesson={lessonPane} environment={environmentPane} />);
    const separator = screen.getByRole("separator", { name: splitHandleLabel });
    separator.focus();

    fireEvent.keyDown(separator, { key: "ArrowRight" });
    expect(separator).toHaveAttribute("aria-valuenow", "55");
    expect(layoutRoot().style.getPropertyValue("--split-left")).toBe("55%");

    fireEvent.keyDown(separator, { key: "Enter" });
    expect(layoutRoot().style.getPropertyValue("--split-left")).toBe("50%");
  });

  it("closes the handle's tooltip on Escape while focus is elsewhere (WCAG 1.4.13)", () => {
    render(<LessonLayout lesson={lessonPane} environment={environmentPane} />);
    const separator = screen.getByRole("separator", { name: splitHandleLabel });
    fireEvent.pointerEnter(separator);
    const tip = screen.getByRole("tooltip");
    expect(tip).toBeVisible();

    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(tip).not.toBeVisible();
    expect(document.activeElement).toBe(document.body);
  });

  it("LL5 puts the check bar after the lesson pane and before the handle (Layout)", () => {
    render(
      <LessonLayout
        lesson={lessonPane}
        checks={<section data-testid="checks" />}
        environment={environmentPane}
      />,
    );

    expect(
      Array.from(layoutRoot().children).map(
        (child) => child.getAttribute("data-testid") ?? child.getAttribute("role") ?? child.id,
      ),
    ).toEqual(["lesson", "checks", "separator", LESSON_PANE_IDS.environment]);
  });

  it("LL6 gives the check bar the environment panel's state for its R1 reason (B20)", async () => {
    const fakes = fakePanelActions();
    render(
      <LessonLayout
        lesson={lessonPane}
        checks={checkBar()}
        environment={environmentPanel(fakes)}
      />,
    );
    expect(runButton()).toHaveAccessibleDescription(environmentStartingReason);

    await reachStopped(fakes);

    expect(runButton()).toHaveAccessibleDescription(startEnvironmentFirstReason);
  });

  it("LL7 the environment button shows that pane and focuses its status action (AC8)", async () => {
    const fakes = fakePanelActions();
    render(
      <LessonLayout
        lesson={lessonPane}
        checks={checkBar()}
        environment={environmentPanel(fakes)}
      />,
    );
    await reachStopped(fakes);

    fireEvent.click(screen.getByRole("button", { name: toEnvironmentLabel }));

    expect(layoutRoot()).toHaveAttribute("data-active-pane", "environment");
    expect(document.activeElement).toHaveAttribute("data-status-action");
  });

  it("LL8 keeps the results action a pane sets and calls it only on a press (#409)", () => {
    const openCheckResults = vi.fn();
    function ResultsTab(): null {
      const setOpenCheckResults = useLessonLayout()?.setOpenCheckResults;
      useEffect(() => setOpenCheckResults?.(openCheckResults), [setOpenCheckResults]);
      return null;
    }
    const closed: CheckStateView = {
      ...finishedState("a0"),
      outcome: "not-passed",
      closedCount: 1,
    };
    render(
      <LessonLayout
        lesson={<ResultsTab />}
        checks={checkBar(stateResult(closed))}
        environment={environmentPane}
      />,
    );
    expect(openCheckResults).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: openResultsLabel }));

    expect(openCheckResults).toHaveBeenCalledTimes(1);
  });

  it("LL9 reads the environment as starting until the environment panel reports (B20)", () => {
    render(<LessonLayout lesson={lessonPane} checks={checkBar()} environment={environmentPane} />);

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
      <LessonLayout
        lesson={lessonPane}
        checks={checkBar(stateResult(idleState()), openStream)}
        environment={environmentPanel(fakes, terminals)}
      />,
    );
    await reachRunning(fakes);
    const dialog = await openResetDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: resetConfirmLabel }));

    await answer(fakes.resets, { kind: "check-running", runningAttemptId: "a7" });

    await waitFor(() => expect(actionsTrigger()).toHaveFocus());
    expect(followed).toEqual(["a7"]);
    const bar = screen.getByRole("region", { name: checkRegionHeading });
    expect(within(bar).getByRole("status")).toHaveTextContent(checkRunningStatus);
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
      <LessonLayout
        lesson={probe.pane}
        checks={checkBar()}
        environment={environmentPanel(fakes)}
      />,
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
      <LessonLayout
        lesson={probe.pane}
        checks={checkBar()}
        environment={environmentPanel(fakes)}
      />,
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
      <LessonLayout
        lesson={probe.pane}
        checks={checkBar()}
        environment={environmentPanel(fakes)}
      />,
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

  it.each([
    ["below", () => window.innerHeight - BOX_SIZE_PX + 1],
    ["above", () => -1],
  ])(
    "LL14 scrolls a focused check bar control that a resize left partly %s the viewport back into view (#447)",
    (_, top) => {
      const control = renderWithCheckControl();
      const scrollIntoView = stubScrollIntoView(control);
      control.focus();
      placeTopAt(control, top());

      notifyRootResize();

      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
    },
  );

  it("LL15 leaves the page alone on a resize while the focused check bar control is in view (#447)", () => {
    const control = renderWithCheckControl();
    const scrollIntoView = stubScrollIntoView(control);
    control.focus();
    placeTopAt(control, window.innerHeight - BOX_SIZE_PX);

    notifyRootResize();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("LL16 leaves the page alone on a resize when focus is outside the check bar (#447)", () => {
    renderWithCheckControl();
    const outside = screen.getByRole("button", { name: "environment" });
    const scrollIntoView = stubScrollIntoView(outside);
    outside.focus();
    placeTopAt(outside, window.innerHeight - BOX_SIZE_PX + 1);

    notifyRootResize();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
