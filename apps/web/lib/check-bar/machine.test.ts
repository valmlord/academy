// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  confirm,
  drop,
  failTry,
  finishedState,
  type Harness,
  harness,
  idleState,
  lastRead,
  nth,
  passedResult,
  queuedRow,
  runningState,
  settle,
  stateResult,
  T1,
  T2,
  toEndUnreadable,
  toFollowing,
  toGaveUp,
  toNotFound,
} from "@/test/check-bar-machine";
import { STREAM_RETRY_MS } from "../check-run/stream";
import type { CheckStateView } from "../progress/check-state";
import {
  type CheckBarStatus,
  RECONNECT_DELAY_MS,
  type RefusalReread,
  STREAM_CONFIRM_MS,
  STREAM_OUTCOME_MS,
} from "./machine";

const RUNNING: CheckBarStatus = { kind: "running" };
const RECONNECTING: CheckBarStatus = { kind: "reconnecting" };
const UNREACHABLE: CheckBarStatus = { kind: "stream-failed", cause: "unreachable" };
const NOT_FOUND: CheckBarStatus = { kind: "stream-not-found" };

function endedA1(): CheckBarStatus {
  return { kind: "ended", attemptId: "a1", state: finishedState("a1") };
}

function visibilityEnded(attemptId: string, state: CheckStateView): CheckBarStatus {
  return { kind: "ended", attemptId, state, isReannounce: true };
}

function refused(reread: RefusalReread): CheckBarStatus {
  return { kind: "start-refused", reason: "no-check-in-next-run", reread };
}

function mountIdle(h: Harness): void {
  h.machine.mount(stateResult(idleState()));
}

/** A press refused with nothing left to run: phase `starting`, the refusal read pending. */
async function toRefusalRead(h: Harness, loaded: CheckStateView = idleState()): Promise<void> {
  h.machine.mount(stateResult(loaded));
  h.machine.start();
  nth(h.starts, 0).resolve({ kind: "refused", reason: "no-check-in-next-run" });
  await settle();
}

/**
 * After an expiry: no timer opens a stream, and no start(), reconnect() or becameVisible() acts.
 */
function expectInertAfterExpiry(h: Harness): void {
  const streamCount = h.streams.length;
  const startCount = h.starts.length;
  const readCount = h.reads.length;
  const statuses = [...h.statuses];
  vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
  expect(h.streams).toHaveLength(streamCount);
  h.machine.start();
  expect(h.starts).toHaveLength(startCount);
  h.machine.reconnect();
  expect(h.streams).toHaveLength(streamCount);
  h.machine.becameVisible();
  expect(h.reads).toHaveLength(readCount);
  expect(h.statuses).toEqual(statuses);
  expect(h.sessionExpired).toHaveBeenCalledTimes(1);
  expect(h.view().phase).toBe("session-expired");
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CheckBarMachine load", () => {
  it("U-cb-L1 a load with no run going sets nothing, opens no stream and reads nothing", () => {
    const h = harness();

    mountIdle(h);

    expect(h.streams).toHaveLength(0);
    expect(h.reads).toHaveLength(0);
    expect(h.view().phase).toBe("idle");
    expect(h.view().attemptId).toBeNull();
    expect(h.statuses).toEqual([]);
  });

  it("U-cb-L2 a load that finds a run going follows it with the load's rows and start time, no read", () => {
    const h = harness();

    h.machine.mount(stateResult(runningState("a1", { startedAt: T1, checks: [queuedRow("c1")] })));

    expect(h.streams).toHaveLength(1);
    expect(nth(h.streams, 0).attemptId).toBe("a1");
    expect(h.reads).toHaveLength(0);
    expect(h.view().phase).toBe("following");
    expect(h.view().runStartedAt).toEqual(T1);
    expect(h.view().attemptChecks).toEqual([queuedRow("c1")]);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-L3 a load row whose fields contradict its state is queued; a later state wins", () => {
    const h = harness();

    h.machine.mount(
      stateResult(
        runningState("a1", {
          checks: [
            { checkId: "c1", state: "running", runningStartedAt: null, result: null },
            { checkId: "c2", state: "done", runningStartedAt: T1, result: null },
          ],
        }),
      ),
    );

    expect(h.view().attemptChecks).toEqual([queuedRow("c1"), queuedRow("c2")]);
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "running", checkId: "c1", startedAt: T2 });
    expect(nth(h.view().attemptChecks, 0)).toEqual({
      checkId: "c1",
      state: "running",
      runningStartedAt: T2,
      result: null,
    });
  });
});

describe("CheckBarMachine session expiry", () => {
  it("U-cb-E1a the session refused at load expires once, and later inputs change nothing", () => {
    const h = harness();

    h.machine.mount({ kind: "unauthenticated" });

    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.view().phase).toBe("session-expired");
    expectInertAfterExpiry(h);
    expect(h.statuses).toEqual([]);
  });

  it("U-cb-E1b an unauthenticated start answer after attach moved the phase expires once and closes the stream", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();
    h.machine.attach("a1");

    nth(h.starts, 0).resolve({ kind: "unauthenticated" });
    await settle();

    expect(nth(h.streams, 0).closeCalls).toBe(1);
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.view().phase).toBe("session-expired");
    nth(h.streams, 0).serverClose();
    expectInertAfterExpiry(h);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-E1c a stream 401 on a reconnect try expires once and leaves no timer", () => {
    const h = harness();
    toFollowing(h);
    confirm(h);
    drop(h);
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);

    h.lastStream().refuse(401);

    expect(vi.getTimerCount()).toBe(0);
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.view().phase).toBe("session-expired");
    expectInertAfterExpiry(h);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it.each([
    {
      id: "U-cb-E1d",
      endAnswer: "a finished state",
      answer: (h: Harness) => nth(h.reads, 1).resolve(stateResult(finishedState("a1"))),
    },
    {
      id: "U-cb-E1i",
      endAnswer: "a rejection",
      answer: (h: Harness) => nth(h.reads, 1).reject(new Error("network")),
    },
  ])(
    "$id a superseded unauthenticated read still expires the session, and the end read's later $endAnswer changes nothing",
    async ({ answer }) => {
      const h = harness();
      mountIdle(h);
      h.machine.attach("a1");
      nth(h.streams, 0).open();
      nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });

      nth(h.reads, 0).resolve({ kind: "unauthenticated" });
      await settle();

      expect(h.sessionExpired).toHaveBeenCalledTimes(1);
      expect(h.view().phase).toBe("session-expired");
      answer(h);
      await settle();
      expect(h.view().phase).toBe("session-expired");
      expect(h.view().attemptId).toBe("a1");
      expect(h.sessionExpired).toHaveBeenCalledTimes(1);
      expect(h.statuses).toEqual([RUNNING]);
    },
  );

  it("U-cb-E1e attach after expiry opens no stream and reads nothing", () => {
    const h = harness();
    h.machine.mount({ kind: "unauthenticated" });

    h.machine.attach("a1");

    expect(h.streams).toHaveLength(0);
    expect(h.reads).toHaveLength(0);
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.view().phase).toBe("session-expired");
    expect(h.statuses).toEqual([]);
  });

  it("U-cb-E1f an unauthenticated start answer after a stream 401 does not expire the session twice", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();
    h.machine.attach("a1");
    nth(h.streams, 0).refuse(401);
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    nth(h.starts, 0).resolve({ kind: "unauthenticated" });
    await settle();

    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.view().phase).toBe("session-expired");
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-E1g an expiry in the reconnect delay leaves no timer and opens no later stream", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.attach("a1");
    nth(h.streams, 0).open();
    nth(h.streams, 0).serverClose();

    nth(h.reads, 0).resolve({ kind: "unauthenticated" });
    await settle();

    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
    expect(h.streams).toHaveLength(1);
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it("U-cb-E1h an expiry in a try's confirm window closes the try and leaves no timer", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.attach("a1");
    nth(h.streams, 0).open();
    nth(h.streams, 0).serverClose();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    nth(h.streams, 1).open();

    nth(h.reads, 0).resolve({ kind: "unauthenticated" });
    await settle();

    expect(nth(h.streams, 1).closeCalls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(STREAM_CONFIRM_MS);
    expect(h.streams).toHaveLength(2);
    expect(h.reads).toHaveLength(1);
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it("U-cb-E1j an unauthenticated visibility read expires the session once", async () => {
    const h = harness();
    toGaveUp(h);
    h.machine.becameVisible();

    nth(h.reads, 0).resolve({ kind: "unauthenticated" });
    await settle();

    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expectInertAfterExpiry(h);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE]);
  });

  it.each([
    {
      id: "U-cb-E1k",
      answer: "a finished state",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve(stateResult(finishedState("a1"))),
    },
    {
      id: "U-cb-E1l",
      answer: "a rejection",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a visibility read answering $answer after a stream 401 leaves the expired view",
    async ({ answerRead }) => {
      const h = harness();
      toGaveUp(h);
      h.machine.becameVisible();
      h.machine.reconnect();
      h.lastStream().refuse(401);
      const viewAfterExpiry = h.view();

      answerRead(h);
      await settle();

      expect(h.view()).toBe(viewAfterExpiry);
      expect(h.sessionExpired).toHaveBeenCalledTimes(1);
      expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE, RECONNECTING]);
    },
  );

  it("U-cb-E1m an unauthenticated refusal read expires the session once", async () => {
    const h = harness();
    await toRefusalRead(h);

    nth(h.reads, 0).resolve({ kind: "unauthenticated" });
    await settle();

    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expectInertAfterExpiry(h);
    expect(h.statuses).toEqual([]);
  });

  it.each([
    {
      id: "U-cb-E1n",
      answer: "a state with no run going",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve(stateResult(finishedState("a0"))),
    },
    {
      id: "U-cb-E1o",
      answer: "a rejection",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a refusal read answering $answer after a stream 401 leaves the expired view",
    async ({ answerRead }) => {
      const h = harness();
      await toRefusalRead(h);
      h.machine.attach("a1");
      h.lastStream().refuse(401);
      const viewAfterExpiry = h.view();

      answerRead(h);
      await settle();

      expect(h.view()).toBe(viewAfterExpiry);
      expect(h.sessionExpired).toHaveBeenCalledTimes(1);
      expect(h.statuses).toEqual([RUNNING]);
    },
  );
});

