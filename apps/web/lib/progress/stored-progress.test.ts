// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type StoredProgress, settleProgressRead } from "./stored-progress";

describe("settleProgressRead", () => {
  it("returns the read's progress and logs nothing when the read succeeds", async () => {
    const progress: StoredProgress = new Map([["course", new Map([["lesson", "completed"]])]]);
    const lines: string[] = [];

    const settled = await settleProgressRead(
      async () => progress,
      (line) => lines.push(line),
    );

    expect(settled).toEqual({ kind: "read", progress });
    expect(lines).toEqual([]);
  });

  it("returns failed and logs the error's name and code but not its message when the read throws", async () => {
    const error = Object.assign(new Error("secret-token in message"), { code: "57014" });
    const lines: string[] = [];

    const settled = await settleProgressRead(
      async () => {
        throw error;
      },
      (line) => lines.push(line),
    );

    expect(settled).toEqual({ kind: "failed" });
    expect(lines).toEqual(["web: progress read failed: Error (57014)"]);
    expect(lines.join("\n")).not.toContain("secret-token");
  });
});
