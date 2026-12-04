import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "vitest";
import { z } from "zod";
import { CHECK_CLEANUP_TIMEOUT_MS, CLEANUP_POLL_MS } from "../../src/docker/check-process.js";
import { ENGINE_TIMEOUT_MS } from "../../src/docker/engine.js";
import type { CheckSlot } from "../../src/identity.js";
import { type UidProcess, uidProcesses } from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT, FIXTURE_LESSON_DIR } from "./fixtures.js";

// Helpers for the check route's integration tests, with waits that each take a cap, so a wait that runs out
// returns and the assertion after it is the one that fails.

/** A PUT, a POST stop or a DELETE: the engine's inactivity timeout for one call (`ENGINE_TIMEOUT_MS`). */
export const PUT_CAP_MS = ENGINE_TIMEOUT_MS;
/**
 * A run's `fetch` until its response headers: the route reads the course before it answers, and the runner writes
 * its first line before its first await.
 */
export const RESPONSE_CAP_MS = 5_000;
/**
 * The `started` line: below the runner's start bound (`CHECK_START_BOUND_MS`), so a start that hangs fails here and
 * not at that bound.
 */
export const STARTED_CAP_MS = 20_000;
/** `graderSeen`: half of the 10 s that the `slow` check's timeout and the `pair` check's sleep give a grader. */
export const GRADER_SEEN_CAP_MS = 5_000;
/**
 * The end line or end log line after what ends the run. `#finish` writes the end at once when the runner is told of
 * it or its own timer fires; after the grader's own end, the runner decides within `CHECK_DECIDE_CAP_MS`.
 */
export const END_CAP_MS = 10_000;
/**
 * The cleanup log line, which comes after the cleanup and, after its exit 0, the observer. 35 s: the cleanup's own cap
 * plus 5 s for its exec create and start covers a cleanup that runs into its cap (no observer runs then) and every path
 * on which the cleanup and the observer together end within 30 s, the quiet path (about 0.6 s: per exec a create, a
 * start and its first inspect `CLEANUP_POLL_MS` after the start) and a surviving process (about 4 s) included. A path
 * on which the two together take more than about 30 s misses it: a slow daemon, or an observer whose windows a busy CPU
 * slows until its own 30 s wait ends; the test then fails with no cleanup line instead of a late one.
 */
export const CLEANUP_LINE_CAP_MS = CHECK_CLEANUP_TIMEOUT_MS + 5_000;
/**
 * `busySlots` `[]` after the cleanup line: `#run`'s `finally` releases the slot in the continuation that follows
 * the terminate.
 */
export const SLOT_FREE_CAP_MS = 1_000;
/**
 * The oracle: the cleanup's own cap (`CHECK_CLEANUP_TIMEOUT_MS`). After a shutdown, whose cleanups are not awaited,
 * the oracle is the only wait for the grader's end.
 */
export const ORACLE_CAP_MS = CHECK_CLEANUP_TIMEOUT_MS;
/** The read gate's `entered` signal and the server socket's `close`: local events. */
export const GATE_CAP_MS = 5_000;
/** A line in the spawned service's stdout: pino writes asynchronously. */
export const STDOUT_LINE_CAP_MS = 10_000;
/** The child's `close` after its `exit`: the stdio pipes drain once the process is gone. */
export const CLOSE_CAP_MS = 2_000;
/**
 * Covers the stack build, `listen`, a free port, and the harness's own `docker` CLI calls, which take no cap.
 */
export const MARGIN_MS = 10_000;

const LESSON_YAML = `id: with-workspace
title: A lesson with a workspace
type: artifact
outcomes:
  - Edits the starter files.
estimatedMinutes: 10
status: draft
workspace:
  image: academy-workspace:dev
  starter: starter
checks:
  - { id: pass, title: Pass, kind: command, run: 'echo route-ok', timeoutSec: 30 }
  - { id: fail, title: Fail, kind: command, run: 'echo three; exit 3', timeoutSec: 30 }
  - { id: slow, title: Slow, kind: command, run: 'sleep 4271', timeoutSec: 10 }
  - { id: long, title: Long, kind: command, run: 'sleep 4272', timeoutSec: 600 }
  - { id: pair, title: Pair, kind: command, run: 'sleep 10; echo pair-ok', timeoutSec: 30 }
`;

/** The caller removes it. */
export async function checksCourseRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "wks-checks-route-"));
  await cp(FIXTURE_COURSE_ROOT, root, { recursive: true });
  await writeFile(join(root, FIXTURE_LESSON_DIR, "lesson.yaml"), LESSON_YAML);
  return root;
}