describe("CheckBarMachine start", () => {
  it("U-cb-S1 a started run is followed and read once; its start time comes from the read", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();

    nth(h.starts, 0).resolve({ kind: "started", attemptId: "a1" });
    await settle();

    expect(h.streams).toHaveLength(1);
    expect(nth(h.streams, 0).attemptId).toBe("a1");
    expect(h.reads).toHaveLength(1);
    expect(h.view().runStartedAt).toBeNull();
    nth(h.reads, 0).resolve(stateResult(runningState("a1", { startedAt: T1 })));
    await settle();
    expect(h.view().runStartedAt).toEqual(T1);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it.each([
    {
      id: "U-cb-S2",
      answer: "failed",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve({ kind: "failed" }),
    },
    {
      id: "U-cb-S2b",
      answer: "rejected",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a start refused for a running run follows that run and reads the state; a $answer read marks the state unreadable",
    async ({ answerRead }) => {
      const h = harness();
      mountIdle(h);
      h.machine.start();

      nth(h.starts, 0).resolve({ kind: "check-running", runningAttemptId: "a1" });
      await settle();

      expect(h.streams).toHaveLength(1);
      expect(nth(h.streams, 0).attemptId).toBe("a1");
      expect(h.reads).toHaveLength(1);
      expect(h.view().phase).toBe("following");
      answerRead(h);
      await settle();
      expect(h.view().isStateUnreadable).toBe(true);
      expect(h.view().phase).toBe("following");
      expect(h.statuses).toEqual([RUNNING]);
    },
  );

  it("U-cb-S3a a start refused with nothing left to run stays starting and reads the check state once, with no status", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();

    nth(h.starts, 0).resolve({ kind: "refused", reason: "no-check-in-next-run" });
    await settle();

    expect(h.view().phase).toBe("starting");
    expect(h.reads).toHaveLength(1);
    expect(h.streams).toHaveLength(0);
    expect(h.statuses).toEqual([]);
  });

  it.each([
    {
      id: "U-cb-S3b",
      answer: "start-failed environment-maintenance",
      settleStart: (h: Harness) =>
        nth(h.starts, 0).resolve({ kind: "start-failed", reason: "environment-maintenance" }),
      status: { kind: "start-refused", reason: "environment-maintenance" } satisfies CheckBarStatus,
    },
    {
      id: "U-cb-S3c",
      answer: "start-failed without a reason",
      settleStart: (h: Harness) => nth(h.starts, 0).resolve({ kind: "start-failed" }),
      status: { kind: "start-failed" } satisfies CheckBarStatus,
    },
    {
      id: "U-cb-S3d",
      answer: "failed",
      settleStart: (h: Harness) => nth(h.starts, 0).resolve({ kind: "failed" }),
      status: { kind: "start-failed" } satisfies CheckBarStatus,
    },
    {
      id: "U-cb-S3e",
      answer: "with a rejection",
      settleStart: (h: Harness) => nth(h.starts, 0).reject(new Error("network")),
      status: { kind: "start-failed" } satisfies CheckBarStatus,
    },
  ])(
    "$id a start answered $answer returns to idle with status $status.kind and opens no stream",
    async ({ settleStart, status }) => {
      const h = harness();
      mountIdle(h);
      h.machine.start();

      settleStart(h);
      await settle();

      expect(h.streams).toHaveLength(0);
      expect(h.view().phase).toBe("idle");
      expect(h.statuses).toEqual([status]);
    },
  );

  it("U-cb-S4a a start answer naming another run while the end read is pending changes nothing", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();
    h.machine.attach("a1");
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });

    nth(h.starts, 0).resolve({ kind: "started", attemptId: "a2" });
    await settle();

    expect(h.streams).toHaveLength(1);
    expect(h.reads).toHaveLength(2);
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();
    expect(h.streams).toHaveLength(1);
    expect(h.statuses).toEqual([RUNNING, endedA1()]);
  });

  it("U-cb-S4b a start failure arriving while following is ignored", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();
    h.machine.attach("a1");

    nth(h.starts, 0).resolve({ kind: "start-failed" });
    await settle();

    expect(h.view().phase).toBe("following");
    expect(nth(h.streams, 0).closeCalls).toBe(0);
    h.machine.start();
    expect(h.starts).toHaveLength(1);
    expect(h.statuses).toEqual([RUNNING]);
  });
});

describe("CheckBarMachine attach", () => {
  it("U-cb-A1 attach from idle follows the run with one stream and one read; the same id again changes nothing", () => {
    const h = harness();
    mountIdle(h);

    h.machine.attach("a1");
    h.machine.attach("a1");

    expect(h.streams).toHaveLength(1);
    expect(h.reads).toHaveLength(1);
    expect(h.view().phase).toBe("following");
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-A2 attach to another run closes the old stream and keeps no row or start time of the old run", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.attach("a1");
    nth(h.reads, 0).resolve(
      stateResult(runningState("a1", { startedAt: T1, checks: [queuedRow("c1")] })),
    );
    await settle();
    expect(h.view().attemptChecks).toHaveLength(1);
    expect(h.view().runStartedAt).toEqual(T1);

    h.machine.attach("a2");

    expect(nth(h.streams, 0).closeCalls).toBe(1);
    expect(h.view().attemptChecks).toEqual([]);
    expect(h.view().runStartedAt).toBeNull();
    expect(h.statuses).toEqual([RUNNING, RUNNING]);
  });

  it("U-cb-A3 after a failed load a failed attach read publishes no new view", async () => {
    const h = harness();
    h.machine.mount({ kind: "failed" });
    h.machine.attach("a1");
    const viewBeforeRead = h.view();

    nth(h.reads, 0).resolve({ kind: "failed" });
    await settle();

    expect(h.view()).toBe(viewBeforeRead);
    expect(h.view().isStateUnreadable).toBe(true);
    expect(h.view().phase).toBe("following");
    expect(h.statuses).toEqual([RUNNING]);
  });
});

