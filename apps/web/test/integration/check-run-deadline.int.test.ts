import { attempts } from "@academy/db";
import type { Check } from "@academy/lesson-schema/schema";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { type DeadlineOutcome, finishRunAtDeadline } from "@/lib/check-run/deadline";
import { checkRunLockKey } from "@/lib/check-run/lock";
import { type CheckRunEvent, CheckRunRegistry } from "@/lib/check-run/registry";
import { type CheckEnd, commitCheckResult } from "@/lib/check-run/result";
import { STALE_FINISH_LOCK_TIMEOUT_MS } from "@/lib/check-run/stale-finish";
import {
  type CheckRun,
  type StartCheckRunDeps,
  type StartDeps,
  startCheckRun,
} from "@/lib/check-run/start";
import { readCheckState } from "@/lib/progress/check-state";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import {
  type CollectingLog,
  collectingLog,
  expectNoSecretInLog,
  STDOUT_MARKER,
} from "@/test/log-absence";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import {
  collectEvents,
  holdLock,
  LOCK_BOUND_UPPER_MS,
  LOWER_BOUND_MARGIN_MS,
  withInjectedTrigger,
} from "./check-run-helpers";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  insertAttempt,
  type SeededLesson,
  seedProgress,
  seedUser,
} from "./progress-seed";

// I-dl: finishRunAtDeadline against a migrated database, one fresh database per test, on a run
// started by startCheckRun with only the checks a test names entered as started. Every test
// compares the whole records its writers logged and ends with the log absence check over their
// lines.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "9b2e4c7a-1d3f-4a85-b6e0-7c2d9f1a3e58";
const LESSON_ID = lessonWith([]).id;
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: LESSON_ID };
const LOCK_HASH = String(checkRunLockKey(KEY)[1]);

const PASSED: CheckEnd = { end: "exit", exitCode: 0, stdout: STDOUT_MARKER };

const RESULTS = `SELECT check_id, status, is_format_error, raw_error, message FROM check_results
  ORDER BY check_id`;
const ATTEMPT = "SELECT status, finished_at FROM attempts";
// Every progress row of the test's database, which holds the one of its run.
const LOCK_PROGRESS_ROWS = "SELECT 1 FROM lesson_progress FOR NO KEY UPDATE";

interface StartedRun {
  run: CheckRun;
  deps: StartCheckRunDeps;
  registry: CheckRunRegistry;
  collected: CollectingLog;
  events: CheckRunEvent[];
}

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

/** A started run with the collector subscribed and only `started` entered as started. */
async function startedRun(
  db: TestDatabase,
  checks: Check[],
  started: readonly string[],
): Promise<StartedRun> {
  await seedUser(db.db, USER_ID);
  const collected = collectingLog();
  const registry = new CheckRunRegistry(collected.log);
  const deps: StartCheckRunDeps = {
    registry,
    log: collected.log,
    maintenance: new MaintenanceMarkers(),
  };
  const outcome = await startCheckRun(
    db.db,
    { userId: USER_ID, courseId: COURSE_ID, lesson: lessonWith(checks) },
    deps,
  );
  if (outcome.kind !== "started") throw new Error(`the run did not start: ${outcome.kind}`);
  const { run } = outcome;
  const events = collectEvents(registry, run.attemptId);
  for (const checkId of started) registry.checkStarted(run.attemptId, checkId, new Date());
  return { run, deps, registry, collected, events };
}

function secretsOf(attemptId: string): string[] {
  return [STDOUT_MARKER, USER_ID, attemptId, LOCK_HASH];
}

function eventTypes(events: readonly CheckRunEvent[]): string[] {
  return events.map((event) =>
    event.type === "result" ? `result ${event.result.checkId}` : event.type,
  );
}

