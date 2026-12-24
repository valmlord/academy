import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { focusAfterCheckStateRetry } from "@/components/lesson/check-state-error";
import {
  LessonLayoutContext,
  type LessonLayoutContextValue,
} from "@/components/lesson/lesson-layout-context";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import type { CheckBarActions, CheckBarMachine, CheckBarOptions } from "@/lib/check-bar/machine";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import { isNothingToRun } from "@/lib/check-bar/status-line";
import type { CheckStateResult } from "@/lib/check-run/reads";
import type { StartCheckResult } from "@/lib/check-run/start-entry";
import {
  checkMaintenanceStatus,
  checkRegionHeading,
  checkResultPendingReason,
  checkRunnerErrorStatus,
  checkRunningStatus,
  checkStreamFailedStatus,
  checkStreamLostStatus,
  checksFinishedReason,
  checksPassedStatus,
  environmentStartingReason,
  lessonNotPassedStatus,
  lessonPassedStatus,
  openQuizLabel,
  openResultsLabel,
  quizLeftStatus,
  reconnectLabel,
  runChecksLabel,
  sessionExpiredMessage,
  signInAgainFirstReason,
  signInAgainLabel,
  startEnvironmentFirstReason,
  toEnvironmentLabel,
  waitForCheckReason,
} from "@/lib/copy";
import type { CheckStateView, CheckView } from "@/lib/progress/check-state";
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
import { Notifications } from "../notifications";
import { CheckBarPanel } from "./check-bar-panel";

// CB (#416): the check bar region over a real CheckBarMachine and StatusTextGap, with fake server
// actions and a fake stream opener; the layout context is a plain value. The machine module is
// wrapped only to record the options each machine is built with.

const built = vi.hoisted((): CheckBarOptions[] => []);
const machines = vi.hoisted((): CheckBarMachine[] => []);

vi.mock("@/lib/check-bar/machine", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/check-bar/machine")>();
  return {
    ...real,
    CheckBarMachine: vi.fn(function (options: CheckBarOptions) {
      built.push(options);
      const machine = new real.CheckBarMachine(options);
      machines.push(machine);
      return machine;
    }),
  };
});

// Wrapped only to see that the retry outcome still reaches it (CB13); it behaves as the real one.
vi.mock("@/components/lesson/check-state-error", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/lesson/check-state-error")>();
  return { ...real, focusAfterCheckStateRetry: vi.fn(real.focusAfterCheckStateRetry) };
});

// Notifications, rendered beside the bar by CB44-CB48, builds its sign-in link from these.
vi.mock("next/navigation", () => ({
  usePathname: () => "/courses/c1/lessons/l1",
  useSearchParams: () => new URLSearchParams("tab=task"),
}));

// Not the defaults (150, 5), so a hard-coded default goes red.
const GAP_MS = 300;
const RECONNECT_ATTEMPTS = 2;
const QUIZ_HREF = "/courses/c1/lessons/l1/quiz";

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
    attachCheckRun: () => undefined,
    setAttachCheckRun: () => undefined,
    retryCheckStateRead: () => undefined,
    setRetryCheckStateRead: () => undefined,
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

/** `attemptId` finished with one included check, and nothing is left to run (S3): summary 6. */
function closedEndState(attemptId: string): CheckStateView {
  return { ...endedState(attemptId), outcome: "not-passed", closedCount: 1 };
}

const GREEN_CHECK: CheckView = {
  checkId: "c1",
  kind: "command",
  title: "Check",
  timeoutSec: 30,
  isCounted: true,
  spendsTokens: false,
  maxSpendUsd: null,
  failedCount: 0,
  attemptLimit: null,
  mentorAfter: null,
  hasPassed: true,
  isClosed: false,
  isInNextRun: true,
  latestResult: null,
};

/** `attemptId` finished with the one check of the lesson passed: summary 5. */
function passedState(attemptId: string): CheckStateView {
  return { ...endedState(attemptId), outcome: "passed", passedCount: 1, checks: [GREEN_CHECK] };
}

/** `attemptId` finished green and only the quiz keeps the lesson from being passed. */
function quizLeftState(attemptId: string): CheckStateView {
  const quiz: CheckView = {
    ...GREEN_CHECK,
    checkId: "q1",
    kind: "quiz",
    hasPassed: false,
    isInNextRun: false,
  };
  return {
    ...endedState(attemptId),
    checks: [GREEN_CHECK, quiz],
    passedCount: 1,
    countedCount: 2,
  };
}

let readIdCount = 0;

/** A read id no earlier render of this file used: a load, not a restored page. */
function freshReadId(): string {
  readIdCount += 1;
  return `read-${readIdCount}`;
}

interface BarProps {
  initial: CheckStateResult;
  layout: LessonLayoutContextValue;
  readId: string;
  quizHref: string | null;
  refreshPage: () => void;
}