describe("CheckBarMachine inputs that do not apply", () => {
  it.each([
    {
      id: "U-cb-G1a",
      input: "a start while a start is pending",
      arrange: (h: Harness) => {
        mountIdle(h);
        h.machine.start();
      },
      act: (h: Harness) => h.machine.start(),
      statuses: [],
    },
    {
      id: "U-cb-G1b",
      input: "a start while following",
      arrange: (h: Harness) => toFollowing(h),
      act: (h: Harness) => h.machine.start(),
      statuses: [RUNNING],
    },
    {
      id: "U-cb-G1c",
      input: "a reconnect while following",
      arrange: (h: Harness) => {
        toFollowing(h);
        nth(h.streams, 0).open();
        expect(vi.getTimerCount()).toBe(0);
      },
      act: (h: Harness) => h.machine.reconnect(),
      statuses: [RUNNING],
    },
  ])(
    "$id $input calls no action, opens no stream and emits nothing",
    ({ arrange, act, statuses }) => {
      const h = harness();
      arrange(h);
      const startCount = h.starts.length;
      const streamCount = h.streams.length;

      act(h);

      expect(h.starts).toHaveLength(startCount);
      expect(h.streams).toHaveLength(streamCount);
      expect(h.statuses).toEqual(statuses);
    },
  );
});

describe("CheckBarMachine stream events", () => {
  it("U-cb-D1 a resent snapshot changes no row and no view, and a later state applies", () => {
    const h = harness();
    h.machine.mount(
      stateResult(runningState("a1", { checks: [queuedRow("c1"), queuedRow("c2")] })),
    );
    const stream = nth(h.streams, 0);
    stream.open();
    stream.event({ type: "running", checkId: "c1", startedAt: T1 });
    const viewBeforeResend = h.view();

    stream.event({ type: "queued", checkId: "c1" });
    stream.event({ type: "queued", checkId: "c2" });
    stream.event({ type: "running", checkId: "c1", startedAt: T2 });

    expect(h.view()).toBe(viewBeforeResend);
    expect(nth(h.view().attemptChecks, 0)).toEqual({
      checkId: "c1",
      state: "running",
      runningStartedAt: T1,
      result: null,
    });
    stream.event({ type: "result", checkId: "c1", result: passedResult("a1") });
    stream.event({ type: "queued", checkId: "c1" });
    expect(nth(h.view().attemptChecks, 0)).toEqual({
      checkId: "c1",
      state: "done",
      runningStartedAt: T1,
      result: passedResult("a1"),
    });
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-D2 events and the close of a replaced connection change nothing", () => {
    const h = harness();
    mountIdle(h);
    h.machine.attach("a1");
    h.machine.attach("a2");
    nth(h.streams, 1).open();

    nth(h.streams, 0).event({ type: "queued", checkId: "c1" });
    nth(h.streams, 0).serverClose();

    expect(h.view().attemptChecks).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.streams).toHaveLength(2);
    expect(h.statuses).toEqual([RUNNING, RUNNING]);
  });

  it("U-cb-D3 the end closes the stream and reads once; the answer sets ended with the ended id and that state", async () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();

    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });

    expect(nth(h.streams, 0).closeCalls).toBe(1);
    expect(h.reads).toHaveLength(1);
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([RUNNING, endedA1()]);
  });

  it("U-cb-D4 an attach during the end read opens nothing; an end read that finds another run going ends, then follows it", async () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });
    h.machine.attach("a2");
    expect(h.streams).toHaveLength(1);

    nth(h.reads, 0).resolve(stateResult(finishedState("a1", { runningAttemptId: "a2" })));
    await settle();

    expect(h.streams).toHaveLength(2);
    expect(nth(h.streams, 1).attemptId).toBe("a2");
    expect(h.reads).toHaveLength(1);
    expect(h.statuses).toEqual([
      RUNNING,
      { kind: "ended", attemptId: "a1", state: finishedState("a1", { runningAttemptId: "a2" }) },
      RUNNING,
    ]);
    expect(h.statusPhases).toEqual(["following", "idle", "following"]);
  });

  it.each([
    {
      id: "U-cb-D5a",
      answer: "failed",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve({ kind: "failed" }),
    },
    {
      id: "U-cb-D5b",
      answer: "rejected",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id an end read $answer sets end-unreadable and keeps the run's id and rows",
    async ({ answerRead }) => {
      const h = harness();
      toFollowing(h);
      nth(h.streams, 0).open();
      nth(h.streams, 0).event({ type: "queued", checkId: "c1" });
      nth(h.streams, 0).event({ type: "end", status: "failed", finishedAt: T2 });

      answerRead(h);
      await settle();

      expect(h.view().phase).toBe("end-unreadable");
      expect(h.view().isStateUnreadable).toBe(true);
      expect(h.view().attemptId).toBe("a1");
      expect(h.view().attemptChecks).toEqual([queuedRow("c1")]);
      expect(h.statuses).toEqual([RUNNING, { kind: "end-unreadable", attemptId: "a1" }]);
    },
  );
});

