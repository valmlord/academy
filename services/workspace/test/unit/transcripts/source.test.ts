import { PassThrough, type Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { watchArchive } from "../../../src/transcripts/source.js";

const DEADLINE_MS = 2_000;

/** Resolves with whether the stream closed before the deadline. */
async function closesWithin(stream: Readable, deadlineMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), deadlineMs);
    stream.once("close", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

describe("watched archive", () => {
  it("keeps an error emitted before anyone reads, without an uncaught exception", async () => {
    const stream = new PassThrough();
    const uncaught: unknown[] = [];
    const record = (error: unknown): void => {
      uncaught.push(error);
    };
    process.on("uncaughtException", record);
    try {
      const archive = watchArchive(stream);
      const reset = Object.assign(new Error("fixture reset"), { code: "ECONNRESET" });
      const closing = closesWithin(stream, DEADLINE_MS);

      setImmediate(() => stream.destroy(reset));
      const isClosed = await closing;

      expect(uncaught).toEqual([]);
      expect(archive.error()).toBe(reset);
      expect(isClosed).toBe(true);
    } finally {
      process.off("uncaughtException", record);
    }
  });
});
