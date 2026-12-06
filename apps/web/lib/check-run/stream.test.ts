// @vitest-environment node
import { describe, expect, it } from "vitest";
import { encodeStreamEvent, OpenStreamCounter, type StreamEvent } from "./stream";

describe("check stream encoding and bound", () => {
  it("U-sse-1 keeps a message with line breaks on one data line", () => {
    const event: StreamEvent = {
      type: "result",
      checkId: "a",
      result: {
        attemptId: "attempt-1",
        status: "failed",
        isCounted: true,
        isFormatError: false,
        isBudgetExhausted: false,
        details: "a\nb\rc",
        rawError: null,
        costUsd: null,
        finishedAt: "2026-12-01T09:00:05.000Z",
      },
    };

    const frame = encodeStreamEvent(1, event);

    const lines = frame.split("\n");
    expect(lines).toEqual(["id: 1", `data: ${JSON.stringify(event)}`, "", ""]);
    expect(JSON.parse(lines[1]?.slice("data: ".length) ?? "")).toEqual(event);
  });

  it("U-cnt-1 refuses a user's stream over the bound and accepts again after a release", () => {
    const counter = new OpenStreamCounter();
    const first = counter.tryAcquire("user-a", 2);
    const second = counter.tryAcquire("user-a", 2);

    const overBound = counter.tryAcquire("user-a", 2);
    const otherUser = counter.tryAcquire("user-b", 2);
    first?.();
    first?.();
    const afterRelease = counter.tryAcquire("user-a", 2);
    const overAgain = counter.tryAcquire("user-a", 2);

    expect(second).not.toBeNull();
    expect(overBound).toBeNull();
    expect(otherUser).not.toBeNull();
    expect(afterRelease).not.toBeNull();
    expect(overAgain).toBeNull();
  });
});