describe("CheckBarMachine reconnect cycle", () => {
  it("U-cb-R1 a held stream that closes without end sets reconnecting and opens the next try only after the delay", () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(STREAM_CONFIRM_MS);

    drop(h);

    vi.advanceTimersByTime(RECONNECT_DELAY_MS - 1);
    expect(h.streams).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(h.streams).toHaveLength(2);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it("U-cb-R2 the Nth failed try sets stream-failed unreachable, the (N-1)th does not", () => {
    const h = harness();
    toFollowing(h);
    confirm(h);
    drop(h);

    failTry(h);
    failTry(h);
    expect(vi.getTimerCount()).toBe(1);
    failTry(h);

    expect(vi.getTimerCount()).toBe(0);
    expect(h.streams).toHaveLength(4);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE]);
  });

  it("U-cb-R3 a try that closes inside its confirm window counts as failed and takes its confirm timer with it", () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    nth(h.streams, 0).serverClose();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    nth(h.streams, 1).open();
    vi.advanceTimersByTime(10);

    nth(h.streams, 1).serverClose();

    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(STREAM_CONFIRM_MS - 10);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
    expect(h.reads).toHaveLength(0);
    expect(h.streams).toHaveLength(2);
    vi.advanceTimersByTime(10);
    expect(h.streams).toHaveLength(3);
    nth(h.streams, 2).open();
    nth(h.streams, 2).serverClose();
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    nth(h.streams, 3).open();
    nth(h.streams, 3).serverClose();
    expect(h.reads).toHaveLength(0);
    expect(h.streams).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE]);
  });

  it("U-cb-R4 a try still open after the window ends the cycle with running and a read, and the next cycle counts from 0", () => {
    const h = harness();
    toFollowing(h);
    confirm(h);
    drop(h);
    failTry(h);
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    nth(h.streams, 2).open();

    vi.advanceTimersByTime(STREAM_CONFIRM_MS - 1);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
    expect(h.reads).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, RUNNING]);
    expect(h.reads).toHaveLength(1);

    drop(h);
    failTry(h);
    failTry(h);
    expect(vi.getTimerCount()).toBe(1);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, RUNNING, RECONNECTING]);
  });

  it("U-cb-R5 an end on a try inside its window ends the cycle with the end and leaves no timer", async () => {
    const h = harness();
    toFollowing(h);
    confirm(h);
    drop(h);
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    nth(h.streams, 1).open();

    nth(h.streams, 1).event({ type: "end", status: "passed", finishedAt: T2 });

    expect(vi.getTimerCount()).toBe(0);
    expect(nth(h.streams, 1).closeCalls).toBe(1);
    expect(h.reads).toHaveLength(1);
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, endedA1()]);
  });

  it("U-cb-R6 a 404 sets stream-not-found at once with no timer and no later stream", () => {
    const h = harness();
    toFollowing(h);

    nth(h.streams, 0).refuse(404);

    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
    expect(h.streams).toHaveLength(1);
    expect(h.statuses).toEqual([RUNNING, NOT_FOUND]);
  });

  it.each([
    { id: "U-cb-R7a", status: 429, cause: "too-many-streams" },
    { id: "U-cb-R7b", status: 503, cause: "unreachable" },
  ] as const)(
    "$id the first stream and N tries (N = 3 in the harness) refused $status set stream-failed $cause",
    ({ status, cause }) => {
      const h = harness();
      toFollowing(h);
      nth(h.streams, 0).refuse(status);

      for (let attempt = 0; attempt < h.reconnectAttempts; attempt += 1) {
        vi.advanceTimersByTime(RECONNECT_DELAY_MS);
        h.lastStream().refuse(status);
      }

      expect(h.streams).toHaveLength(h.reconnectAttempts + 1);
      expect(h.statuses).toEqual([RUNNING, RECONNECTING, { kind: "stream-failed", cause }]);
    },
  );

  it("U-cb-R8 the reconnect action after give-up sets reconnecting, opens a try at once and counts a new cycle", () => {
    const h = harness();
    toGaveUp(h);

    h.machine.reconnect();

    expect(h.streams).toHaveLength(5);
    h.lastStream().fail();
    failTry(h);
    failTry(h);
    expect(h.streams).toHaveLength(7);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE, RECONNECTING, UNREACHABLE]);
  });

  it("U-cb-R9 the reconnect delay equals the server's stream retry", () => {
    expect(RECONNECT_DELAY_MS).toBe(STREAM_RETRY_MS);
  });

  it("U-cb-R10 a first connection with no outcome in 10 s is closed and counts as a drop", () => {
    const h = harness();
    toFollowing(h);

    vi.advanceTimersByTime(STREAM_OUTCOME_MS - 1);
    expect(nth(h.streams, 0).closeCalls).toBe(0);
    expect(h.statuses).toEqual([RUNNING]);
    vi.advanceTimersByTime(1);

    expect(nth(h.streams, 0).closeCalls).toBe(1);
    expect(h.streams).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    expect(h.streams).toHaveLength(2);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it.each([
    {
      id: "U-cb-R11a",
      outcome: "fails at the bound",
      answerAfter: STREAM_OUTCOME_MS - STREAM_CONFIRM_MS + 1,
      closeCalls: 1,
      reads: 0,
      timers: 1,
      statuses: [RUNNING, RECONNECTING],
    },
    {
      id: "U-cb-R11b",
      outcome: "holds at the bound",
      answerAfter: STREAM_OUTCOME_MS - STREAM_CONFIRM_MS,
      closeCalls: 0,
      reads: 1,
      timers: 0,
      statuses: [RUNNING, RECONNECTING, RUNNING],
    },
  ])(
    "$id a try answered $answerAfter ms after its open call $outcome",
    ({ answerAfter, closeCalls, reads, timers, statuses }) => {
      const h = harness();
      toFollowing(h);
      confirm(h);
      drop(h);
      vi.advanceTimersByTime(RECONNECT_DELAY_MS);
      vi.advanceTimersByTime(answerAfter);
      nth(h.streams, 1).open();

      vi.advanceTimersByTime(STREAM_OUTCOME_MS - answerAfter - 1);
      expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
      expect(h.reads).toHaveLength(0);
      vi.advanceTimersByTime(1);

      expect(nth(h.streams, 1).closeCalls).toBe(closeCalls);
      expect(h.streams).toHaveLength(2);
      expect(h.reads).toHaveLength(reads);
      expect(vi.getTimerCount()).toBe(timers);
      expect(h.statuses).toEqual(statuses);
    },
  );

  it("U-cb-R12 the reconnect action after a 404 starts a cycle whose first try starts at once", () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).refuse(404);

    h.machine.reconnect();

    expect(h.streams).toHaveLength(2);
    expect(nth(h.streams, 1).attemptId).toBe("a1");
    expect(h.view().phase).toBe("reconnecting");
    nth(h.streams, 1).refuse(404);
    expect(h.view().phase).toBe("stream-not-found");
    expect(h.statuses).toEqual([RUNNING, NOT_FOUND, RECONNECTING, NOT_FOUND]);
  });

  it("U-cb-R13 the reconnect action after an unreadable end opens the ended run's stream at once and reads its end again", async () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });
    nth(h.reads, 0).resolve({ kind: "failed" });
    await settle();

    h.machine.reconnect();

    expect(h.streams).toHaveLength(2);
    expect(nth(h.streams, 1).attemptId).toBe("a1");
    nth(h.streams, 1).open();
    nth(h.streams, 1).event({ type: "end", status: "passed", finishedAt: T2 });
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();
    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([
      RUNNING,
      { kind: "end-unreadable", attemptId: "a1" },
      RECONNECTING,
      endedA1(),
    ]);
  });
});

