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
  nth,
  passedResult,
  queuedRow,
  runningState,
  settle,
  stateResult,
  T1,
  T2,
  toFollowing,
  toGaveUp,
} from "@/test/check-bar-machine";
import { STREAM_RETRY_MS } from "../check-run/stream";
import {
  type CheckBarStatus,
  RECONNECT_DELAY_MS,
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

function mountIdle(h: Harness): void {
  h.machine.mount(stateResult(idleState()));
}

/** After an expiry: no timer opens a stream, and neither start() nor reconnect() acts or emits. */
function expectInertAfterExpiry(h: Harness): void {
  const streamCount = h.streams.length;
  const startCount = h.starts.length;
  const statuses = [...h.statuses];
  vi.advanceTimersByTime(2 * RECONNECT_DELAY_MS);
  expect(h.streams).toHaveLength(streamCount);
  h.machine.start();
  expect(h.starts).toHaveLength(startCount);
  h.machine.reconnect();
  expect(h.streams).toHaveLength(streamCount);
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

  it("U-cb-S2 a start refused for a running run follows that run and reads the state; a failed read marks the state unreadable", async () => {
    const h = harness();
    mountIdle(h);
    h.machine.start();

    nth(h.starts, 0).resolve({ kind: "check-running", runningAttemptId: "a1" });
    await settle();

    expect(h.streams).toHaveLength(1);
    expect(nth(h.streams, 0).attemptId).toBe("a1");
    expect(h.reads).toHaveLength(1);
    expect(h.view().phase).toBe("following");
    nth(h.reads, 0).resolve({ kind: "failed" });
    await settle();
    expect(h.view().isStateUnreadable).toBe(true);
    expect(h.view().phase).toBe("following");
    expect(h.statuses).toEqual([RUNNING]);
  });

  it.each([
    {
      id: "U-cb-S3a",
      answer: "refused no-check-in-next-run",
      settleStart: (h: Harness) =>
        nth(h.starts, 0).resolve({ kind: "refused", reason: "no-check-in-next-run" }),
      status: { kind: "start-refused", reason: "no-check-in-next-run" } satisfies CheckBarStatus,
    },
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
});
