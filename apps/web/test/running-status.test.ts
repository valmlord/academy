// @vitest-environment node
import { describe, expect, it } from "vitest";
import { agentApiKeyNote, environmentRunningStatus, workspaceResetNote } from "@/lib/copy";
import { runningStatusPattern } from "../e2e/running-status";

// The running status pattern (#170): the status and an optional note, with or without the agent API key note
// after them, and nothing else.

const R = environmentRunningStatus;
const K = agentApiKeyNote;
const N = workspaceResetNote;

describe("runningStatusPattern", () => {
  it("matches the running status alone", () => {
    expect(runningStatusPattern().test(R)).toBe(true);
  });

  it("matches the running status followed by the key note", () => {
    expect(runningStatusPattern().test(R + K)).toBe(true);
  });

  it("matches the running status, the reset note, then the key note", () => {
    expect(runningStatusPattern(N).test(R + N + K)).toBe(true);
  });

  it("rejects the key note before the reset note", () => {
    expect(runningStatusPattern(N).test(R + K + N)).toBe(false);
  });

  it("rejects text after the key note", () => {
    expect(runningStatusPattern().test(`${R + K}x`)).toBe(false);
  });

  it("rejects the key note with its first full stop replaced", () => {
    expect(K).toContain(".");

    expect(runningStatusPattern().test(R + K.replace(".", "x"))).toBe(false);
  });
});