describe("CheckBarMachine dispose", () => {
  it("U-cb-X1a dispose closes the open stream", () => {
    const h = harness();
    toFollowing(h);

    h.machine.dispose();

    expect(nth(h.streams, 0).closeCalls).toBe(1);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-X1b dispose in the reconnect delay leaves no timer and opens no later stream", () => {
    const h = harness();
    toFollowing(h);
    confirm(h);
    drop(h);

    h.machine.dispose();

    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
    expect(h.streams).toHaveLength(1);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it("U-cb-X1c dispose in a try's confirm window closes the try, leaves no timer and reads nothing", () => {
    const h = harness();
    toFollowing(h);
    confirm(h);
    drop(h);
    vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    nth(h.streams, 1).open();

    h.machine.dispose();

    expect(vi.getTimerCount()).toBe(0);
    expect(nth(h.streams, 1).closeCalls).toBe(1);
    vi.advanceTimersByTime(STREAM_CONFIRM_MS);
    expect(h.reads).toHaveLength(0);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING]);
  });

  it.each([
    {
      id: "U-cb-X1d",
      answer: "naming a started run",
      answerStart: (h: Harness) => nth(h.starts, 0).resolve({ kind: "started", attemptId: "a1" }),
    },
    {
      id: "U-cb-X1j",
      answer: "rejected",
      answerStart: (h: Harness) => nth(h.starts, 0).reject(new Error("network")),
    },
  ])(
    "$id a start answer $answer after dispose opens nothing and keeps the phase",
    async ({ answerStart }) => {
      const h = harness();
      mountIdle(h);
      h.machine.start();
      h.machine.dispose();

      answerStart(h);
      await settle();

      expect(h.streams).toHaveLength(0);
      expect(h.view().phase).toBe("starting");
      expect(h.statuses).toEqual([]);
    },
  );

  it("U-cb-X1e the reconnect action after dispose opens nothing", () => {
    const h = harness();
    toGaveUp(h);
    h.machine.dispose();

    h.machine.reconnect();

    expect(h.streams).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.view().phase).toBe("stream-failed");
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE]);
  });

  it("U-cb-X1f a start after dispose calls no action", () => {
    const h = harness();
    mountIdle(h);
    h.machine.dispose();

    h.machine.start();

    expect(h.starts).toHaveLength(0);
    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([]);
  });

  it("U-cb-X1g attach after dispose opens no stream, reads nothing and keeps the followed id", () => {
    const h = harness();
    toFollowing(h);
    h.machine.dispose();

    h.machine.attach("a2");

    expect(h.streams).toHaveLength(1);
    expect(h.reads).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.view().phase).toBe("following");
    expect(h.view().attemptId).toBe("a1");
    expect(h.statuses).toEqual([RUNNING]);
  });

  it.each([
    {
      id: "U-cb-X1h",
      answer: "a running state",
      answerRead: (h: Harness) =>
        nth(h.reads, 0).resolve(
          stateResult(runningState("a1", { startedAt: T1, checks: [queuedRow("c1")] })),
        ),
    },
    {
      id: "U-cb-X1k",
      answer: "a rejection",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a read answering $answer after dispose leaves the view as it was",
    async ({ answerRead }) => {
      const h = harness();
      mountIdle(h);
      h.machine.attach("a1");
      h.machine.dispose();
      const viewBeforeAnswer = h.view();

      answerRead(h);
      await settle();

      expect(h.view()).toBe(viewBeforeAnswer);
      expect(h.view().attemptChecks).toEqual([]);
      expect(h.view().runStartedAt).toBeNull();
      expect(h.view().isStateUnreadable).toBe(false);
      expect(h.statuses).toEqual([RUNNING]);
    },
  );

  it("U-cb-X1i handlers of the disposed connection and a second dispose change nothing", () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    h.machine.dispose();

    h.machine.dispose();
    nth(h.streams, 0).event({ type: "queued", checkId: "c1" });
    nth(h.streams, 0).serverClose();

    expect(nth(h.streams, 0).closeCalls).toBe(1);
    expect(h.view().attemptChecks).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.streams).toHaveLength(1);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-X1l becoming visible after dispose reads nothing", () => {
    const h = harness();
    mountIdle(h);
    h.machine.dispose();

    h.machine.becameVisible();

    expect(h.reads).toHaveLength(0);
    expect(h.statuses).toEqual([]);
  });

  it.each([
    {
      id: "U-cb-X1m",
      answer: "a newer finished run",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve(stateResult(finishedState("a1"))),
    },
    {
      id: "U-cb-X1n",
      answer: "a rejection",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a visibility read answering $answer after dispose leaves the view as it was",
    async ({ answerRead }) => {
      const h = harness();
      h.machine.mount(stateResult(finishedState("a0")));
      h.machine.becameVisible();
      h.machine.dispose();
      const viewBeforeAnswer = h.view();

      answerRead(h);
      await settle();

      expect(h.view()).toBe(viewBeforeAnswer);
      expect(h.statuses).toEqual([]);
    },
  );

  it.each([
    {
      id: "U-cb-X1o",
      answer: "a state with no run going",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve(stateResult(finishedState("a1"))),
    },
    {
      id: "U-cb-X1p",
      answer: "a rejection",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a refusal read answering $answer after dispose leaves the view as it was",
    async ({ answerRead }) => {
      const h = harness();
      await toRefusalRead(h);
      h.machine.dispose();
      const viewBeforeAnswer = h.view();

      answerRead(h);
      await settle();

      expect(h.view()).toBe(viewBeforeAnswer);
      expect(h.statuses).toEqual([]);
    },
  );
});

// These tests dispose from inside a callback, which the page must not do with any other method:
// they show that a synchronous unmount stops the step that called back.
describe("CheckBarMachine dispose inside a callback", () => {
  it.each([
    {
      id: "U-cb-X2a",
      callback: "the reconnecting status",
      hook: (h: Harness) => {
        h.hooks.onStatus = (status) => {
          if (status.kind === "reconnecting") h.machine.dispose();
        };
      },
      statuses: [RUNNING, RECONNECTING],
    },
    {
      id: "U-cb-X2d",
      callback: "the reconnecting view",
      hook: (h: Harness) => {
        h.hooks.onView = (view) => {
          if (view.phase === "reconnecting") h.machine.dispose();
        };
      },
      statuses: [RUNNING],
    },
  ])(
    "$id a dispose inside $callback of a drop arms no retry and opens nothing later",
    ({ hook, statuses }) => {
      const h = harness();
      toFollowing(h);
      nth(h.streams, 0).open();
      hook(h);

      nth(h.streams, 0).serverClose();

      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
      expect(h.streams).toHaveLength(1);
      expect(h.statuses).toEqual(statuses);
    },
  );

  it("U-cb-X2b a dispose inside the reconnect action's reconnecting status opens no try", () => {
    const h = harness();
    toGaveUp(h);
    h.hooks.onStatus = (status) => {
      if (status.kind === "reconnecting") h.machine.dispose();
    };

    h.machine.reconnect();

    expect(h.streams).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
    expect(h.streams).toHaveLength(4);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE, RECONNECTING]);
  });

  it("U-cb-X2c a dispose inside ended follows no other run", async () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });
    h.hooks.onStatus = (status) => {
      if (status.kind === "ended") h.machine.dispose();
    };

    nth(h.reads, 0).resolve(stateResult(finishedState("a1", { runningAttemptId: "a2" })));
    await settle();

    expect(h.streams).toHaveLength(1);
    expect(h.reads).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.view().phase).toBe("idle");
    expect(h.view().attemptId).toBeNull();
    vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
    expect(h.streams).toHaveLength(1);
    expect(h.statuses).toEqual([
      RUNNING,
      { kind: "ended", attemptId: "a1", state: finishedState("a1", { runningAttemptId: "a2" }) },
    ]);
  });

  it("U-cb-X2e a dispose inside the expiry's view reports no expiry", () => {
    const h = harness();
    h.hooks.onView = (view) => {
      if (view.phase === "session-expired") h.machine.dispose();
    };

    h.machine.mount({ kind: "unauthenticated" });

    expect(h.sessionExpired).not.toHaveBeenCalled();
    expect(h.view().phase).toBe("session-expired");
    expect(h.statuses).toEqual([]);
  });

  it("U-cb-X2f a dispose inside the nothing-to-run rule of a refusal read leaves the view and sets no status", async () => {
    const h = harness();
    await toRefusalRead(h);
    h.hooks.isNothingToRun = () => {
      h.machine.dispose();
      return true;
    };
    const viewBeforeAnswer = h.view();

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view()).toBe(viewBeforeAnswer);
    expect(h.statuses).toEqual([]);
  });
});