interface Bar {
  reads: Deferred<CheckStateResult>[];
  starts: Deferred<StartCheckResult>[];
  streams: FakeStream[];
  /** The page refresh the bar was first rendered with. */
  refreshPage: Mock<() => void>;
  rerender(changes: Partial<BarProps>): void;
  unmount(): void;
}

function renderBar({
  initial = stateResult(idleState()),
  layout = layoutValue(),
  isStrict = false,
  readId = freshReadId(),
  quizHref = QUIZ_HREF,
  refreshPage = vi.fn<() => void>(),
  withNotifications = false,
}: Omit<Partial<BarProps>, "refreshPage"> & {
  refreshPage?: Mock<() => void>;
  isStrict?: boolean;
  withNotifications?: boolean;
} = {}): Bar {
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
          readId={props.readId}
          gapMs={GAP_MS}
          reconnectAttempts={RECONNECT_ATTEMPTS}
          quizHref={props.quizHref}
          refreshPage={props.refreshPage}
        />
      </LessonLayoutContext>
    );
    const page = withNotifications ? (
      <>
        <Notifications />
        {bar}
      </>
    ) : (
      bar
    );
    return isStrict ? <StrictMode>{page}</StrictMode> : page;
  };
  if (withNotifications) {
    // The notifications mount read finds a live session, so only the events show the alert.
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(JSON.stringify({ session: {} }), { status: 200 }),
    );
  }
  let current: BarProps = { initial, layout, readId, quizHref, refreshPage };
  const view = render(tree(current));
  return {
    reads,
    starts,
    streams,
    refreshPage,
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

/** The bar's own status line: Notifications, rendered beside it, has a status container too. */
function statusText(): string {
  const bar = screen.getByRole("region", { name: checkRegionHeading });
  return within(bar).getByRole("status").textContent ?? "";
}

function runButton(): HTMLElement {
  return screen.getByRole("button", { name: runChecksLabel });
}

function advance(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function buttonNames(): string[] {
  return screen.getAllByRole("button").map((element) => element.textContent ?? "");
}

function changeVisibility(isHidden: boolean): void {
  vi.spyOn(document, "hidden", "get").mockReturnValue(isHidden);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

/** The waiting text lands, then a whole gap passes, so the next text is set at once. */
function letTextLand(): void {
  advance(2 * GAP_MS);
}

/** A followed run's first connection is answered 404: summary 3 with the reconnect action. */
function toNotFound(bar: Bar): void {
  act(() => lastStream(bar).refuse(404));
  letTextLand();
}

/** The followed run a1 ends with summary 7 set, and a gap passes. */
async function toEnded(bar: Bar): Promise<void> {
  lastStream(bar).open();
  act(() => lastStream(bar).event({ type: "end", status: "failed", finishedAt: T1 }));
  await answer(bar.reads, stateResult(endedState("a1")));
  letTextLand();
}

/** A press refused with nothing left to run, its refusal read pending. */
async function pressRefused(bar: Bar): Promise<void> {
  fireEvent.click(runButton());
  await answer(bar.starts, { kind: "refused", reason: "no-check-in-next-run" });
}

const UNAUTHENTICATED: CheckStateResult = { kind: "unauthenticated" };

/** Another part of the page reports the session gone: Notifications shows its alert. */
function showAlertByPlainEvent(): void {
  act(() => {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  });
}

function alertTitle(): Element {
  const title = screen.getByRole("alert").querySelector('[data-slot="alert-title"]');
  if (title === null) throw new Error("the session alert has no title");
  return title;
}

/** Records every change of the alert title's text from now on; read with `takeRecords()`. */
function observeTitle(): MutationObserver {
  const observer = new MutationObserver(() => undefined);
  observer.observe(alertTitle(), { childList: true, characterData: true, subtree: true });
  return observer;
}

function advanceFrames(count: number): void {
  for (let frame = 0; frame < count; frame += 1) {
    act(() => {
      vi.advanceTimersToNextFrame();
    });
  }
}

beforeEach(() => {
  built.length = 0;
  machines.length = 0;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("CheckBarPanel", () => {
  it("CB1 renders the nothing-to-run text and its reason in the server HTML (B2, AC21)", () => {
    const html = renderToString(
      <CheckBarPanel
        actions={{ readCheckState: vi.fn(), startCheck: vi.fn() }}
        openStream={vi.fn()}
        initial={stateResult(closedState())}
        readId={freshReadId()}
        gapMs={GAP_MS}
        reconnectAttempts={RECONNECT_ATTEMPTS}
        quizHref={null}
        refreshPage={vi.fn()}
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
    const onRetryOutcome = built[0]?.onRetryOutcome;
    vi.mocked(focusAfterCheckStateRetry).mockClear();
    act(() => onRetryOutcome?.("failed"));
    expect(focusAfterCheckStateRetry).toHaveBeenCalledTimes(1);
    expect(focusAfterCheckStateRetry).toHaveBeenCalledWith("failed");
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

  it("CB20b keeps focus on a pressed run button answered 401 and gives it the sign-in reason (B35)", async () => {
    const bar = renderBar();
    runButton().focus();
    fireEvent.click(runButton());

    await answer(bar.starts, { kind: "unauthenticated" });

    expect(runButton()).toHaveFocus();
    expect(runButton()).toHaveAttribute("aria-disabled", "true");
    expect(runButton()).toHaveAccessibleDescription(signInAgainFirstReason);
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
      expect(runButton()).toHaveAttribute("aria-disabled", "true");
      expect(runButton()).toHaveAccessibleDescription(signInAgainFirstReason);
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    }
  });
  it.each([
    {
      id: "CB22a",
      why: "a reconnect cycle gave up",
      reach: (bar: Bar) => {
        lastStream(bar).open();
        act(() => lastStream(bar).serverClose());
        for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt += 1) {
          advance(2000);
          act(() => lastStream(bar).fail());
        }
      },
    },
    { id: "CB22b", why: "a 404", reach: (bar: Bar) => toNotFound(bar) },
    {
      id: "CB22c",
      why: "a failed read at the run's end",
      reach: async (bar: Bar) => {
        lastStream(bar).open();
        act(() => lastStream(bar).event({ type: "end", status: "failed", finishedAt: T1 }));
        await answer(bar.reads, { kind: "failed" });
      },
    },
  ])(
    "$id offers the reconnect action right after the run button after $why (B15, B34)",
    async ({ reach }) => {
      const bar = renderBar({ initial: stateResult(runningState("a1")) });

      await reach(bar);

      expect(buttonNames()).toEqual([runChecksLabel, reconnectLabel]);
      expect(runButton()).toHaveAccessibleDescription(checkResultPendingReason);
    },
  );

  it("CB22d offers no reconnect action after the session ends on the stream (B35)", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });

    act(() => lastStream(bar).refuse(401));

    expect(buttonNames()).toEqual([runChecksLabel]);
  });

  it("CB23 reconnects at once on a press and moves focus to the run button (B16, AC24)", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    toNotFound(bar);

    fireEvent.click(button(reconnectLabel));

    expect(bar.streams).toHaveLength(2);
    expect(lastStream(bar).attemptId).toBe("a1");
    expect(statusText()).toBe(checkStreamLostStatus);
    expect(buttonNames()).toEqual([runChecksLabel]);
    expect(runButton()).toHaveFocus();
  });

  it("CB24 gives a cycle that fails at once its two texts a gap apart, focus kept (AC24)", () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    toNotFound(bar);
    button(reconnectLabel).focus();
    fireEvent.click(button(reconnectLabel));

    act(() => lastStream(bar).refuse(404));

    expect(statusText()).toBe(checkStreamLostStatus);
    expect(buttonNames()).toEqual([runChecksLabel, reconnectLabel]);
    advance(GAP_MS - 1);
    expect(statusText()).toBe(checkStreamLostStatus);
    advance(1);
    expect(statusText()).toBe(checkStreamFailedStatus);
    expect(runButton()).toHaveFocus();
  });

  it("CB25a focuses the run button when a found run removes focused reconnect (B8)", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    toNotFound(bar);
    button(reconnectLabel).focus();

    changeVisibility(false);
    await answer(bar.reads, stateResult(runningState("a1")));

    expect(screen.queryByRole("button", { name: reconnectLabel })).toBeNull();
    expect(runButton()).toHaveFocus();
  });

  it("CB25b focuses the run button when the starting environment removes its button (B22)", () => {
    const bar = renderBar({ layout: layoutValue({ checkEnvironment: "not-running" }) });
    button(toEnvironmentLabel).focus();

    bar.rerender({ layout: layoutValue({ checkEnvironment: "starting" }) });

    expect(screen.queryByRole("button", { name: toEnvironmentLabel })).toBeNull();
    expect(runButton()).toHaveFocus();
  });

  it("CB25c focuses the run button when a found run removes the focused results (B8)", async () => {
    const bar = renderBar({
      initial: stateResult(runningState("a1")),
      layout: layoutValue({ openCheckResults: vi.fn() }),
    });
    await toEnded(bar);
    button(openResultsLabel).focus();

    changeVisibility(false);
    await answer(bar.reads, stateResult(runningState("a2")));

    expect(screen.queryByRole("button", { name: openResultsLabel })).toBeNull();
    expect(runButton()).toHaveFocus();
  });

  it("CB25d focuses the run button when an expiry removes focused reconnect (B35)", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    toNotFound(bar);
    button(reconnectLabel).focus();

    changeVisibility(false);
    await answer(bar.reads, { kind: "unauthenticated" });

    expect(screen.queryByRole("button", { name: reconnectLabel })).toBeNull();
    expect(runButton()).toHaveFocus();
  });

  it("CB25e focuses the run button when an expiry removes the focused environment button (B35, AC115 f)", async () => {
    const bar = renderBar({ layout: layoutValue({ checkEnvironment: "not-running" }) });
    button(toEnvironmentLabel).focus();

    changeVisibility(false);
    await answer(bar.reads, { kind: "unauthenticated" });

    expect(screen.queryByRole("button", { name: toEnvironmentLabel })).toBeNull();
    expect(runButton()).toHaveFocus();
    expect(runButton()).toHaveAccessibleDescription(signInAgainFirstReason);
  });

  it("CB26 moves no focus when the removed control did not hold it (ia.md R2)", () => {
    const bar = renderBar({ layout: layoutValue({ checkEnvironment: "not-running" }) });

    bar.rerender({ layout: layoutValue({ checkEnvironment: "starting" }) });

    expect(document.body).toHaveFocus();
  });

  it("CB27 keeps focus on a bar control that stays through a re-render", () => {
    const bar = renderBar({ layout: layoutValue({ checkEnvironment: "not-running" }) });
    button(toEnvironmentLabel).focus();
    const onRunFocus = vi.fn();
    runButton().addEventListener("focus", onRunFocus);

    bar.rerender({ layout: layoutValue({ checkEnvironment: "not-running" }) });

    expect(button(toEnvironmentLabel)).toHaveFocus();
    expect(onRunFocus).not.toHaveBeenCalled();
  });

  it("CB28 re-reads the state when the tab becomes visible, not when it is hidden (B8-B11)", () => {
    const bar = renderBar();

    changeVisibility(true);
    expect(bar.reads).toHaveLength(0);
    changeVisibility(false);

    expect(bar.reads).toHaveLength(1);
  });

  it("CB29 stops listening for visibility changes on unmount", () => {
    const bar = renderBar();
    const machine = machines[0];
    if (machine === undefined) throw new Error("no machine built");
    const becameVisible = vi.spyOn(machine, "becameVisible");

    bar.unmount();
    changeVisibility(false);

    expect(becameVisible).not.toHaveBeenCalled();
  });

  it("CB30 empties an equal end text found on return, then sets it a gap later (B9)", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    await toEnded(bar);
    expect(statusText()).toBe(checksPassedStatus(0, 1));

    changeVisibility(false);
    await answer(bar.reads, stateResult(endedState("a2")));

    expect(statusText()).toBe("");
    advance(GAP_MS);
    expect(statusText()).toBe(checksPassedStatus(0, 1));
  });

  it("CB31 reads nothing on React's development remount, which is no restored page", () => {
    const bar = renderBar({ isStrict: true });

    expect(built).toHaveLength(2);
    expect(bar.reads).toHaveLength(0);
    changeVisibility(false);
    expect(bar.reads).toHaveLength(1);
  });

  it.each([
    {
      id: "CB32a",
      why: "nothing to run",
      read: stateResult(closedState()),
      text: lessonNotPassedStatus(0, 1),
      reason: checksFinishedReason,
    },
    {
      id: "CB32b",
      why: "something to run",
      read: stateResult(idleState()),
      text: checkRunnerErrorStatus,
      reason: null,
    },
    {
      id: "CB32c",
      why: "nothing",
      read: { kind: "failed" },
      text: checkRunnerErrorStatus,
      reason: null,
    },
  ] as const)(
    "$id answers a refused press whose read shows $why (B31)",
    async ({ read, text, reason }) => {
      const bar = renderBar({ layout: layoutValue({ openCheckResults: vi.fn() }) });
      runButton().focus();
      await pressRefused(bar);

      await answer(bar.reads, read);

      expect(statusText()).toBe(text);
      if (reason === null) expect(runButton()).not.toHaveAttribute("aria-disabled");
      else expect(runButton()).toHaveAccessibleDescription(reason);
      expect(button(openResultsLabel)).toBeVisible();
      expect(runButton()).toHaveFocus();
    },
  );

  it("CB33 sets summary 5 again when a refused press finds S12 the line holds (B31)", async () => {
    const passedEnd = passedState("a1");
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    lastStream(bar).open();
    act(() => lastStream(bar).event({ type: "end", status: "passed", finishedAt: T1 }));
    await answer(bar.reads, stateResult(passedEnd));
    letTextLand();
    expect(statusText()).toBe(lessonPassedStatus);
    await pressRefused(bar);

    await answer(bar.reads, stateResult({ ...passedEnd, hasNextRun: false }));

    expect(statusText()).toBe("");
    advance(GAP_MS);
    expect(statusText()).toBe(lessonPassedStatus);
  });

  it("CB34 sets summary 4 again for a second refused press answered the same (B31)", async () => {
    const bar = renderBar();
    await pressRefused(bar);
    await answer(bar.reads, stateResult(idleState()));
    advance(GAP_MS);
    await pressRefused(bar);

    await answer(bar.reads, stateResult(idleState()));

    expect(statusText()).toBe("");
    advance(GAP_MS);
    expect(statusText()).toBe(checkRunnerErrorStatus);
  });

  it("CB35 sets the nothing-to-run text once from the first read after B28 (B29)", async () => {
    const bar = renderBar({ initial: { kind: "failed" } });

    changeVisibility(false);
    await answer(bar.reads, stateResult(closedState()));

    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
    expect(runButton()).toHaveAccessibleDescription(checksFinishedReason);
    advance(GAP_MS);
    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
  });

  it("CB36 sets nothing from the first read after B28 when runs are left (B29)", async () => {
    const bar = renderBar({ initial: { kind: "failed" } });

    changeVisibility(false);
    await answer(bar.reads, stateResult(endedState("a1")));
    advance(GAP_MS);

    expect(statusText()).toBe("");
  });

  it("CB37 announces once the end of a run given up on, found after B28 (B29)", async () => {
    const bar = renderBar({ initial: { kind: "failed" } });
    fireEvent.click(runButton());
    await answer(bar.starts, { kind: "started", attemptId: "a1" });
    await answer(bar.reads, { kind: "failed" });
    toNotFound(bar);
    expect(statusText()).toBe(checkStreamFailedStatus);

    changeVisibility(false);
    await answer(bar.reads, stateResult(closedEndState("a1")));

    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
    advance(GAP_MS);
    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
  });

  it("CB38 answers once a refused press whose read is the first after B28 (B29)", async () => {
    const bar = renderBar({ initial: { kind: "failed" } });
    await pressRefused(bar);

    await answer(bar.reads, stateResult(closedState()));

    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
    advance(GAP_MS);
    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
  });

  it.each([
    {
      id: "CB39a",
      why: "runs are left: no text",
      readId: "read-restored-a",
      read: endedState("a1"),
      text: "",
    },
    {
      id: "CB39b",
      why: "nothing is left: summary 6",
      readId: "read-restored-b",
      read: closedEndState("a1"),
      text: lessonNotPassedStatus(0, 1),
    },
  ])(
    "$id sets a newer end found on a restored page as a load would, $why (Q-S1)",
    async ({ readId, read, text }) => {
      const initial = stateResult(finishedState("a0"));
      renderBar({ initial, readId }).unmount();
      const bar = renderBar({ initial, readId });
      expect(bar.reads).toHaveLength(1);

      await answer(bar.reads, stateResult(read));
      expect(statusText()).toBe(text);
      advance(GAP_MS);

      expect(statusText()).toBe(text);
    },
  );

  it("CB41 follows a run a restored page's read shows going and reads nothing more", () => {
    const initial = stateResult(runningState("a1"));
    renderBar({ initial, readId: "read-restored-running" }).unmount();

    const bar = renderBar({ initial, readId: "read-restored-running" });

    expect(lastStream(bar).attemptId).toBe("a1");
    expect(bar.reads).toHaveLength(0);
  });

  it("CB40 reads nothing on the mount of a read id this tab has not mounted (B1)", () => {
    const bar = renderBar({ initial: stateResult(finishedState("a0")) });

    expect(bar.reads).toHaveLength(0);
  });

  it("CB42 hands the layout a retry that reads through the mounted machine, and none after", () => {
    const retries: (() => void)[] = [];
    const layout = layoutValue({ setRetryCheckStateRead: (retry) => retries.push(retry) });
    const bar = renderBar({ initial: { kind: "failed" }, layout });
    const retry = retries.at(-1);
    if (retry === undefined) throw new Error("no retry handed over");

    act(retry);
    expect(bar.reads).toHaveLength(1);
    bar.unmount();
    act(retry);

    expect(bar.reads).toHaveLength(1);
  });

  it("CB43 sets the nothing-to-run text once from a retry, the first read after B28", async () => {
    const retries: (() => void)[] = [];
    const layout = layoutValue({ setRetryCheckStateRead: (retry) => retries.push(retry) });
    const bar = renderBar({ initial: { kind: "failed" }, layout });

    act(() => retries.at(-1)?.());
    await answer(bar.reads, stateResult(closedState()));

    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
    advance(GAP_MS);
    expect(statusText()).toBe(lessonNotPassedStatus(0, 1));
  });

  it.each([
    {
      id: "CB44a",
      request: "start answer",
      pressAndAnswer: async (bar: Bar) => {
        fireEvent.click(runButton());
        await answer(bar.starts, { kind: "unauthenticated" });
      },
    },
    {
      id: "CB44b",
      request: "refusal read",
      pressAndAnswer: async (bar: Bar) => {
        await pressRefused(bar);
        await answer(bar.reads, UNAUTHENTICATED);
      },
    },
  ])(
    "$id sets the session alert shown at the press again from the second frame when the press's $request is answered 401, with the same nodes and focus",
    async ({ pressAndAnswer }) => {
      const bar = renderBar({ withNotifications: true });
      await act(settle);
      showAlertByPlainEvent();
      const container = screen.getByRole("alert");
      const alert = container.firstElementChild;
      const title = alertTitle();
      const link = screen.getByRole("link", { name: signInAgainLabel });
      runButton().focus();

      await pressAndAnswer(bar);
      await act(settle);

      expect(title.textContent).toBe("");
      advanceFrames(1);
      expect(title.textContent).toBe("");
      advanceFrames(1);
      expect(title.textContent).toBe(sessionExpiredMessage);
      expect(container.firstElementChild).toBe(alert);
      expect(alertTitle()).toBe(title);
      expect(screen.getByRole("link", { name: signInAgainLabel })).toBe(link);
      expect(runButton()).toHaveFocus();
    },
  );

  it("CB45 shows the alert once when another part of the page brought it while the start was pending", async () => {
    const bar = renderBar({ withNotifications: true });
    await act(settle);
    fireEvent.click(runButton());
    showAlertByPlainEvent();
    const alert = screen.getByRole("alert").firstElementChild;
    const observer = observeTitle();

    await answer(bar.starts, { kind: "unauthenticated" });
    await act(settle);
    advanceFrames(2);

    expect(observer.takeRecords()).toEqual([]);
    expect(screen.getByRole("alert").firstElementChild).toBe(alert);
    expect(alertTitle().textContent).toBe(sessionExpiredMessage);
  });

  it("CB46 leaves the alert alone when the expiry set a new summary 3 that answers the pending start", async () => {
    const attaches: ((attemptId: string) => void)[] = [];
    const layout = layoutValue({ setAttachCheckRun: (attach) => attaches.push(attach) });
    const bar = renderBar({ withNotifications: true, layout });
    await act(settle);
    showAlertByPlainEvent();
    fireEvent.click(runButton());
    act(() => attaches.at(-1)?.("a1"));
    act(() => lastStream(bar).refuse(401));
    await act(settle);
    const observer = observeTitle();

    await answer(bar.starts, { kind: "unauthenticated" });
    await act(settle);
    advanceFrames(2);
    advance(GAP_MS);

    expect(observer.takeRecords()).toEqual([]);
    expect(statusText()).toBe(checkStreamFailedStatus);
  });

  it("CB47 sets the alert again for a retry read answered 401 when the line already held summary 3", async () => {
    const retries: (() => void)[] = [];
    const layout = layoutValue({ setRetryCheckStateRead: (retry) => retries.push(retry) });
    const bar = renderBar({ initial: { kind: "failed" }, layout, withNotifications: true });
    fireEvent.click(runButton());
    await answer(bar.starts, { kind: "started", attemptId: "a1" });
    await answer(bar.reads, { kind: "failed" });
    toNotFound(bar);
    expect(statusText()).toBe(checkStreamFailedStatus);
    await act(settle);
    showAlertByPlainEvent();
    const alert = screen.getByRole("alert").firstElementChild;
    const title = alertTitle();
    const link = screen.getByRole("link", { name: signInAgainLabel });

    act(() => retries.at(-1)?.());
    await answer(bar.reads, UNAUTHENTICATED);
    await act(settle);

    expect(title.textContent).toBe("");
    advanceFrames(2);
    expect(title.textContent).toBe(sessionExpiredMessage);
    expect(screen.getByRole("alert").firstElementChild).toBe(alert);
    expect(alertTitle()).toBe(title);
    expect(screen.getByRole("link", { name: signInAgainLabel })).toBe(link);
  });

  it("CB48 keeps the reading of the retry press the machine took, not of a later press it ignored", async () => {
    const retries: (() => void)[] = [];
    const layout = layoutValue({ setRetryCheckStateRead: (retry) => retries.push(retry) });
    const bar = renderBar({ initial: { kind: "failed" }, layout, withNotifications: true });
    await act(settle);
    act(() => retries.at(-1)?.());
    showAlertByPlainEvent();
    act(() => retries.at(-1)?.());
    expect(bar.reads).toHaveLength(1);
    const observer = observeTitle();

    await answer(bar.reads, UNAUTHENTICATED);
    await act(settle);
    advanceFrames(2);

    expect(observer.takeRecords()).toEqual([]);
    expect(alertTitle().textContent).toBe(sessionExpiredMessage);
  });
});

