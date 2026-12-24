import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notifications } from "@/components/notifications";
import { continueWorkLabel, idleStopMessage, idleWarningMessage } from "@/lib/copy";
import {
  IDLE_CLEARED_EVENT,
  IDLE_CONTINUE_EVENT,
  IDLE_STEP_LEFT_EVENT,
  IDLE_STOPPED_EVENT,
  IDLE_WARNING_EVENT,
} from "@/lib/environment/idle";
import { navigationGates } from "@/lib/navigation-gate";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import type { ActivityResult, IdleResult } from "@/lib/workspace/environment";
import { Deferred } from "@/test/terminal-machine";
import { StepIdleWatch } from "./step-idle-watch";

// The idle watcher of the theory and quiz steps (#531 design 3.11, U-idle-step): what each read under a shown
// warning dispatches, with the service's answers given one read at a time and a fake clock for the schedule.

const calls = vi.hoisted(() => ({
  reads: [] as { resolve(result: IdleResult): void; reject(reason: unknown): void }[],
  activities: [] as { resolve(result: ActivityResult): void }[],
}));

vi.mock("@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions", () => ({
  readEnvironmentIdle: () =>
    new Promise<IdleResult>((resolve, reject) => calls.reads.push({ resolve, reject })),
  recordEnvironmentActivity: () =>
    new Promise<ActivityResult>((resolve) => calls.activities.push({ resolve })),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => GATE_PATH,
  useSearchParams: () => new URLSearchParams(),
}));

const GATE_PATH = "/courses/c1/lessons/l1/theory";
const PRACTICE_HREF = "/courses/c1/lessons/l1/practice";
const WARNING: IdleResult = { kind: "idle", warnInMs: 0, stopInMs: 240_000, warningMinutes: 5 };
const STOPPED: IdleResult = { kind: "none", isStopped: true };
const UNTRACKED: IdleResult = { kind: "none", isStopped: false };
const WARNING_READ_MS = 30_000;
const UNTRACKED_READ_MS = 60_000;

const TYPES = [
  IDLE_WARNING_EVENT,
  IDLE_CLEARED_EVENT,
  IDLE_STOPPED_EVENT,
  IDLE_STEP_LEFT_EVENT,
  SESSION_EXPIRED_EVENT,
];
let events: [string, unknown][] = [];
const record = (event: Event): void => {
  events.push([event.type, event instanceof CustomEvent ? event.detail : undefined]);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  window.history.replaceState(null, "", GATE_PATH);
  navigationGates.noteNavigationStart(GATE_PATH, window.location.href);
  calls.reads.length = 0;
  calls.activities.length = 0;
  events = [];
  for (const type of TYPES) window.addEventListener(type, record);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ session: {} }), { status: 200 })),
  );
});

afterEach(() => {
  for (const type of TYPES) window.removeEventListener(type, record);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Harness({ hasNotifications }: { hasNotifications: boolean }): ReactElement {
  const [isMounted, setIsMounted] = useState(true);
  return (
    <>
      {hasNotifications ? <Notifications /> : null}
      <button type="button" onClick={() => setIsMounted(false)}>
        leave
      </button>
      {isMounted ? (
        <StepIdleWatch
          courseId="c1"
          lessonId="l1"
          gatePath={GATE_PATH}
          practiceHref={PRACTICE_HREF}
        />
      ) : null}
    </>
  );
}

async function mount(hasNotifications = false): Promise<void> {
  render(<Harness hasNotifications={hasNotifications} />);
  await act(async () => undefined);
}

async function answer(result: IdleResult): Promise<void> {
  await act(async () => calls.reads.at(-1)?.resolve(result));
}

/** Runs the clock to the next scheduled read; the read count proves it happened. */
async function advance(ms: number): Promise<void> {
  const before = calls.reads.length;
  await act(async () => vi.advanceTimersByTime(ms));
  expect(calls.reads).toHaveLength(before + 1);
}

async function underWarning(): Promise<void> {
  await answer(WARNING);
  expect(events).toEqual([[IDLE_WARNING_EVENT, { minutes: 5 }]]);
  events = [];
}

async function unmount(): Promise<void> {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "leave" })));
}

