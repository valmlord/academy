import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LessonLayoutContext,
  type LessonLayoutContextValue,
} from "@/components/lesson/lesson-layout-context";
import type { CheckBarActions, CheckBarOptions } from "@/lib/check-bar/machine";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import { isNothingToRun } from "@/lib/check-bar/status-line";
import type { CheckStateResult } from "@/lib/check-run/reads";
import type { StartCheckResult } from "@/lib/check-run/start-entry";
import {
  checkResultPendingReason,
  checkRunnerErrorStatus,
  checkRunningStatus,
  checkStreamFailedStatus,
  checksFinishedReason,
  checksPassedStatus,
  environmentStartingReason,
  lessonNotPassedStatus,
  openResultsLabel,
  runChecksLabel,
  startEnvironmentFirstReason,
  toEnvironmentLabel,
  waitForCheckReason,
} from "@/lib/copy";
import type { CheckStateView } from "@/lib/progress/check-state";
import { browserClock } from "@/lib/terminal/machine";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import {
  FakeStream,
  finishedState,
  idleState,
  runningState,
  stateResult,
  T1,
} from "@/test/check-bar-machine";
import { Deferred, settle } from "@/test/terminal-machine";
import { CheckBarPanel } from "./check-bar-panel";

// CB (#416): the check bar region over a real CheckBarMachine and StatusTextGap, with fake server
// actions and a fake stream opener; the layout context is a plain value. The machine module is
// wrapped only to record the options each machine is built with.

const built = vi.hoisted((): CheckBarOptions[] => []);

vi.mock("@/lib/check-bar/machine", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/check-bar/machine")>();
  return {
    ...real,
    CheckBarMachine: vi.fn(function (options: CheckBarOptions) {
      built.push(options);
      return new real.CheckBarMachine(options);
    }),
  };
});

// Not the defaults (150, 5), so a hard-coded default goes red.
const GAP_MS = 300;
const RECONNECT_ATTEMPTS = 2;

function layoutValue(overrides: Partial<LessonLayoutContextValue> = {}): LessonLayoutContextValue {
  return {
    activePane: "lesson",
    showPane: () => undefined,
    environmentAttention: null,
    setEnvironmentAttention: () => undefined,
    checkEnvironment: "running",
    setCheckEnvironment: () => undefined,
    openCheckResults: null,
    setOpenCheckResults: () => undefined,
    checkView: null,
    setCheckView: () => undefined,
    ...overrides,
  };
}

/** S3: finished not passed with a closed check, so nothing is left to run. */
function closedState(): CheckStateView {
  return { ...finishedState("a0"), outcome: "not-passed", closedCount: 1 };
}

/** `attemptId` finished with one included check that did not pass: summary 7. */
function endedState(attemptId: string): CheckStateView {
  const state = finishedState(attemptId);
  const latest = state.latestFinishedAttempt;
  if (latest === null) throw new Error("finishedState has no finished run");
  return { ...state, latestFinishedAttempt: { ...latest, includedCheckIds: ["c1"] } };
}

interface BarProps {
  initial: CheckStateResult;
  layout: LessonLayoutContextValue;
}

interface Bar {
  reads: Deferred<CheckStateResult>[];
  starts: Deferred<StartCheckResult>[];
  streams: FakeStream[];
  rerender(changes: Partial<BarProps>): void;
  unmount(): void;
}