describe("CheckBarPanel with only the quiz left (#782)", () => {
  function quizLink(): HTMLElement | null {
    return screen.queryByRole("link", { name: openQuizLabel });
  }

  it("CB60 shows the line and the link on arrival, with the run button enabled and no reason", () => {
    renderBar({ initial: stateResult(quizLeftState("a0")) });

    expect(statusText()).toBe(quizLeftStatus);
    expect(quizLink()).toHaveAttribute("href", QUIZ_HREF);
    expect(runButton()).not.toHaveAttribute("aria-disabled");
    expect(runButton()).not.toHaveAccessibleDescription();
  });

  it("CB60b draws the link like every text link of the app", () => {
    renderBar({ initial: stateResult(quizLeftState("a0")) });

    expect(quizLink()).toHaveClass(...inlineLinkClassName.split(" "));
  });

  it("CB61 keeps the link out of the announced line", () => {
    renderBar({ initial: stateResult(quizLeftState("a0")) });

    expect(quizLink()).not.toBeNull();
    expect(quizLink()?.closest('[role="status"]')).toBeNull();
    expect(quizLink()?.closest("[aria-live]")).toBeNull();
  });

  it("CB62 shows the link only once the line's text stands, never beside an older text", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    lastStream(bar).open();
    act(() => lastStream(bar).event({ type: "end", status: "passed", finishedAt: T1 }));

    await answer(bar.reads, stateResult(quizLeftState("a1")));

    expect(statusText()).toBe(checkRunningStatus);
    expect(quizLink()).toBeNull();
    letTextLand();
    expect(statusText()).toBe(quizLeftStatus);
    expect(quizLink()).not.toBeNull();
  });

  it("CB63 shows no link on a lesson without a quiz step", () => {
    renderBar({ initial: stateResult(quizLeftState("a0")), quizHref: null });

    expect(statusText()).toBe(quizLeftStatus);
    expect(quizLink()).toBeNull();
  });

  it("CB64 sends focus to the run button when a new run takes the focused link away", async () => {
    const bar = renderBar({ initial: stateResult(quizLeftState("a0")) });
    quizLink()?.focus();
    expect(document.activeElement).toBe(quizLink());

    fireEvent.click(runButton());
    await answer(bar.starts, { kind: "started", attemptId: "a1" });

    expect(quizLink()).toBeNull();
    expect(document.activeElement).toBe(runButton());
  });
});