const streamLineSchema = z.looseObject({ t: z.string() });

export type StreamLine = z.infer<typeof streamLineSchema>;

export type Capped<T> = { ok: true; value: T } | { ok: false; error: unknown } | "timed-out";

function capTimer(capMs: number): { expired: Promise<"timed-out">; cancel: () => void } {
  let handle: NodeJS.Timeout | undefined;
  const expired = new Promise<"timed-out">((resolve) => {
    handle = setTimeout(() => resolve("timed-out"), capMs);
  });
  return { expired, cancel: () => clearTimeout(handle) };
}

/** It handles `promise`'s rejection from the call on and never rejects. */
export async function withCap<T>(promise: Promise<T>, capMs: number): Promise<Capped<T>> {
  const settled = promise.then(
    (value): Capped<T> => ({ ok: true, value }),
    (error: unknown): Capped<T> => ({ ok: false, error }),
  );
  const cap = capTimer(capMs);
  try {
    return await Promise.race([settled, cap.expired]);
  } finally {
    cap.cancel();
  }
}

export function valueOrFail<T>(capped: Capped<T>, step: string): T {
  if (capped !== "timed-out" && capped.ok) return capped.value;
  const why = capped === "timed-out" ? "timed out" : `rejected: ${String(capped.error)}`;
  return expect.unreachable(`${step} ${why}`);
}

export interface CheckStream {
  until(predicate: (line: StreamLine) => boolean, capMs: number): Promise<boolean>;
  lines(): StreamLine[];
  hasEnded(): boolean;
}

/**
 * `until` resolves `true` on the first line that matches, `false` on the stream's end, a read error or the cap; it
 * never rejects.
 */
export function readCheckStream(response: Response): CheckStream {
  const lines: StreamLine[] = [];
  let isDone = false;
  let wake = (): void => undefined;
  let changed = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const notify = (): void => {
    const woken = wake;
    changed = new Promise<void>((resolve) => {
      wake = resolve;
    });
    woken();
  };
  const pump = async (): Promise<void> => {
    if (response.body === null) return;
    const decoder = new TextDecoder();
    let buffered = "";
    for await (const chunk of response.body) {
      buffered += decoder.decode(chunk, { stream: true });
      let newline = buffered.indexOf("\n");
      while (newline >= 0) {
        const text = buffered.slice(0, newline);
        buffered = buffered.slice(newline + 1);
        if (text.trim() !== "") lines.push(streamLineSchema.parse(JSON.parse(text)));
        newline = buffered.indexOf("\n");
      }
      notify();
    }
  };
  const finish = (): void => {
    isDone = true;
    notify();
  };
  void pump().then(finish, finish);
  return {
    lines: () => [...lines],
    hasEnded: () => isDone,
    until: async (predicate, capMs) => {
      const deadline = Date.now() + capMs;
      for (;;) {
        if (lines.some(predicate)) return true;
        const left = deadline - Date.now();
        if (isDone || left <= 0) return false;
        const cap = capTimer(left);
        try {
          await Promise.race([changed, cap.expired]);
        } finally {
          cap.cancel();
        }
      }
    },
  };
}

export async function pollUntil<T>(
  read: () => Promise<T> | T,
  accept: (value: T) => boolean,
  periodMs: number,
  capMs: number,
): Promise<T> {
  const deadline = Date.now() + capMs;
  for (;;) {
    const value = await read();
    if (accept(value) || Date.now() >= deadline) return value;
    await sleep(periodMs);
  }
}

/** The positive control an oracle needs: an oracle that never saw its grader proves nothing. */
export async function graderSeen(
  containerId: string,
  uid: number,
  needle: string,
): Promise<boolean> {
  const listing = await pollUntil(
    () => uidProcesses(containerId, uid),
    (entries) => entries.some((entry) => entry.args.includes(needle)),
    CLEANUP_POLL_MS,
    GRADER_SEEN_CAP_MS,
  );
  return listing.some((entry) => entry.args.includes(needle));
}

/** Meaningful only after `graderSeen` saw the grader under the same uid. */
export function graderLeft(containerId: string, uid: number): Promise<UidProcess[]> {
  return pollUntil(
    () => uidProcesses(containerId, uid),
    (entries) => entries.length === 0,
    CLEANUP_POLL_MS,
    ORACLE_CAP_MS,
  );
}

const SLOTS: readonly CheckSlot[] = [0, 1, 2, 3];

export function slotOf(endLogMessage: string): CheckSlot | null {
  const match = / slot=(\d) /.exec(endLogMessage);
  return SLOTS.find((slot) => String(slot) === match?.[1]) ?? null;
}