function renderBar({
  initial = stateResult(idleState()),
  layout = layoutValue(),
  isStrict = false,
}: Partial<BarProps> & { isStrict?: boolean } = {}): Bar {
  const reads: Deferred<CheckStateResult>[] = [];
  const starts: Deferred<StartCheckResult>[] = [];
  const streams: FakeStream[] = [];
  const next = <T,>(queue: Deferred<T>[]): Promise<T> => {
    const deferred = new Deferred<T>();
    queue.push(deferred);
    return deferred.promise;
  };
  const actions: CheckBarActions = {
    readCheckState: () => next(reads),
    startCheck: () => next(starts),
  };
  const openStream: OpenCheckStream = (attemptId, handlers) => {
    const stream = new FakeStream(attemptId, handlers);
    streams.push(stream);
    return stream;
  };
  const tree = (props: BarProps): ReactElement => {
    const bar = (
      <LessonLayoutContext value={props.layout}>
        <CheckBarPanel
          actions={actions}
          openStream={openStream}
          initial={props.initial}
          gapMs={GAP_MS}
          reconnectAttempts={RECONNECT_ATTEMPTS}
        />
      </LessonLayoutContext>
    );
    return isStrict ? <StrictMode>{bar}</StrictMode> : bar;
  };
  let current: BarProps = { initial, layout };
  const view = render(tree(current));
  return {
    reads,
    starts,
    streams,
    rerender: (changes) => {
      current = { ...current, ...changes };
      view.rerender(tree(current));
    },
    unmount: view.unmount,
  };
}

async function answer<T>(queue: Deferred<T>[], value: T): Promise<void> {
  const pending = queue.at(-1);
  if (pending === undefined) throw new Error("no call to answer");
  await act(async () => pending.resolve(value));
}

function lastStream(bar: Bar): FakeStream {
  const stream = bar.streams.at(-1);
  if (stream === undefined) throw new Error("no stream opened");
  return stream;
}

function statusText(): string {
  return screen.getByRole("status").textContent ?? "";
}

function runButton(): HTMLElement {
  return screen.getByRole("button", { name: runChecksLabel });
}

