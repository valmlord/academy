// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { expectNoSecretInLog } from "@/test/log-absence";
import { failedSessionRead, sessionReadRejecting } from "@/test/session-read-failure";
import {
  encodeStreamEvent,
  OpenStreamCounter,
  STREAM_KEEPALIVE_MS,
  type StreamEvent,
  serveCheckStream,
} from "./stream";

const CANARY = "canary-session-token-s1";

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

describe("serveCheckStream on a failed session read", () => {
  it.each(["ECONNREFUSED", "ENOTFOUND"])(
    "U-sess-1 answers 503 and logs connection-failure when the session read fails with %s",
    async (code) => {
      const lines: string[] = [];

      const response = await serveCheckStream(
        {
          courseId: "agentic-dev",
          lessonId: "lesson-a",
          attemptId: "attempt-1",
          signal: new AbortController().signal,
        },
        {
          readSession: sessionReadRejecting(failedSessionRead(code, CANARY)),
          // Never reached: the session read fails first.
          lookupTarget: vi.fn(),
          readAttempt: vi.fn(),
          registry: { subscribe: vi.fn() },
          counter: new OpenStreamCounter(),
          maxStreamsPerUser: 1,
          log: (line) => lines.push(line),
          keepaliveMs: STREAM_KEEPALIVE_MS,
        },
      );

      expect(response.status).toBe(503);
      expect(lines).toEqual([
        "web: check stream failed failure=connection-failure constraint=none",
      ]);
      expectNoSecretInLog(lines, [CANARY]);
    },
  );
});
