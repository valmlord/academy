// @vitest-environment node
import { describe, expect, it } from "vitest";
import { collectingLog } from "@/test/log-absence";
import {
  type AttemptEnd,
  type CheckRunEvent,
  CheckRunRegistry,
  type CommittedResult,
} from "./registry";

const ATTEMPT_ID = "attempt-1";
const STARTED_AT = new Date("2026-12-01T09:00:00Z");

function committed(checkId: string): CommittedResult {
  return {
    checkId,
    checkKind: "command",
    status: "failed",
    isFormatError: false,
    message: "two problems",
    rawError: null,
    finishedAt: new Date("2026-12-01T09:00:05Z"),
  };
}

const END: AttemptEnd = { status: "failed", finishedAt: new Date("2026-12-01T09:00:06Z") };

// A database error whose cause is classified, so a record shows the class taken from the error.
function connectionLost(): Error {
  return new Error("connection lost", { cause: { code: "08006" } });
}

const LISTENER_FAILED = {
  event: "listener-failed",
  failure: "connection-failure",
  constraint: "none",
};

/** Lets every settled promise run its handlers, the registry's rejection handlers included. */
function afterSettle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** A registry with one open attempt whose check `a` is running. */
function runningCheck(): CheckRunRegistry {
  const registry = new CheckRunRegistry(collectingLog().log);
  registry.openAttempt(ATTEMPT_ID);
  registry.checkStarted(ATTEMPT_ID, "a", STARTED_AT);
  return registry;
}

describe("CheckRunRegistry", () => {
  it("U-reg-1 hands out a point-in-time copy of the running checks", () => {
    const registry = runningCheck();
    const before = registry.runningChecks(ATTEMPT_ID);

    registry.recordResult(ATTEMPT_ID, committed("a"));

    expect([...before]).toEqual([["a", STARTED_AT]]);
    expect(registry.runningChecks(ATTEMPT_ID).size).toBe(0);
  });

  it("U-reg-2 reads an unknown attempt as empty without creating an entry", () => {
    const registry = new CheckRunRegistry(collectingLog().log);

    const running = registry.runningChecks("unknown");
    const started = registry.startedChecks("unknown");

    expect(running.size).toBe(0);
    expect(started).toBeNull();
    expect(registry.subscribe("unknown", () => undefined)).toBeNull();
  });

  it("U-reg-3 keeps a recorded check started, ends the attempt and ignores a late unsubscribe", () => {
    const registry = new CheckRunRegistry(collectingLog().log);
    const events: CheckRunEvent[] = [];
    registry.openAttempt(ATTEMPT_ID);
    const unsubscribe = registry.subscribe(ATTEMPT_ID, (event) => events.push(event));
    registry.checkStarted(ATTEMPT_ID, "a", STARTED_AT);
    const end: AttemptEnd = { status: "failed", finishedAt: new Date("2026-12-01T09:00:06Z") };

    registry.recordResult(ATTEMPT_ID, committed("a"));
    const runningAfterResult = registry.runningChecks(ATTEMPT_ID);
    const startedAfterResult = registry.startedChecks(ATTEMPT_ID);
    registry.closeAttempt(ATTEMPT_ID, end);

    expect(runningAfterResult.has("a")).toBe(false);
    expect(startedAfterResult).toEqual(new Set(["a"]));
    expect(events.map((event) => event.type)).toEqual(["running", "result", "end"]);
    expect(events[1]).toEqual({ type: "result", attemptId: ATTEMPT_ID, result: committed("a") });
    expect(events[2]).toEqual({ type: "end", attemptId: ATTEMPT_ID, end });
    expect(registry.startedChecks(ATTEMPT_ID)).toBeNull();
    expect(registry.subscribe(ATTEMPT_ID, () => undefined)).toBeNull();
    expect(() => unsubscribe?.()).not.toThrow();
    expect(registry.startedChecks(ATTEMPT_ID)).toBeNull();
  });

  it("U-reg-4 records nothing for a check that starts on an attempt with no entry", () => {
    const registry = new CheckRunRegistry(collectingLog().log);

    const isRecorded = registry.checkStarted(ATTEMPT_ID, "a", STARTED_AT);

    expect(isRecorded).toBe(false);
    expect(registry.startedChecks(ATTEMPT_ID)).toBeNull();
    expect(registry.subscribe(ATTEMPT_ID, () => undefined)).toBeNull();
  });

  it("U-reg-5 a throwing listener is removed and a second listener still receives the event", () => {
    const collected = collectingLog();
    const registry = new CheckRunRegistry(collected.log);
    registry.openAttempt(ATTEMPT_ID);
    const received: CheckRunEvent[] = [];
    registry.subscribe(ATTEMPT_ID, () => {
      throw connectionLost();
    });
    registry.subscribe(ATTEMPT_ID, (event) => received.push(event));

    registry.checkStarted(ATTEMPT_ID, "a", STARTED_AT);

    expect(received.map((event) => event.type)).toEqual(["running"]);
    expect(collected.records).toEqual([LISTENER_FAILED]);
  });

  it("U-reg-6 a listener whose returned promise rejects is removed after the rejection settles", async () => {
    const collected = collectingLog();
    const registry = new CheckRunRegistry(collected.log);
    registry.openAttempt(ATTEMPT_ID);
    let rejectingCalls = 0;
    registry.subscribe(ATTEMPT_ID, async () => {
      rejectingCalls += 1;
      throw connectionLost();
    });
    registry.subscribe(ATTEMPT_ID, async (event) => {
      if (event.type === "end") throw connectionLost();
    });

    registry.checkStarted(ATTEMPT_ID, "a", STARTED_AT);
    await afterSettle();
    const recordsAfterFirst = [...collected.records];
    registry.recordResult(ATTEMPT_ID, committed("a"));
    const callsAfterSecond = rejectingCalls;
    expect(() => registry.closeAttempt(ATTEMPT_ID, END)).not.toThrow();
    await afterSettle();

    expect(recordsAfterFirst).toEqual([LISTENER_FAILED]);
    expect(callsAfterSecond).toBe(1);
    expect(collected.records).toEqual([LISTENER_FAILED, LISTENER_FAILED]);
    expect(registry.startedChecks(ATTEMPT_ID)).toBeNull();
  });

  it("U-reg-7 dropAttempt wakes listeners with dropped and removes the entry", () => {
    const registry = runningCheck();
    const events: CheckRunEvent[] = [];
    registry.subscribe(ATTEMPT_ID, (event) => events.push(event));

    const drops = () => {
      registry.dropAttempt(ATTEMPT_ID);
      registry.dropAttempt(ATTEMPT_ID);
      registry.dropAttempt("unknown");
    };

    expect(drops).not.toThrow();
    expect(events).toEqual([{ type: "dropped", attemptId: ATTEMPT_ID }]);
    expect(registry.startedChecks(ATTEMPT_ID)).toBeNull();
    expect(registry.runningChecks(ATTEMPT_ID).size).toBe(0);
    expect(registry.subscribe(ATTEMPT_ID, () => undefined)).toBeNull();
    expect(registry.checkStarted(ATTEMPT_ID, "b", STARTED_AT)).toBe(false);
  });
});