describe("CheckBarPanel page refresh at a run's end (#735)", () => {
  /** `attemptId` finished with its one included check errored: summary 4. */
  function erroredEndState(attemptId: string): CheckStateView {
    const state = endedState(attemptId);
    const latest = state.latestFinishedAttempt;
    if (latest === null) throw new Error("endedState has no finished run");
    return { ...state, latestFinishedAttempt: { ...latest, errorCheckCount: 1 } };
  }

  /** The followed run's stream delivers its end; the end read is then pending. */
  function streamEnds(bar: Bar): void {
    lastStream(bar).open();
    act(() => lastStream(bar).event({ type: "end", status: "failed", finishedAt: T1 }));
  }

  it.each([
    {
      why: "summary 5, the lesson passed",
      state: passedState("a1"),
      text: lessonPassedStatus,
    },
    {
      why: "summary 6, the lesson not passed",
      state: closedEndState("a1"),
      text: lessonNotPassedStatus(0, 1),
    },
    { why: "summary 7, the checks count", state: endedState("a1"), text: checksPassedStatus(0, 1) },
    { why: "only the quiz left", state: quizLeftState("a1"), text: quizLeftStatus },
  ])(
    "CB51 asks the page for one refresh as soon as a followed run ends with a lesson outcome ($why)",
    async ({ state, text }) => {
      const bar = renderBar({ initial: stateResult(runningState("a1")) });
      streamEnds(bar);

      await answer(bar.reads, stateResult(state));

      // No timer is advanced before this: a refresh deferred past the end's update stays at 0.
      expect(bar.refreshPage).toHaveBeenCalledTimes(1);
      letTextLand();
      expect(statusText()).toBe(text);
    },
  );

  it("CB52 keeps the end text and the focused run button when the refreshed page renders the bar with a new read", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    runButton().focus();
    await toEnded(bar);
    expect(bar.refreshPage).toHaveBeenCalledTimes(1);

    bar.rerender({ initial: stateResult(endedState("a1")), readId: freshReadId() });
    letTextLand();

    expect(statusText()).toBe(checksPassedStatus(0, 1));
    expect(document.activeElement).toBe(runButton());
    expect(built).toHaveLength(1);
  });

  it.each<{
    why: string;
    initial: CheckStateResult;
    act: (bar: Bar) => Promise<void>;
    text: string;
  }>([
    {
      why: "a run ends with every check errored (summary 4)",
      initial: stateResult(runningState("a1")),
      act: async (bar) => {
        streamEnds(bar);
        await answer(bar.reads, stateResult(erroredEndState("a1")));
      },
      text: checkRunnerErrorStatus,
    },
    {
      why: "the run's stream is not found (404)",
      initial: stateResult(runningState("a1")),
      act: async (bar) => {
        act(() => lastStream(bar).refuse(404));
      },
      text: checkStreamFailedStatus,
    },
    {
      why: "the end's read fails",
      initial: stateResult(runningState("a1")),
      act: async (bar) => {
        streamEnds(bar);
        await answer(bar.reads, { kind: "failed" });
      },
      text: checkStreamFailedStatus,
    },
    {
      why: "a start fails",
      initial: stateResult(idleState()),
      act: async (bar) => {
        fireEvent.click(runButton());
        await answer(bar.starts, { kind: "failed" });
      },
      text: checkRunnerErrorStatus,
    },
    {
      why: "a start is refused for maintenance",
      initial: stateResult(idleState()),
      act: async (bar) => {
        fireEvent.click(runButton());
        await answer(bar.starts, { kind: "start-failed", reason: "environment-maintenance" });
      },
      text: checkMaintenanceStatus,
    },
    {
      why: "a refused start's read finds nothing to run (B31)",
      initial: stateResult(idleState()),
      act: async (bar) => {
        await pressRefused(bar);
        await answer(
          bar.reads,
          stateResult({ ...idleState(), outcome: "not-passed", closedCount: 1 }),
        );
      },
      text: lessonNotPassedStatus(0, 1),
    },
    {
      why: "the end's read is answered 401 (the session ends)",
      initial: stateResult(runningState("a1")),
      act: async (bar) => {
        streamEnds(bar);
        await answer(bar.reads, UNAUTHENTICATED);
      },
      text: checkStreamFailedStatus,
    },
    {
      why: "the page loads with a finished run",
      initial: stateResult(endedState("a0")),
      act: async () => undefined,
      text: "",
    },
    {
      why: "a visibility read finds no newer end",
      initial: stateResult(endedState("a0")),
      act: async (bar) => {
        changeVisibility(false);
        await answer(bar.reads, stateResult(endedState("a0")));
      },
      text: "",
    },
  ])("CB53 asks for no refresh when $why", async ({ initial, act: actOn, text }) => {
    const bar = renderBar({ initial });

    await actOn(bar);

    expect(bar.refreshPage).not.toHaveBeenCalled();
    letTextLand();
    expect(statusText()).toBe(text);
    expect(bar.refreshPage).not.toHaveBeenCalled();
  });

  it("CB54 asks again only for a later run, not for the same end found when the tab becomes visible", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    await toEnded(bar);
    expect(bar.refreshPage).toHaveBeenCalledTimes(1);

    changeVisibility(false);
    await answer(bar.reads, stateResult(endedState("a1")));
    expect(bar.refreshPage).toHaveBeenCalledTimes(1);
    changeVisibility(false);
    await answer(bar.reads, stateResult(endedState("a2")));

    expect(bar.refreshPage).toHaveBeenCalledTimes(2);
  });

  it("CB55 asks for a refresh when a restored page's read finds a newer end", async () => {
    const readId = freshReadId();
    const initial = stateResult(endedState("a0"));
    const refreshPage = vi.fn<() => void>();
    renderBar({ initial, readId, refreshPage }).unmount();
    const bar = renderBar({ initial, readId, refreshPage });
    expect(bar.reads).toHaveLength(1);

    await answer(bar.reads, stateResult(endedState("a1")));

    expect(refreshPage).toHaveBeenCalledTimes(1);
  });

  it("CB56 asks for no refresh when the page unmounts before the end's read answers", async () => {
    const bar = renderBar({ initial: stateResult(runningState("a1")) });
    streamEnds(bar);

    bar.unmount();
    await answer(bar.reads, stateResult(endedState("a1")));

    expect(bar.refreshPage).not.toHaveBeenCalled();
  });

  it("CB57 reads the state again when the page comes back with the read id of a refreshed render (#419)", () => {
    const loadedReadId = freshReadId();
    const refreshedReadId = freshReadId();
    const bar = renderBar({ initial: stateResult(idleState()), readId: loadedReadId });
    bar.rerender({ readId: refreshedReadId });
    bar.unmount();

    const restored = renderBar({ initial: stateResult(idleState()), readId: refreshedReadId });

    expect(bar.reads).toHaveLength(0);
    expect(restored.reads).toHaveLength(1);
  });

  it("CB58 keeps its one machine when the page hands it a new refresh callback, and calls the newest one", async () => {
    const first = vi.fn<() => void>();
    const second = vi.fn<() => void>();
    const bar = renderBar({ initial: stateResult(runningState("a1")), refreshPage: first });
    bar.rerender({ refreshPage: second });

    await toEnded(bar);

    expect(built).toHaveLength(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