describe("StepIdleWatch under a shown warning", () => {
  it("dispatches the stop with the practice link when a read finds the environment stopped", async () => {
    await mount();
    await underWarning();

    await advance(WARNING_READ_MS);
    await answer(STOPPED);

    expect(events).toEqual([[IDLE_STOPPED_EVENT, { practiceHref: PRACTICE_HREF }]]);
  });

  it("clears with no stop after a service restart, then warns again only once due", async () => {
    await mount();
    await underWarning();

    await advance(WARNING_READ_MS);
    await answer(UNTRACKED);
    expect(events).toEqual([[IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }]]);

    await advance(UNTRACKED_READ_MS);
    await answer({ ...WARNING, warnInMs: 10_000 });
    expect(events).toHaveLength(1);

    await advance(10_000);
    await answer(WARNING);
    expect(events).toEqual([
      [IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }],
      [IDLE_WARNING_EVENT, { minutes: 5 }],
    ]);
  });

  it("clears with no stop when activity elsewhere moved the window", async () => {
    await mount();
    await underWarning();

    await advance(WARNING_READ_MS);
    await answer({ ...WARNING, warnInMs: 60_000 });

    expect(events).toEqual([[IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }]]);
  });

  it.each([
    ["a failed read", (): Promise<void> => answer({ kind: "failed" })],
    [
      "a rejected read",
      (): Promise<void> => act(async () => calls.reads.at(-1)?.reject(new Error("x"))),
    ],
  ])("keeps the warning through %s, and the next read decides", async (_case, fail) => {
    await mount();
    await underWarning();

    await advance(WARNING_READ_MS);
    await fail();
    expect(events).toEqual([]);

    await advance(WARNING_READ_MS);
    await answer(STOPPED);
    expect(events).toEqual([[IDLE_STOPPED_EVENT, { practiceHref: PRACTICE_HREF }]]);
  });

  it("clears with no stop on continue after a rejected read", async () => {
    await mount();
    await underWarning();
    await advance(WARNING_READ_MS);
    await act(async () => calls.reads.at(-1)?.reject(new Error("rejected read")));

    await act(async () => window.dispatchEvent(new Event(IDLE_CONTINUE_EVENT)));

    expect(events).toEqual([[IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }]]);
  });

  it("clears with no stop when a failed read is followed by an untracked one", async () => {
    await mount();
    await underWarning();
    await advance(WARNING_READ_MS);
    await answer({ kind: "failed" });

    await advance(WARNING_READ_MS);
    await answer(UNTRACKED);

    expect(events).toEqual([[IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }]]);
  });

  it("reports the expired session, then clears with no stop", async () => {
    await mount();
    await underWarning();

    await advance(WARNING_READ_MS);
    await answer({ kind: "unauthenticated" });

    expect(events).toEqual([
      [SESSION_EXPIRED_EVENT, undefined],
      [IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }],
    ]);
  });

  it("clears on continue a microtask later, records activity, and shows no stop line", async () => {
    await mount(true);
    await underWarning();
    expect(screen.getByText(idleWarningMessage(5))).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event(IDLE_CONTINUE_EVENT));
      expect(events).toEqual([]);
    });
    await act(async () => undefined);

    expect(events).toEqual([[IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }]]);
    expect(calls.activities).toHaveLength(1);
    expect(screen.queryByText(idleWarningMessage(5))).toBeNull();
    expect(screen.queryByText(idleStopMessage)).toBeNull();
  });

  it("sends only the step-left event on unmount, which removes the line and moves no focus", async () => {
    await mount(true);
    await underWarning();
    await advance(WARNING_READ_MS);
    await answer(STOPPED);
    expect(screen.getByText(idleStopMessage)).toBeInTheDocument();
    events = [];
    const leave = screen.getByRole("button", { name: "leave" });
    leave.focus();

    await unmount();

    expect(events).toEqual([[IDLE_STEP_LEFT_EVENT, undefined]]);
    expect(screen.queryByText(idleStopMessage)).toBeNull();
    expect(leave).toHaveFocus();
  });

  it("removes the warning on unmount", async () => {
    await mount(true);
    await underWarning();

    await unmount();

    expect(events).toEqual([[IDLE_STEP_LEFT_EVENT, undefined]]);
    expect(screen.queryByRole("button", { name: continueWorkLabel })).toBeNull();
  });
});

