// @vitest-environment node
import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CAPTURE_TIMEOUT_MS, ENSURE_TIMEOUT_MS, REMOVE_TIMEOUT_MS } from "../workspace/timeouts";
import {
  DELETION_SWEEP_INTERVAL_MS,
  type DeletionSweepDeps,
  deletionSettleMs,
  EXISTING_USER_RECORD_MAX_AGE_MS,
  type SweepTimers,
  startAccountDeletionSweep,
} from "./deletion-sweep";

// U-sweep: the sweep's loop, its armed line and its bounds. Nothing listens on the database address, so every
// statement of a start or a pass fails and is logged as a failed sweep.

const DEAD_DATABASE_URL = "postgres://nobody:nothing@127.0.0.1:1/none";
const COURSE_ROOT = new URL("../../../../course", import.meta.url);

interface ManualTimers extends SweepTimers {
  pending: { fn: () => void; ms: number }[];
}

function manualTimers(events: string[] = []): ManualTimers {
  const pending: { fn: () => void; ms: number }[] = [];
  return {
    pending,
    set(fn, ms) {
      events.push(`set ${ms}`);
      pending.push({ fn, ms });
    },
  };
}

function sweepDeps(settleMs: number, events: string[] = []) {
  const removed: string[] = [];
  const deps: DeletionSweepDeps = {
    databaseUrl: DEAD_DATABASE_URL,
    removeAll: async (userId) => {
      removed.push(userId);
      return true;
    },
    settleMs,
    logError: (line) => events.push(`error ${line}`),
    logInfo: (line) => events.push(`info ${line}`),
  };
  return { deps, removed };
}

describe("account deletion sweep", () => {
  it("U-sweep-loop arms the next pass once, only after the current pass settled, also after a failed pass", async () => {
    const events: string[] = [];
    const timers = manualTimers();
    const { deps, removed } = sweepDeps(180_000, events);
    await startAccountDeletionSweep(deps, timers);
    const [first] = timers.pending;
    if (first === undefined) throw new Error("the start armed no pass");

    first.fn();
    const armedWhilePending = timers.pending.length;
    await vi.waitFor(() => expect(timers.pending).toHaveLength(2));

    expect(first.ms).toBe(0);
    expect(armedWhilePending).toBe(1);
    expect(timers.pending[1]?.ms).toBe(DELETION_SWEEP_INTERVAL_MS);
    expect(events.filter((line) => line.startsWith("error "))).toEqual([
      expect.stringMatching(/^error web: account deletion sweep failed: /),
      expect.stringMatching(/^error web: account deletion sweep failed: /),
    ]);
    expect(removed).toEqual([]);
  });

  it("U-armed logs the armed line once with the settle time and interval it uses, also when the start drop fails", async () => {
    const events: string[] = [];
    const timers = manualTimers(events);
    const { deps } = sweepDeps(210_000, events);

    await startAccountDeletionSweep(deps, timers);

    const infoLines = events.filter((line) => line.startsWith("info "));
    expect(infoLines).toEqual([
      "info web: account deletion sweep armed: settle 210 s, a pass now and 5 min after each pass ends",
    ]);
    expect(events.indexOf("set 0")).toBeGreaterThanOrEqual(0);
    expect(events.indexOf("set 0")).toBeLessThan(events.indexOf(infoLines[0] ?? ""));
    expect(events).toContainEqual(
      expect.stringMatching(/^error web: account deletion sweep failed: /),
    );
  });

  it.each([
    { captureTimeoutMs: 90_000, ensureTimeoutMs: 150_000 },
    { captureTimeoutMs: 150_000, ensureTimeoutMs: 90_000 },
  ])(
    "U-settle-1 the settle time is the longer of the capture and PUT W bounds plus the margin (%o)",
    (bounds) => {
      expect(deletionSettleMs(bounds)).toBe(210_000);
    },
  );

  it("U-settle-2 the settle time with today's workspace bounds is the 180 s the ADRs state", () => {
    const settleMs = deletionSettleMs({
      captureTimeoutMs: CAPTURE_TIMEOUT_MS,
      ensureTimeoutMs: ENSURE_TIMEOUT_MS,
    });

    expect(settleMs).toBe(180_000);
  });

  it("U-bound a deletion of today's content ends within the age after which an existing user's record is dropped", () => {
    const lessonCount = readdirSync(COURSE_ROOT, { recursive: true, encoding: "utf8" }).filter(
      (path) => basename(path) === "lesson.yaml",
    ).length;

    expect(lessonCount).toBeGreaterThan(0);
    expect((lessonCount + 1) * REMOVE_TIMEOUT_MS).toBeLessThan(EXISTING_USER_RECORD_MAX_AGE_MS);
  });
});