describe("finishRunAtDeadline", () => {
  it("I-dl-1 counts a started check whose result was lost, not a never-started one", async () => {
    const db = await fresh();
    const checks = [commandCheck("a", { limit: 1 }), commandCheck("b")];
    const { run, deps, registry, collected, events } = await startedRun(db, checks, ["a"]);
    await withInjectedTrigger(db, "result-commit-fails", async () => {
      expect((await commitCheckResult(db.db, run, "a", PASSED, deps)).kind).toBe("lost");
    });
    const before = events.length;

    const outcome = await finishRunAtDeadline(db.db, run, deps);

    expect(outcome).toEqual({
      kind: "finished",
      end: { status: "error", finishedAt: expect.any(Date) },
    });
    expect(await db.rows(RESULTS)).toEqual([
      { check_id: "a", status: "failed", is_format_error: false, raw_error: null, message: null },
      {
        check_id: "b",
        status: "error",
        is_format_error: false,
        raw_error: "platform-stop: run-deadline",
        message: null,
      },
    ]);
    const view = await readCheckState(
      db.db,
      { userId: USER_ID, courseId: COURSE_ID, lesson: lessonWith(checks) },
      { live: registry },
    );
    expect(
      view.checks.map(({ checkId, failedCount, isClosed }) => ({ checkId, failedCount, isClosed })),
    ).toEqual([
      { checkId: "a", failedCount: 1, isClosed: true },
      { checkId: "b", failedCount: 0, isClosed: false },
    ]);
    // Only applyLessonOutcome writes a closure row.
    expect(await db.rows("SELECT check_id FROM check_closures")).toEqual([{ check_id: "a" }]);
    expect(eventTypes(events.slice(before))).toEqual(["result a", "result b", "end"]);
    expect(collected.records).toEqual([
      {
        event: "result-retry",
        courseId: COURSE_ID,
        lessonId: LESSON_ID,
        checkId: "a",
        failure: "raised-by-trigger",
        constraint: "none",
      },
      {
        event: "result-lost",
        courseId: COURSE_ID,
        lessonId: LESSON_ID,
        checkId: "a",
        failure: "raised-by-trigger",
        constraint: "none",
      },
    ]);
    expectNoSecretInLog(collected.lines, secretsOf(run.attemptId));
  });

  it("I-dl-2 counts every rowless check of an attempt with no record here", async () => {
    const db = await fresh();
    const { run, collected, events } = await startedRun(
      db,
      [commandCheck("a"), commandCheck("b")],
      [],
    );
    const elsewhere: StartDeps = {
      registry: new CheckRunRegistry(collected.log),
      log: collected.log,
    };

    const outcome = await finishRunAtDeadline(db.db, run, elsewhere);

    expect(outcome).toEqual({
      kind: "finished",
      end: { status: "failed", finishedAt: expect.any(Date) },
    });
    expect(
      await db.rows("SELECT check_id, status, raw_error FROM check_results ORDER BY check_id"),
    ).toEqual([
      { check_id: "a", status: "failed", raw_error: null },
      { check_id: "b", status: "failed", raw_error: null },
    ]);
    expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "failed" }]);
    expect(events).toEqual([]);
    expect(collected.records).toEqual([]);
    expectNoSecretInLog(collected.lines, secretsOf(run.attemptId));
  });

  it("I-dl-3 answers a second call with the stored end and sends only the end", async () => {
    const db = await fresh();
    const { run, deps, collected } = await startedRun(db, [commandCheck("a")], ["a"]);
    const first = await finishRunAtDeadline(db.db, run, deps);
    if (first.kind !== "finished") throw new Error(`the first call did not finish: ${first.kind}`);
    const rowsBefore = await db.rows(RESULTS);
    const retry = new CheckRunRegistry(collected.log);
    retry.openAttempt(run.attemptId);
    const retryEvents = collectEvents(retry, run.attemptId);

    const outcome = await finishRunAtDeadline(db.db, run, { registry: retry, log: collected.log });

    expect(outcome).toEqual({ kind: "already-finished", end: first.end });
    expect(await db.rows(RESULTS)).toEqual(rowsBefore);
    expect(retryEvents).toEqual([{ type: "end", attemptId: run.attemptId, end: first.end }]);
    expect(collected.records).toEqual([]);
    expectNoSecretInLog(collected.lines, secretsOf(run.attemptId));
  });

  it("I-dl-4 answers attempt-gone for a deleted attempt and keeps the entry", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events } = await startedRun(
      db,
      [commandCheck("a")],
      ["a"],
    );
    const deleted = await db.db
      .delete(attempts)
      .where(eq(attempts.id, run.attemptId))
      .returning({ id: attempts.id });
    expect(deleted).toHaveLength(1);
    const before = events.length;

    const outcome = await finishRunAtDeadline(db.db, run, deps);

    expect(outcome).toEqual({ kind: "attempt-gone" });
    expect(collected.records).toEqual([
      { event: "deadline-attempt-gone", courseId: COURSE_ID, lessonId: LESSON_ID },
    ]);
    expect(events.slice(before)).toEqual([]);
    expect(registry.startedChecks(run.attemptId)).not.toBeNull();
    expect(await db.rows("SELECT check_id FROM check_results")).toEqual([]);
    expectNoSecretInLog(collected.lines, secretsOf(run.attemptId));
  });

  it("I-dl-5 fails with nothing written or sent when its commit fails", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events } = await startedRun(
      db,
      [commandCheck("a")],
      ["a"],
    );
    const before = events.length;

    await withInjectedTrigger(db, "finish-commit-fails", async () => {
      const outcome = await finishRunAtDeadline(db.db, run, deps);

      expect(outcome).toEqual({
        kind: "deadline-failed",
        failure: "raised-by-trigger",
        constraint: "none",
      });
      expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "running" }]);
      expect(await db.rows("SELECT check_id FROM check_results")).toEqual([]);
      expect(events.slice(before)).toEqual([]);
      expect(registry.startedChecks(run.attemptId)).not.toBeNull();
      expect(collected.records).toEqual([
        {
          event: "deadline-failed",
          courseId: COURSE_ID,
          lessonId: LESSON_ID,
          failure: "raised-by-trigger",
          constraint: "none",
        },
      ]);
      // The trigger's detail holds the row with the attempt and user ids.
      expectNoSecretInLog(collected.lines, secretsOf(run.attemptId));
    });
  });

  it("I-dl-6 gives up on a held progress row within the bound, then finishes", async () => {
    const db = await fresh();
    const { run, deps, collected, events } = await startedRun(db, [commandCheck("a")], ["a"]);
    const before = events.length;
    const holder = await holdLock(db, [LOCK_PROGRESS_ROWS]);
    let call: Promise<DeadlineOutcome> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timedOut = new Promise<"timed-out">((resolve) => {
        timer = setTimeout(() => resolve("timed-out"), LOCK_BOUND_UPPER_MS);
      });

      const calledAt = performance.now();
      call = finishRunAtDeadline(db.db, run, deps);
      const settled = await Promise.race([call, timedOut]);
      const elapsedMs = performance.now() - calledAt;

      expect(settled).toEqual({
        kind: "deadline-failed",
        failure: "lock-timeout",
        constraint: "none",
      });
      expect(elapsedMs).toBeGreaterThanOrEqual(
        STALE_FINISH_LOCK_TIMEOUT_MS - LOWER_BOUND_MARGIN_MS,
      );
      expect(collected.records).toEqual([
        {
          event: "deadline-failed",
          courseId: COURSE_ID,
          lessonId: LESSON_ID,
          failure: "lock-timeout",
          constraint: "none",
        },
      ]);
      expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "running" }]);
      expect(await db.rows("SELECT check_id FROM check_results")).toEqual([]);
      expect(events.slice(before)).toEqual([]);
      await holder.release();
      expect((await finishRunAtDeadline(db.db, run, deps)).kind).toBe("finished");
      expectNoSecretInLog(collected.lines, secretsOf(run.attemptId));
    } finally {
      clearTimeout(timer);
      // Released before the call is awaited, so a call that never gave up settles now.
      await holder.release();
      await call?.catch(() => undefined);
    }
  });

  it("I-dl-7 leaves an attempt with no included check running and says so", async () => {
    const db = await fresh();
    await seedProgress(db.db, KEY);
    const attemptId = await insertAttempt(db.db, KEY, { status: "running", included: [] });
    const collected = collectingLog();
    const target = {
      attemptId,
      userId: USER_ID,
      courseId: COURSE_ID,
      lesson: lessonWith([commandCheck("a")]),
    };

    const outcome = await finishRunAtDeadline(db.db, target, {
      registry: new CheckRunRegistry(collected.log),
      log: collected.log,
    });

    expect(outcome).toEqual({ kind: "attempt-unfinishable", reason: "no-included-checks" });
    expect(collected.records).toEqual([
      {
        event: "deadline-attempt-unfinishable",
        courseId: COURSE_ID,
        lessonId: LESSON_ID,
        reason: "no-included-checks",
      },
    ]);
    expect(await db.rows(ATTEMPT)).toEqual([{ status: "running", finished_at: null }]);
    expect(await db.rows("SELECT check_id FROM check_results")).toEqual([]);
    expectNoSecretInLog(collected.lines, secretsOf(attemptId));
  });
});