describe("StepIdleWatch with no warning shown", () => {
  it.each([
    ["stopped", STOPPED],
    ["untracked", UNTRACKED],
  ])("dispatches nothing for a %s read", async (_case, result) => {
    await mount();

    await answer(result);

    expect(events).toEqual([]);
  });
});

describe("StepIdleWatch listeners", () => {
  it("reads nothing while hidden and reads at once when the tab shows", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await mount();
    expect(calls.reads).toHaveLength(0);

    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(calls.reads).toHaveLength(1);
  });

  it("stops reading once the tab is hidden", async () => {
    const hidden = vi.spyOn(document, "hidden", "get");
    await mount();
    await answer(UNTRACKED);

    hidden.mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => vi.advanceTimersByTime(10 * UNTRACKED_READ_MS));

    expect(calls.reads).toHaveLength(1);
  });

  it("removes both listeners it adds on unmount", async () => {
    const added = [vi.spyOn(window, "addEventListener"), vi.spyOn(document, "addEventListener")];
    const removed = [
      vi.spyOn(window, "removeEventListener"),
      vi.spyOn(document, "removeEventListener"),
    ];
    await mount();

    await unmount();

    for (const [index, type] of [IDLE_CONTINUE_EVENT, "visibilitychange"].entries()) {
      const listener = added[index]?.mock.calls.find(([addedType]) => addedType === type)?.[1];
      expect(listener).toBeTypeOf("function");
      expect(removed[index]).toHaveBeenCalledWith(type, listener);
    }
  });

  it("drops a read parked by a navigation away when it unmounts", async () => {
    await mount();
    await answer(UNTRACKED);
    navigationGates.noteNavigationStart("/courses", window.location.href);
    await act(async () => vi.advanceTimersByTime(UNTRACKED_READ_MS));
    expect(calls.reads).toHaveLength(1);

    await unmount();
    navigationGates.noteNavigationStart(GATE_PATH, window.location.href);

    expect(calls.reads).toHaveLength(1);
  });
});

// ia.md R2: continue working is a press; a 401 of its activity call or of the read after it sends the press report,
// which says whether the session alert showed when continue working was pressed.
describe("StepIdleWatch press report for continue working", () => {
  async function pressContinue(): Promise<void> {
    await act(async () => window.dispatchEvent(new Event(IDLE_CONTINUE_EVENT)));
  }

  async function showAlertByPlainEvent(): Promise<void> {
    await act(async () => window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)));
  }

  it("sends the press report when continue working's activity call answers unauthenticated, and reads nothing more (SI-1)", async () => {
    await mount(true);
    await underWarning();
    const readsBefore = calls.reads.length;

    await pressContinue();
    await act(async () => calls.activities.at(-1)?.resolve({ kind: "unauthenticated" }));

    expect(events).toEqual([
      [IDLE_CLEARED_EVENT, { isEnvironmentStopped: false }],
      [SESSION_EXPIRED_EVENT, { isAlertShownAtPress: false }],
    ]);
    expect(calls.reads).toHaveLength(readsBefore);
  });

  it("sends the press report saying the alert showed when the read after continue working answers unauthenticated (SI-2)", async () => {
    await mount(true);
    await underWarning();
    await showAlertByPlainEvent();
    events = [];

    await pressContinue();
    await act(async () => calls.activities.at(-1)?.resolve({ kind: "recorded" }));
    await answer({ kind: "unauthenticated" });

    expect(events.at(-1)).toEqual([SESSION_EXPIRED_EVENT, { isAlertShownAtPress: true }]);
  });

  it("reads the alert at the press, not at the answer (SI-3)", async () => {
    await mount(true);
    await underWarning();

    await pressContinue();
    await showAlertByPlainEvent();
    await act(async () => calls.activities.at(-1)?.resolve({ kind: "unauthenticated" }));

    expect(events.at(-1)).toEqual([SESSION_EXPIRED_EVENT, { isAlertShownAtPress: false }]);
  });
});
