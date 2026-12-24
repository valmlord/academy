import { createDb } from "@academy/db";
import type { Check } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it } from "vitest";
import { checkRunLockKey, lockCheckRunLesson, START_LOCK_TIMEOUT_MS } from "@/lib/check-run/lock";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import { type StartCheckRunDeps, type StartOutcome, startCheckRun } from "@/lib/check-run/start";
import type { OutcomeTarget } from "@/lib/progress/outcome-writer";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import { type CollectingLog, collectingLog, expectNoSecretInLog } from "@/test/log-absence";
import { commandCheck, lessonWith, quizCheck } from "@/test/progress-facts";
import { backendPid, LOWER_BOUND_MARGIN_MS, waitUntilBlockedBy } from "./check-run-helpers";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  insertAttempt,
  insertResult,
  type SeededLesson,
  seedProgress,
  seedUser,
} from "./progress-seed";

// I-start: startCheckRun against a migrated database, one fresh database per test. Every test ends
// with the log absence check over the lines its starts logged.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "c7e3a9f1-5b2d-4e8a-9f06-d4b1e2a7c3f5";
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: lessonWith([]).id };
const LOCK_HASH = String(checkRunLockKey(KEY)[1]);
// The start must settle within this after its call: the lock_timeout bounds its wait.
const START_SETTLE_LIMIT_MS = 5_000;

const ATTEMPTS = `SELECT id, status, included_check_ids, included_check_kinds FROM attempts`;

function target(checks: Check[]): OutcomeTarget {
  return { userId: USER_ID, courseId: COURSE_ID, lesson: lessonWith(checks) };
}

function startDeps(): {
  deps: StartCheckRunDeps;
  registry: CheckRunRegistry;
  collected: CollectingLog;
} {
  const collected = collectingLog();
  const registry = new CheckRunRegistry(collected.log);
  return {
    deps: { registry, log: collected.log, maintenance: new MaintenanceMarkers() },
    registry,
    collected,
  };
}

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