describe("CheckBarMachine visibility re-read", () => {
  it.each([
    { id: "U-cb-V1a", phase: "idle", arrange: (h: Harness) => mountIdle(h), statuses: [] },
    {
      id: "U-cb-V1b",
      phase: "stream-failed",
      arrange: (h: Harness) => toGaveUp(h),
      statuses: [RUNNING, RECONNECTING, UNREACHABLE],
    },
    {
      id: "U-cb-V1c",
      phase: "stream-not-found",
      arrange: (h: Harness) => toNotFound(h),
      statuses: [RUNNING, NOT_FOUND],
    },
    {
      id: "U-cb-V1d",
      phase: "end-unreadable",
      arrange: (h: Harness) => toEndUnreadable(h),
      statuses: [RUNNING, { kind: "end-unreadable", attemptId: "a1" } satisfies CheckBarStatus],
    },
  ])(
    "$id becoming visible in $phase reads once and opens nothing",
    async ({ arrange, statuses }) => {
      const h = harness();
      await arrange(h);
      const readCount = h.reads.length;
      const streamCount = h.streams.length;

      h.machine.becameVisible();

      expect(h.reads).toHaveLength(readCount + 1);
      expect(h.streams).toHaveLength(streamCount);
      expect(h.statuses).toEqual(statuses);
    },
  );

  it.each([
    {
      id: "U-cb-V2a",
      phase: "starting",
      arrange: (h: Harness) => {
        mountIdle(h);
        h.machine.start();
      },
      statuses: [],
    },
    {
      id: "U-cb-V2b",
      phase: "following",
      arrange: (h: Harness) => toFollowing(h),
      statuses: [RUNNING],
    },
    {
      id: "U-cb-V2c",
      phase: "reconnecting",
      arrange: (h: Harness) => {
        toFollowing(h);
        confirm(h);
        drop(h);
      },
      statuses: [RUNNING, RECONNECTING],
    },
    {
      id: "U-cb-V2d",
      phase: "ending",
      arrange: (h: Harness) => {
        toFollowing(h);
        h.lastStream().open();
        h.lastStream().event({ type: "end", status: "passed", finishedAt: T2 });
      },
      statuses: [RUNNING],
    },
  ])("$id becoming visible in $phase reads nothing", ({ arrange, statuses }) => {
    const h = harness();
    arrange(h);
    const readCount = h.reads.length;
    const streamCount = h.streams.length;

    h.machine.becameVisible();

    expect(h.reads).toHaveLength(readCount);
    expect(h.streams).toHaveLength(streamCount);
    expect(h.statuses).toEqual(statuses);
  });

  it.each([
    {
      id: "U-cb-V3a",
      answer: "a state",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve(stateResult(idleState())),
    },
    {
      id: "U-cb-V3b",
      answer: "a failure",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve({ kind: "failed" }),
    },
  ])(
    "$id a second visibility change while the read is pending reads nothing; after $answer the next one reads",
    async ({ answerRead }) => {
      const h = harness();
      mountIdle(h);
      h.machine.becameVisible();

      h.machine.becameVisible();
      expect(h.reads).toHaveLength(1);
      answerRead(h);
      await settle();
      h.machine.becameVisible();

      expect(h.reads).toHaveLength(2);
      expect(h.statuses).toEqual([]);
    },
  );

  it("U-cb-V4 a visibility read in idle that finds a run going follows it with the read's rows and start time", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.becameVisible();

    nth(h.reads, 0).resolve(
      stateResult(runningState("a1", { startedAt: T1, checks: [queuedRow("c1")] })),
    );
    await settle();

    expect(h.streams).toHaveLength(1);
    expect(nth(h.streams, 0).attemptId).toBe("a1");
    expect(h.reads).toHaveLength(1);
    expect(h.view().phase).toBe("following");
    expect(h.view().runStartedAt).toEqual(T1);
    expect(h.view().attemptChecks).toEqual([queuedRow("c1")]);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it.each([
    {
      id: "U-cb-V5a",
      phase: "stream-failed",
      arrange: (h: Harness) => toGaveUp(h),
      statuses: [RUNNING, RECONNECTING, UNREACHABLE],
    },
    {
      id: "U-cb-V5b",
      phase: "stream-not-found",
      arrange: (h: Harness) => toNotFound(h),
      statuses: [RUNNING, NOT_FOUND],
    },
    {
      id: "U-cb-V5c",
      phase: "end-unreadable",
      arrange: (h: Harness) => toEndUnreadable(h),
      statuses: [RUNNING, { kind: "end-unreadable", attemptId: "a1" } satisfies CheckBarStatus],
    },
  ])(
    "$id a visibility read in $phase that finds the followed run going attaches again",
    async ({ arrange, statuses }) => {
      const h = harness();
      await arrange(h);
      h.machine.becameVisible();
      const streamCount = h.streams.length;
      const readCount = h.reads.length;

      lastRead(h).resolve(
        stateResult(runningState("a1", { startedAt: T1, checks: [queuedRow("c1")] })),
      );
      await settle();

      expect(h.streams).toHaveLength(streamCount + 1);
      expect(h.lastStream().attemptId).toBe("a1");
      expect(h.reads).toHaveLength(readCount);
      expect(h.view().phase).toBe("following");
      expect(h.view().attemptChecks).toEqual([queuedRow("c1")]);
      expect(h.statuses).toEqual([...statuses, RUNNING]);
    },
  );

  it.each([
    {
      id: "U-cb-V5d",
      phase: "stream-failed",
      arrange: (h: Harness) => toGaveUp(h),
      statuses: [RUNNING, RECONNECTING, UNREACHABLE],
    },
    {
      id: "U-cb-V5e",
      phase: "stream-not-found",
      arrange: (h: Harness) => toNotFound(h),
      statuses: [RUNNING, NOT_FOUND],
    },
    {
      id: "U-cb-V5f",
      phase: "end-unreadable",
      arrange: (h: Harness) => toEndUnreadable(h),
      statuses: [RUNNING, { kind: "end-unreadable", attemptId: "a1" } satisfies CheckBarStatus],
    },
  ])(
    "$id a visibility read in $phase that finds another run going follows that run",
    async ({ arrange, statuses }) => {
      const h = harness();
      await arrange(h);
      h.machine.becameVisible();
      const streamCount = h.streams.length;
      const readCount = h.reads.length;

      lastRead(h).resolve(
        stateResult(runningState("a2", { startedAt: T1, checks: [queuedRow("c2")] })),
      );
      await settle();

      expect(h.streams).toHaveLength(streamCount + 1);
      expect(h.lastStream().attemptId).toBe("a2");
      expect(h.reads).toHaveLength(readCount);
      expect(h.view().attemptId).toBe("a2");
      expect(h.view().runStartedAt).toEqual(T1);
      expect(h.view().attemptChecks).toEqual([queuedRow("c2")]);
      expect(h.statuses).toEqual([...statuses, RUNNING]);
    },
  );

  it("U-cb-V6 a visibility read in idle that finds a run other than the baseline ended sets ended with re-announce", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.becameVisible();

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.streams).toHaveLength(0);
    expect(h.statuses).toEqual([visibilityEnded("a1", finishedState("a1"))]);
  });

  it.each([
    {
      id: "U-cb-V7a",
      phase: "stream-failed",
      arrange: (h: Harness) => toGaveUp(h),
      statuses: [RUNNING, RECONNECTING, UNREACHABLE],
    },
    {
      id: "U-cb-V7b",
      phase: "stream-not-found",
      arrange: (h: Harness) => toNotFound(h),
      statuses: [RUNNING, NOT_FOUND],
    },
    {
      id: "U-cb-V7c",
      phase: "end-unreadable",
      arrange: (h: Harness) => toEndUnreadable(h),
      statuses: [RUNNING, { kind: "end-unreadable", attemptId: "a1" } satisfies CheckBarStatus],
    },
  ])(
    "$id a visibility read in $phase that finds the followed run ended sets ended with re-announce and drops the run",
    async ({ arrange, statuses }) => {
      const h = harness();
      await arrange(h);
      h.machine.becameVisible();
      const streamCount = h.streams.length;

      lastRead(h).resolve(stateResult(finishedState("a1")));
      await settle();

      expect(h.view().phase).toBe("idle");
      expect(h.view().attemptId).toBeNull();
      expect(h.view().attemptChecks).toEqual([]);
      expect(h.streams).toHaveLength(streamCount);
      expect(h.statuses).toEqual([...statuses, visibilityEnded("a1", finishedState("a1"))]);
    },
  );

  it.each([
    {
      id: "U-cb-V7d",
      phase: "stream-failed",
      arrange: (h: Harness) => toGaveUp(h),
      statuses: [RUNNING, RECONNECTING, UNREACHABLE],
    },
    {
      id: "U-cb-V7e",
      phase: "stream-not-found",
      arrange: (h: Harness) => toNotFound(h),
      statuses: [RUNNING, NOT_FOUND],
    },
    {
      id: "U-cb-V7f",
      phase: "end-unreadable",
      arrange: (h: Harness) => toEndUnreadable(h),
      statuses: [RUNNING, { kind: "end-unreadable", attemptId: "a1" } satisfies CheckBarStatus],
    },
  ])(
    "$id a visibility read in $phase that finds another run ended last sets ended for that run and drops the followed one",
    async ({ arrange, statuses }) => {
      const h = harness();
      await arrange(h);
      h.machine.becameVisible();

      lastRead(h).resolve(stateResult(finishedState("a2")));
      await settle();

      expect(h.view().phase).toBe("idle");
      expect(h.view().attemptId).toBeNull();
      expect(h.statuses).toEqual([...statuses, visibilityEnded("a2", finishedState("a2"))]);
    },
  );

  it("U-cb-V8 a visibility read that finds the baseline's run sets no status and shows the read's state", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.becameVisible();
    const answerState: CheckStateView = { ...finishedState("a0"), passedCount: 1 };

    nth(h.reads, 0).resolve(stateResult(answerState));
    await settle();

    expect(h.view().state).toBe(answerState);
    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([]);
  });

  it.each([
    {
      id: "U-cb-V9a",
      answer: "failed",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve({ kind: "failed" }),
    },
    {
      id: "U-cb-V9b",
      answer: "rejected",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a visibility read $answer after give-up sets no status and keeps the run",
    async ({ answerRead }) => {
      const h = harness();
      toGaveUp(h);
      h.machine.becameVisible();

      answerRead(h);
      await settle();

      expect(h.view().phase).toBe("stream-failed");
      expect(h.view().attemptId).toBe("a1");
      expect(h.view().isStateUnreadable).toBe(true);
      expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE]);
    },
  );

  it("U-cb-V10 a visibility read answered after a start was pressed changes nothing; the start is answered and the next change reads", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.becameVisible();
    h.machine.start();

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("starting");
    expect(h.view().state).toEqual(finishedState("a0"));
    nth(h.starts, 0).resolve({ kind: "start-failed" });
    await settle();
    expect(h.view().phase).toBe("idle");
    h.machine.becameVisible();
    expect(h.reads).toHaveLength(2);
    expect(h.statuses).toEqual([{ kind: "start-failed" }]);
  });

  it("U-cb-V11 a visibility read answered after the reconnect action changes nothing in the cycle; after the next give-up a change reads", async () => {
    const h = harness();
    toGaveUp(h);
    h.machine.becameVisible();
    h.machine.reconnect();

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("reconnecting");
    expect(h.streams).toHaveLength(5);
    expect(nth(h.streams, 4).closeCalls).toBe(0);
    h.lastStream().fail();
    failTry(h);
    failTry(h);
    h.machine.becameVisible();
    expect(h.reads).toHaveLength(2);
    expect(h.statuses).toEqual([RUNNING, RECONNECTING, UNREACHABLE, RECONNECTING, UNREACHABLE]);
  });

  it("U-cb-V12 a visibility read superseded by an attach read changes nothing when it answers, and the next change reads", async () => {
    const h = harness();
    toGaveUp(h);
    h.machine.becameVisible();
    expect(h.reads).toHaveLength(1);
    h.machine.attach("a2");
    h.lastStream().refuse(503);
    for (let attempt = 0; attempt < h.reconnectAttempts; attempt += 1) {
      vi.advanceTimersByTime(RECONNECT_DELAY_MS);
      h.lastStream().refuse(503);
    }

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("stream-failed");
    expect(h.view().attemptId).toBe("a2");
    const readCount = h.reads.length;
    h.machine.becameVisible();
    expect(h.reads).toHaveLength(readCount + 1);
    expect(h.statuses).toEqual([
      RUNNING,
      RECONNECTING,
      UNREACHABLE,
      RUNNING,
      RECONNECTING,
      UNREACHABLE,
    ]);
  });

  it("U-cb-V13 a visibility read answered after a reconnect cycle gave up again applies", async () => {
    const h = harness();
    toGaveUp(h);
    h.machine.becameVisible();
    h.machine.reconnect();
    h.lastStream().fail();
    failTry(h);
    failTry(h);

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([
      RUNNING,
      RECONNECTING,
      UNREACHABLE,
      RECONNECTING,
      UNREACHABLE,
      visibilityEnded("a1", finishedState("a1")),
    ]);
  });
});

