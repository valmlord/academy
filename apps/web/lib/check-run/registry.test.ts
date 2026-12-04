// @vitest-environment node
import { describe, expect, it } from "vitest";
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

/** A registry with one open attempt whose check `a` is running. */
function runningCheck(): CheckRunRegistry {
  const registry = new CheckRunRegistry();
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
    const registry = new CheckRunRegistry();

    const running = registry.runningChecks("unknown");
    const started = registry.startedChecks("unknown");

    expect(running.size).toBe(0);
    expect(started).toBeNull();
    expect(registry.subscribe("unknown", () => undefined)).toBeNull();
  });

  it("U-reg-3 keeps a recorded check started, ends the attempt and ignores a late unsubscribe", () => {
    const registry = new CheckRunRegistry();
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
    const registry = new CheckRunRegistry();

    const isRecorded = registry.checkStarted(ATTEMPT_ID, "a", STARTED_AT);

    expect(isRecorded).toBe(false);
    expect(registry.startedChecks(ATTEMPT_ID)).toBeNull();
    expect(registry.subscribe(ATTEMPT_ID, () => undefined)).toBeNull();
  });
});