/** A gate the test opens once: `opened` resolves when `open` is called. */
function gate<T = void>(): { opened: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => undefined;
  const opened = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe("startCheckRun", () => {
  it("I-start-1 gives one run and one conflict for two concurrent starts of one lesson", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const { deps, registry, collected } = startDeps();
    const lesson = target([commandCheck("b"), commandCheck("a")]);

    const outcomes = await Promise.all([
      startCheckRun(db.db, lesson, deps),
      startCheckRun(db.db, lesson, deps),
    ]);

    const runs = outcomes.flatMap((outcome) => (outcome.kind === "started" ? [outcome.run] : []));
    const attemptId = runs[0]?.attemptId ?? "";
    expect(runs).toHaveLength(1);
    expect(outcomes).toContainEqual({ kind: "check-running", runningAttemptId: attemptId });
    const rows = await db.rows(ATTEMPTS);
    expect(rows).toHaveLength(1);
    expect(await db.rows("SELECT status FROM lesson_progress")).toEqual([
      { status: "in-progress" },
    ]);
    expect(await db.rows("SELECT course_id FROM enrollments")).toEqual([{ course_id: COURSE_ID }]);
    expect(rows[0]).toMatchObject({
      id: attemptId,
      included_check_ids: ["b", "a"],
      included_check_kinds: ["command", "command"],
    });
    expect(registry.startedChecks(attemptId)).toEqual(new Set());
    expectNoSecretInLog(collected.lines, [USER_ID, attemptId, LOCK_HASH]);
  });

  it("I-start-3 waits for a held lesson lock, then fails with nothing written", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const { deps, collected } = startDeps();
    const holder = createDb(db.url);
    const locked = gate();
    const released = gate();
    const holding = holder.db.transaction(async (tx) => {
      await lockCheckRunLesson(tx, KEY);
      locked.open();
      await released.opened;
    });
    let start: Promise<StartOutcome> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await locked.opened;
      const timedOut = new Promise<"timed-out">((resolve) => {
        timer = setTimeout(() => resolve("timed-out"), START_SETTLE_LIMIT_MS);
      });

      const calledAt = performance.now();
      start = startCheckRun(db.db, target([commandCheck("a")]), deps);
      const settled = await Promise.race([start, timedOut]);
      const elapsedMs = performance.now() - calledAt;

      expect(settled).toEqual({ kind: "start-failed" });
      expect(elapsedMs).toBeGreaterThanOrEqual(START_LOCK_TIMEOUT_MS - LOWER_BOUND_MARGIN_MS);
      expect(await db.rows("SELECT id FROM attempts")).toEqual([]);
      expect(await db.rows("SELECT user_id FROM lesson_progress")).toEqual([]);
      // Compares no id field, so an id-shaped secret in one is left to the absence check.
      expect(collected.records).toEqual([
        expect.objectContaining({
          event: "start-failed",
          failure: "lock-timeout",
          constraint: "none",
        }),
      ]);
      expectNoSecretInLog(collected.lines, [USER_ID, LOCK_HASH]);
    } finally {
      clearTimeout(timer);
      // Released before the start is awaited, so a start that never gave up settles now.
      released.open();
      await holding.catch(() => undefined);
      await start?.catch(() => undefined);
      await holder.close();
    }
  });

  it("I-start-4 answers a running attempt that a writer without the lock inserted with its id", async () => {
    const db = await fresh();
    await seedProgress(db.db, KEY);
    const { deps, collected } = startDeps();
    const holder = createDb(db.url);
    const inserted = gate<{ pid: number; attemptId: string }>();
    const released = gate();
    const holding = holder.db.transaction(async (tx) => {
      const pid = await backendPid(tx);
      const attemptId = await insertAttempt(tx, KEY, {
        status: "running",
        included: [{ checkId: "a", checkKind: "command" }],
      });
      inserted.open({ pid, attemptId });
      await released.opened;
    });
    let start: Promise<StartOutcome> | undefined;
    try {
      const { pid, attemptId } = await inserted.opened;

      start = startCheckRun(db.db, target([commandCheck("a")]), deps);
      await waitUntilBlockedBy(db, pid);
      released.open();
      await holding;
      const outcome = await start;

      expect(outcome).toEqual({ kind: "check-running", runningAttemptId: attemptId });
      expect(await db.rows("SELECT id FROM attempts")).toEqual([{ id: attemptId }]);
      expectNoSecretInLog(collected.lines, [USER_ID, attemptId, LOCK_HASH]);
    } finally {
      released.open();
      await holding.catch(() => undefined);
      await start?.catch(() => undefined);
      await holder.close();
    }
  });

  it("I-start-5 refuses an empty run and writes no row", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const { deps, collected } = startDeps();

    // A quiz is counted but never in a run (#36), so its lesson has nothing to run.
    const outcome = await startCheckRun(db.db, target([quizCheck("q")]), deps);

    expect(outcome).toEqual({ kind: "refused", reason: "no-check-in-next-run" });
    expect(await db.rows("SELECT id FROM attempts")).toEqual([]);
    expect(await db.rows("SELECT user_id FROM enrollments")).toEqual([]);
    expect(await db.rows("SELECT user_id FROM lesson_progress")).toEqual([]);
    expectNoSecretInLog(collected.lines, [USER_ID, LOCK_HASH]);
  });

  it("I-start-Q starts a run with the command check while the lesson's quiz is untouched", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const { deps, collected } = startDeps();

    const outcome = await startCheckRun(
      db.db,
      target([commandCheck("a"), quizCheck("q", { limit: 3 })]),
      deps,
    );

    expect(outcome.kind).toBe("started");
    expect(await db.rows("SELECT status, included_check_ids FROM attempts")).toEqual([
      { status: "running", included_check_ids: ["a"] },
    ]);
    expectNoSecretInLog(collected.lines, [USER_ID, LOCK_HASH]);
  });

  it("I-start-6 answers a running attempt whose results closed every included check", async () => {
    const db = await fresh();
    await seedProgress(db.db, KEY);
    const running = await insertAttempt(db.db, KEY, {
      status: "running",
      included: [{ checkId: "a", checkKind: "command" }],
    });
    await insertResult(db.db, running, { checkId: "a", status: "failed" });
    const { deps, collected } = startDeps();

    const outcome = await startCheckRun(db.db, target([commandCheck("a", { limit: 1 })]), deps);

    expect(outcome).toEqual({ kind: "check-running", runningAttemptId: running });
    expect(await db.rows("SELECT id, status FROM attempts")).toEqual([
      { id: running, status: "running" },
    ]);
    expectNoSecretInLog(collected.lines, [USER_ID, running, LOCK_HASH]);
  });

  it("I-start-M refuses a start while the lesson is under restart or reset and starts once it was released", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const markers = new MaintenanceMarkers();
    const { deps, collected } = startDeps();
    const lesson = target([commandCheck("a")]);
    const release = markers.begin(KEY);

    const refused = await startCheckRun(db.db, lesson, { ...deps, maintenance: markers });
    const rowsWhileMarked = await db.rows("SELECT id FROM attempts");
    release();
    const started = await startCheckRun(db.db, lesson, { ...deps, maintenance: markers });

    expect(refused).toEqual({ kind: "start-failed", reason: "environment-maintenance" });
    expect(rowsWhileMarked).toEqual([]);
    expect(collected.records).toEqual([]);
    expect(started.kind).toBe("started");
  });
});