describe("CheckBarMachine restore read", () => {
  it("U-cb-RS1 a restore read that finds a newer end reports it as restored", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.restore();

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([{ kind: "restored", state: finishedState("a1") }]);
  });

  it("U-cb-RS2 a run a restore read reported becomes the baseline", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.restore();
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.statuses).toEqual([{ kind: "restored", state: finishedState("a1") }]);
  });

  it("U-cb-RS3 a restore read that finds a run going follows it", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.restore();

    nth(h.reads, 0).resolve(stateResult(runningState("a1")));
    await settle();

    expect(h.view().phase).toBe("following");
    expect(h.lastStream().attemptId).toBe("a1");
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-RS4 a restore after dispose reads nothing", () => {
    const h = harness();
    mountIdle(h);
    h.machine.dispose();

    h.machine.restore();

    expect(h.reads).toHaveLength(0);
  });

  it("U-cb-RS5 a restore while a run is followed reads nothing", () => {
    const h = harness();
    toFollowing(h);

    h.machine.restore();

    expect(h.reads).toHaveLength(0);
  });
});

describe("CheckBarMachine re-read baseline", () => {
  it("U-cb-BL1 the end of the followed run becomes the baseline", async () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.statuses).toEqual([RUNNING, endedA1()]);
  });

  it("U-cb-BL2 an end read that finds a later run finished takes that run as the baseline", async () => {
    const h = harness();
    toFollowing(h);
    nth(h.streams, 0).open();
    nth(h.streams, 0).event({ type: "end", status: "passed", finishedAt: T2 });
    nth(h.reads, 0).resolve(stateResult(finishedState("a2")));
    await settle();
    const endedByEndRead: CheckBarStatus = {
      kind: "ended",
      attemptId: "a1",
      state: finishedState("a2"),
    };

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a2")));
    await settle();

    expect(h.statuses).toEqual([RUNNING, endedByEndRead]);
  });

  it("U-cb-BL3 a run shown by a visibility read becomes the baseline", async () => {
    const h = harness();
    h.machine.mount(stateResult(finishedState("a0")));
    h.machine.becameVisible();
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    const endedByFirstRead = visibilityEnded("a1", finishedState("a1"));

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.statuses).toEqual([endedByFirstRead]);
  });

  it("U-cb-BL4 after a failed load the first read that succeeds sets the baseline and sets no status in idle", async () => {
    const h = harness();
    h.machine.mount({ kind: "failed" });
    h.machine.becameVisible();

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a2")));
    await settle();

    expect(h.view().isStateUnreadable).toBe(false);
    expect(h.statuses).toEqual([visibilityEnded("a2", finishedState("a2"))]);
  });

  it("U-cb-BL5 after a failed load a tab whose followed run's end was unreadable shows the latest end", async () => {
    const h = harness();
    h.machine.mount({ kind: "failed" });
    h.machine.attach("a1");
    nth(h.reads, 0).resolve({ kind: "failed" });
    await settle();
    h.lastStream().open();
    h.lastStream().event({ type: "end", status: "passed", finishedAt: T2 });
    nth(h.reads, 1).resolve({ kind: "failed" });
    await settle();

    h.machine.becameVisible();
    nth(h.reads, 2).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([
      RUNNING,
      { kind: "end-unreadable", attemptId: "a1" },
      visibilityEnded("a1", finishedState("a1")),
    ]);
  });

  it("U-cb-BL7 after a failed load a tab whose followed run's end was unreadable shows the latest end, also of another run", async () => {
    const h = harness();
    h.machine.mount({ kind: "failed" });
    h.machine.attach("a1");
    nth(h.reads, 0).resolve({ kind: "failed" });
    await settle();
    h.lastStream().open();
    h.lastStream().event({ type: "end", status: "passed", finishedAt: T2 });
    nth(h.reads, 1).resolve({ kind: "failed" });
    await settle();

    h.machine.becameVisible();
    nth(h.reads, 2).resolve(stateResult(finishedState("a2")));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.view().attemptId).toBeNull();
    expect(h.statuses).toEqual([
      RUNNING,
      { kind: "end-unreadable", attemptId: "a1" },
      visibilityEnded("a2", finishedState("a2")),
    ]);
  });

  it("U-cb-BL6 after a failed load an attach read that succeeds sets the baseline", async () => {
    const h = harness();
    h.machine.mount({ kind: "failed" });
    h.machine.attach("a1");
    nth(h.reads, 0).resolve(stateResult(finishedState("a0", { runningAttemptId: "a1" })));
    await settle();
    h.lastStream().refuse(404);

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a0")));
    await settle();

    expect(h.view().phase).toBe("stream-not-found");
    expect(h.view().attemptId).toBe("a1");
    expect(h.statuses).toEqual([RUNNING, NOT_FOUND]);
  });
});