function advance(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

beforeEach(() => {
  built.length = 0;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CheckBarPanel", () => {
  it("CB1 renders the nothing-to-run text and its reason in the server HTML (B2, AC21)", () => {
    const html = renderToString(
      <CheckBarPanel
        actions={{ readCheckState: vi.fn(), startCheck: vi.fn() }}
        openStream={vi.fn()}
        initial={stateResult(closedState())}
        gapMs={GAP_MS}
        reconnectAttempts={RECONNECT_ATTEMPTS}
      />,
    );

    const page = document.createElement("div");
    page.innerHTML = html;
    expect(page.querySelector('[role="status"]')?.textContent).toBe(lessonNotPassedStatus(0, 1));
    const button = page.querySelector("button");
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    const reasonId = button?.getAttribute("aria-describedby") ?? "";
    expect(page.querySelector(`[id="${reasonId}"]`)?.textContent).toBe(checksFinishedReason);
    expect(page.querySelectorAll("button")).toHaveLength(1);
  });

  it("CB2 starts a run on a press and times it from its server start (B4, AC28)", async () => {
    vi.setSystemTime(T1.getTime() + 72_000);
    const bar = renderBar();
    runButton().focus();

    fireEvent.click(runButton());
    expect(bar.starts).toHaveLength(1);
    expect(runButton()).toHaveAccessibleDescription(waitForCheckReason);
    await answer(bar.starts, { kind: "started", attemptId: "a1" });
    expect(lastStream(bar).attemptId).toBe("a1");
    expect(statusText()).toBe(checkRunningStatus);
    expect(screen.queryByRole("timer")).toBeNull();
    await answer(bar.reads, stateResult(runningState("a1", { startedAt: T1 })));

    expect(screen.getByRole("timer")).toHaveTextContent("1:12");
    advance(1000);
    expect(screen.getByRole("timer")).toHaveTextContent("1:13");
    expect(runButton()).toHaveFocus();
  });

  it("CB3 keeps an aria-disabled run button focusable, described and inert (AC5)", () => {
    const bar = renderBar({ layout: layoutValue({ checkEnvironment: "starting" }) });

    runButton().focus();
    fireEvent.click(runButton());

    expect(runButton()).toHaveFocus();
    expect(runButton()).not.toHaveAttribute("disabled");
    expect(runButton()).toHaveAttribute("aria-disabled", "true");
    expect(runButton()).toHaveAccessibleDescription(environmentStartingReason);
    expect(bar.starts).toHaveLength(0);
  });

  it.each([
    { id: "CB4a", environment: "starting", reason: environmentStartingReason, isShown: false },
    { id: "CB4b", environment: "not-running", reason: startEnvironmentFirstReason, isShown: true },
    { id: "CB4c", environment: "running", reason: null, isShown: false },
  ] as const)(
    "$id reads the $environment environment from the layout for its reason and button (R1)",
    ({ environment, reason, isShown }) => {
      renderBar({ layout: layoutValue({ checkEnvironment: environment }) });

      if (reason === null) expect(runButton()).not.toHaveAttribute("aria-describedby");
      else expect(runButton()).toHaveAccessibleDescription(reason);
      expect(screen.queryByRole("button", { name: toEnvironmentLabel }) !== null).toBe(isShown);
    },
  );

  it("CB5 sets the end text one gap after the running text, with the results (B19)", async () => {
    const openCheckResults = vi.fn();
    const bar = renderBar({
      initial: stateResult(runningState("a1")),
      layout: layoutValue({ openCheckResults }),
    });
    lastStream(bar).open();
    expect(statusText()).toBe(checkRunningStatus);
    advance(100);

    act(() => lastStream(bar).event({ type: "end", status: "failed", finishedAt: T1 }));
    await answer(bar.reads, stateResult(endedState("a1")));

    expect(statusText()).toBe(checkRunningStatus);
    fireEvent.click(screen.getByRole("button", { name: openResultsLabel }));
    expect(openCheckResults).toHaveBeenCalledTimes(1);
    advance(GAP_MS - 100 - 1);
    expect(statusText()).toBe(checkRunningStatus);
    advance(1);
    expect(statusText()).toBe(checksPassedStatus(0, 1));
  });

  it("CB6 draws the results button on load only once the tab sets its action (AC7, AC21)", () => {
    const bar = renderBar({ initial: stateResult(closedState()) });
    expect(screen.queryByRole("button", { name: openResultsLabel })).toBeNull();
    const openCheckResults = vi.fn();

    bar.rerender({ layout: layoutValue({ openCheckResults }) });

    fireEvent.click(screen.getByRole("button", { name: openResultsLabel }));
    expect(openCheckResults).toHaveBeenCalledTimes(1);
  });

  it("CB7 gives up after the server's reconnect attempts, not the default (B15)", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    lastStream(bar).open();

    act(() => lastStream(bar).serverClose());
    for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt += 1) {
      advance(2000);
      act(() => lastStream(bar).fail());
    }

    expect(bar.streams).toHaveLength(1 + RECONNECT_ATTEMPTS);
    expect(statusText()).toBe(checkStreamFailedStatus);
    expect(runButton()).toHaveAccessibleDescription(checkResultPendingReason);
  });

  it("CB8 reports a session expired on the stream once, after the callback (B35)", async () => {
    const onExpired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    const bar = renderBar({ initial: stateResult(runningState("a1")) });

    act(() => lastStream(bar).refuse(401));
    expect(onExpired).not.toHaveBeenCalled();
    await act(settle);

    expect(onExpired).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  });

  it("CB9 sends no expiry event when the page unmounts before it goes out", async () => {
    const onExpired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    const bar = renderBar({ initial: stateResult(runningState("a1")) });

    act(() => lastStream(bar).refuse(401));
    bar.unmount();
    await settle();

    expect(onExpired).not.toHaveBeenCalled();
    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  });

  it("CB10 closes the followed stream on unmount", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    const stream = lastStream(bar);

    bar.unmount();

    expect(stream.closeCalls).toBe(1);
  });

  it("CB11 opens no stream for a start answered after unmount", async () => {
    const bar = renderBar();
    fireEvent.click(runButton());

    bar.unmount();
    await answer(bar.starts, { kind: "started", attemptId: "a1" });

    expect(bar.streams).toHaveLength(0);
  });

  it("CB12 keeps one live machine through React's development remount (StrictMode)", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")), isStrict: true });

    expect(bar.streams.map((stream) => stream.closeCalls)).toEqual([1, 0]);
    act(() => bar.streams[0]?.event({ type: "end", status: "passed", finishedAt: T1 }));
    expect(bar.reads).toHaveLength(0);
    expect(statusText()).toBe(checkRunningStatus);
  });

  it("CB13 builds its machine with the nothing-to-run rule itself and the browser clock", () => {
    renderBar();

    expect(built).toHaveLength(1);
    expect(built[0]?.isNothingToRun).toBe(isNothingToRun);
    expect(built[0]?.clock).toBe(browserClock);
    expect(built[0]?.reconnectAttempts).toBe(RECONNECT_ATTEMPTS);
  });

  it("CB14 keeps its machine and line when a refresh renders a new check-state read", () => {
    const bar = renderBar();

    bar.rerender({ initial: stateResult(runningState("a2")) });

    expect(built).toHaveLength(1);
    expect(bar.streams).toHaveLength(0);
    expect(statusText()).toBe("");
  });

  it("CB15 shows 0:00 while the browser's clock is behind the run's server start", () => {
    vi.setSystemTime(T1.getTime() - 5000);

    renderBar({ initial: stateResult(runningState("a1", { startedAt: T1 })) });

    expect(screen.getByRole("timer")).toHaveTextContent("0:00");
  });

  it("CB16 leaves no timer running once unmounted, the gap's included", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    lastStream(bar).open();
    act(() => lastStream(bar).serverClose());
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    bar.unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("CB17 empties the line, then sets an equal answer again a gap later (B33)", async () => {
    const bar = renderBar();
    fireEvent.click(runButton());
    await answer(bar.starts, { kind: "failed" });
    expect(statusText()).toBe(checkRunnerErrorStatus);
    advance(GAP_MS);

    fireEvent.click(runButton());
    await answer(bar.starts, { kind: "failed" });

    expect(statusText()).toBe("");
    advance(GAP_MS);
    expect(statusText()).toBe(checkRunnerErrorStatus);
  });

  it("CB18 shows no line, results or timer when the load could not read the state (AC113)", () => {
    renderBar({
      initial: { kind: "failed" },
      layout: layoutValue({ openCheckResults: vi.fn() }),
    });

    expect(statusText()).toBe("");
    expect(runButton()).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByRole("button", { name: openResultsLabel })).toBeNull();
    expect(screen.queryByRole("timer")).toBeNull();
  });

  it("CB19 shows the result as unavailable when the session ends during a run (B35)", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    lastStream(bar).open();

    act(() => lastStream(bar).refuse(401));
    advance(GAP_MS);

    expect(statusText()).toBe(checkStreamFailedStatus);
    expect(runButton()).toHaveAccessibleDescription(checkResultPendingReason);
    expect(screen.queryByRole("timer")).toBeNull();
  });

  it("CB20 leaves the line as it is when the session ends with no run followed (B35)", async () => {
    const bar = renderBar();
    fireEvent.click(runButton());

    await answer(bar.starts, { kind: "unauthenticated" });
    advance(GAP_MS);

    expect(statusText()).toBe("");
  });

  it("CB21 reports a session already gone on load once, through React's remount (S2)", async () => {
    const onExpired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    try {
      renderBar({ initial: { kind: "unauthenticated" }, isStrict: true });
      await act(settle);
      advance(GAP_MS);

      expect(onExpired).toHaveBeenCalledTimes(1);
      expect(built).toHaveLength(2);
      expect(statusText()).toBe("");
      expect(runButton()).not.toHaveAttribute("aria-disabled");
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    }
  });
});