describe("CheckBarMachine refusal re-read", () => {
  it("U-cb-RF1 while the refusal read is pending a press, a visibility change and the reconnect action call nothing", async () => {
    const h = harness();
    await toRefusalRead(h);

    h.machine.start();
    h.machine.becameVisible();
    h.machine.reconnect();

    expect(h.starts).toHaveLength(1);
    expect(h.reads).toHaveLength(1);
    expect(h.streams).toHaveLength(0);
    expect(h.statuses).toEqual([]);
  });

  it("U-cb-RF2 a refusal read that shows something to run returns to idle with start-refused carrying that state", async () => {
    const h = harness();
    await toRefusalRead(h);
    const answerState = finishedState("a1");

    nth(h.reads, 0).resolve(stateResult(answerState));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.view().state).toBe(answerState);
    expect(h.streams).toHaveLength(0);
    expect(h.nothingToRunCalls).toEqual([answerState]);
    expect(h.statuses).toEqual([refused({ kind: "state", state: answerState })]);
  });

  it.each([
    {
      id: "U-cb-RF3a",
      answer: "failed",
      answerRead: (h: Harness) => nth(h.reads, 0).resolve({ kind: "failed" }),
    },
    {
      id: "U-cb-RF3b",
      answer: "rejected",
      answerRead: (h: Harness) => nth(h.reads, 0).reject(new Error("network")),
    },
  ])(
    "$id a refusal read $answer returns to idle with start-refused carrying the failure",
    async ({ answerRead }) => {
      const h = harness();
      await toRefusalRead(h);

      answerRead(h);
      await settle();

      expect(h.view().phase).toBe("idle");
      expect(h.view().state).toEqual(idleState());
      expect(h.view().isStateUnreadable).toBe(true);
      expect(h.statuses).toEqual([refused({ kind: "failed" })]);
    },
  );

  it("U-cb-RF4 a refusal read that finds a run going follows it with the read's rows and no start-refused, whatever the nothing-to-run rule says", async () => {
    const h = harness();
    await toRefusalRead(h);
    h.hooks.isNothingToRun = () => true;

    nth(h.reads, 0).resolve(
      stateResult(runningState("a1", { startedAt: T1, checks: [queuedRow("c1")] })),
    );
    await settle();

    expect(h.streams).toHaveLength(1);
    expect(nth(h.streams, 0).attemptId).toBe("a1");
    expect(h.reads).toHaveLength(1);
    expect(h.view().phase).toBe("following");
    expect(h.view().attemptChecks).toEqual([queuedRow("c1")]);
    expect(h.nothingToRunCalls).toEqual([]);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-RF5 a refusal read that shows nothing to run becomes the baseline", async () => {
    const h = harness();
    h.hooks.isNothingToRun = () => true;
    await toRefusalRead(h, finishedState("a0"));
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    const refusedByRead = refused({ kind: "nothing-to-run", state: finishedState("a1") });

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.statuses).toEqual([refusedByRead]);
  });

  it("U-cb-RF6 a refusal read superseded by an attach read changes nothing when it answers", async () => {
    const h = harness();
    await toRefusalRead(h);
    h.machine.attach("a2");

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("following");
    expect(h.view().attemptId).toBe("a2");
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-RF7 a refusal read that shows something to run leaves the baseline", async () => {
    const h = harness();
    await toRefusalRead(h, finishedState("a0"));
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    const refusedByRead = refused({ kind: "state", state: finishedState("a1") });

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.statuses).toEqual([refusedByRead, visibilityEnded("a1", finishedState("a1"))]);
  });

  it("U-cb-RF8 a refusal read whose nothing-to-run rule attaches a run leaves that run followed and a later press calls nothing", async () => {
    const h = harness();
    await toRefusalRead(h);
    h.hooks.isNothingToRun = () => {
      h.machine.attach("a2");
      return true;
    };

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    h.machine.start();

    expect(h.starts).toHaveLength(1);
    expect(h.view().phase).toBe("following");
    expect(h.view().attemptId).toBe("a2");
    expect(h.streams).toHaveLength(1);
    expect(h.statuses).toEqual([RUNNING]);
  });

  it("U-cb-RF9 a nothing-to-run rule that throws answers the press as something to run and the error is thrown from a timer", async () => {
    const h = harness();
    const ruleError = new Error("nothing-to-run rule failed");
    await toRefusalRead(h, finishedState("a0"));
    h.hooks.isNothingToRun = () => {
      throw ruleError;
    };

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([refused({ kind: "state", state: finishedState("a1") })]);
    expect(() => vi.advanceTimersByTime(1)).toThrow(ruleError);
  });

  it("U-cb-RF10 after a failed load a refusal read that shows something to run sets the baseline", async () => {
    const h = harness();
    h.machine.mount({ kind: "failed" });
    h.machine.start();
    nth(h.starts, 0).resolve({ kind: "refused", reason: "no-check-in-next-run" });
    await settle();
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    const refusedByRead = refused({ kind: "state", state: finishedState("a1") });

    h.machine.becameVisible();
    nth(h.reads, 1).resolve(stateResult(finishedState("a2")));
    await settle();

    expect(h.statuses).toEqual([refusedByRead, visibilityEnded("a2", finishedState("a2"))]);
  });

  it("U-cb-RF11 a press, a visibility change and the reconnect action inside the nothing-to-run rule call nothing and the press is answered", async () => {
    const h = harness();
    await toRefusalRead(h);
    h.hooks.isNothingToRun = () => {
      h.machine.start();
      h.machine.becameVisible();
      h.machine.reconnect();
      return true;
    };

    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.starts).toHaveLength(1);
    expect(h.reads).toHaveLength(1);
    expect(h.streams).toHaveLength(0);
    expect(h.view().phase).toBe("idle");
    expect(h.statuses).toEqual([refused({ kind: "nothing-to-run", state: finishedState("a1") })]);
  });

  it("U-cb-RF12 a refusal read whose nothing-to-run rule attaches a run leaves the baseline", async () => {
    const h = harness();
    await toRefusalRead(h, finishedState("a0"));
    h.hooks.isNothingToRun = () => {
      h.machine.attach("a2");
      return true;
    };
    nth(h.reads, 0).resolve(stateResult(finishedState("a1")));
    await settle();
    h.lastStream().refuse(404);

    h.machine.becameVisible();
    lastRead(h).resolve(stateResult(finishedState("a1")));
    await settle();

    expect(h.statuses).toEqual([RUNNING, NOT_FOUND, visibilityEnded("a1", finishedState("a1"))]);
  });

  it("U-cb-RF13 a refusal read that shows nothing to run returns to idle with start-refused carrying that state", async () => {
    const h = harness();
    await toRefusalRead(h);
    h.hooks.isNothingToRun = () => true;
    const answerState = finishedState("a1");

    nth(h.reads, 0).resolve(stateResult(answerState));
    await settle();

    expect(h.view().phase).toBe("idle");
    expect(h.view().state).toBe(answerState);
    expect(h.streams).toHaveLength(0);
    expect(h.nothingToRunCalls).toEqual([answerState]);
    expect(h.statuses).toEqual([refused({ kind: "nothing-to-run", state: answerState })]);
  });
});
