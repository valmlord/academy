import type { Check } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finishCheckRun } from "@/lib/check-run/finish";
import { checkRunLockKey } from "@/lib/check-run/lock";
import { type CheckRunEvent, CheckRunRegistry } from "@/lib/check-run/registry";
import { type CheckEnd, commitCheckResult, type ResultOutcome } from "@/lib/check-run/result";
import { type CheckRun, type StartCheckRunDeps, startCheckRun } from "@/lib/check-run/start";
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
  terminateBlockedBy,
  waitUntilBlockedBy,
  withInjectedTrigger,
} from "./check-run-helpers";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, finishAttempt, type SeededLesson, seedUser } from "./progress-seed";

// I-fin: finishCheckRun against a migrated database, one fresh database per test, each on a run
// started by startCheckRun whose results commitCheckResult committed. Each test first asserts that
// every such setup commit committed, so a test never checks another situation than the one it names.
// Every test ends with the log absence check over the lines its writers logged.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "e5d1b9a3-7c2f-4a6e-b8d0-3f1c5e7a9b24";
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: lessonWith([]).id };
const LOCK_HASH = String(checkRunLockKey(KEY)[1]);

// finish's guarded UPDATE waits on it.
const LOCK_ATTEMPT_ROW = "SELECT 1 FROM attempts FOR UPDATE";

const PASSED: CheckEnd = { end: "exit", exitCode: 0, stdout: STDOUT_MARKER };
const FAILED: CheckEnd = { end: "exit", exitCode: 1, stdout: STDOUT_MARKER };

interface StartedRun {
  run: CheckRun;
  deps: StartCheckRunDeps;
  registry: CheckRunRegistry;
  collected: CollectingLog;
  events: CheckRunEvent[];
  /** Commits one result as setup. */
  commit(checkId: string, end: CheckEnd): Promise<ResultOutcome>;
}

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

/** A started run whose checks have all started, with the collector subscribed before the first one. */
async function startedRun(db: TestDatabase, checks: Check[]): Promise<StartedRun> {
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
  for (const check of run.includedChecks) {
    registry.checkStarted(run.attemptId, check.checkId, new Date());
  }
  const commit = (checkId: string, end: CheckEnd): Promise<ResultOutcome> =>
    commitCheckResult(db.db, run, checkId, end, deps);
  return { run, deps, registry, collected, events, commit };
}

function secretsOf(run: CheckRun): string[] {
  return [STDOUT_MARKER, USER_ID, run.attemptId, LOCK_HASH];
}

function eventTypes(events: readonly CheckRunEvent[]): string[] {
  return events.map((event) => event.type);
}

describe("finishCheckRun", () => {
  it("I-fin-1 sets the aggregate of every row and releases the end after its commit", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events, commit } = await startedRun(db, [
      commandCheck("a"),
      commandCheck("b"),
    ]);
    expect((await commit("a", PASSED)).kind).toBe("committed");
    expect((await commit("b", FAILED)).kind).toBe("committed");

    const outcome = await finishCheckRun(db.db, run, deps);

    expect(outcome).toEqual({
      kind: "finished",
      end: { status: "failed", finishedAt: expect.any(Date) },
    });
    expect(
      await db.rows("SELECT status, finished_at IS NOT NULL AS has_end FROM attempts"),
    ).toEqual([{ status: "failed", has_end: true }]);
    expect(events.at(-1)).toEqual({
      type: "end",
      attemptId: run.attemptId,
      end: { status: "failed", finishedAt: expect.any(Date) },
    });
    expect(registry.startedChecks(run.attemptId)).toBeNull();
    expect(registry.subscribe(run.attemptId, () => undefined)).toBeNull();
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("I-fin-2 leaves a run with a rowless included check alone", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events, commit } = await startedRun(db, [
      commandCheck("a"),
      commandCheck("b"),
    ]);
    expect((await commit("a", PASSED)).kind).toBe("committed");

    const outcome = await finishCheckRun(db.db, run, deps);

    expect(outcome).toEqual({ kind: "rows-missing", missingCheckIds: ["b"] });
    expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "running" }]);
    expect(eventTypes(events)).not.toContain("end");
    expect(registry.startedChecks(run.attemptId)?.has("b")).toBe(true);
    // Compares no id field, so an id-shaped secret in one is left to the absence check.
    expect(collected.records).toEqual([
      expect.objectContaining({ event: "finish-rows-missing", missingCount: 1 }),
    ]);
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("I-fin-3 keeps the end of an attempt another writer finished", async () => {
    const db = await fresh();
    // Its only check gets a row, so the rows guard passes and the guarded UPDATE is reached.
    const { run, deps, registry, collected, events, commit } = await startedRun(db, [
      commandCheck("a"),
    ]);
    expect((await commit("a", PASSED)).kind).toBe("committed");
    await finishAttempt(db.db, run.attemptId, "error");

    const outcome = await finishCheckRun(db.db, run, deps);

    expect(outcome).toEqual({
      kind: "already-finished",
      end: { status: "error", finishedAt: expect.any(Date) },
    });
    expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "error" }]);
    expect(events.at(-1)).toEqual({
      type: "end",
      attemptId: run.attemptId,
      end: { status: "error", finishedAt: expect.any(Date) },
    });
    expect(registry.startedChecks(run.attemptId)).toBeNull();
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("I-fin-4 ends a run whose every check could not start as error and counts nothing", async () => {
    const db = await fresh();
    const checks = [commandCheck("a", { limit: 1 }), commandCheck("b", { limit: 1 })];
    const { run, deps, registry, collected, commit } = await startedRun(db, checks);
    expect((await commit("a", { end: "not-started", stage: "exec-create" })).kind).toBe(
      "committed",
    );
    expect((await commit("b", { end: "not-started", stage: "container-not-running" })).kind).toBe(
      "committed",
    );

    const outcome = await finishCheckRun(db.db, run, deps);

    expect(outcome).toEqual({
      kind: "finished",
      end: { status: "error", finishedAt: expect.any(Date) },
    });
    expect(
      await db.rows(
        "SELECT check_id, status, raw_error, message FROM check_results ORDER BY check_id",
      ),
    ).toEqual([
      { check_id: "a", status: "error", raw_error: "pre-start: exec-create", message: null },
      {
        check_id: "b",
        status: "error",
        raw_error: "pre-start: container-not-running",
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
      { checkId: "a", failedCount: 0, isClosed: false },
      { checkId: "b", failedCount: 0, isClosed: false },
    ]);
    expect(await db.rows("SELECT check_id FROM check_closures")).toEqual([]);
    expect(view.outcome).toBe("in-progress");
    expect(view.latestFinishedAttempt?.errorCheckCount).toBe(2);
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("I-fin-5 sends no end for a finish whose commit fails", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events, commit } = await startedRun(db, [
      commandCheck("a"),
    ]);
    expect((await commit("a", PASSED)).kind).toBe("committed");

    await withInjectedTrigger(db, "finish-commit-fails", async () => {
      const outcome = await finishCheckRun(db.db, run, deps);

      expect(eventTypes(events)).not.toContain("end");
      expect(outcome).toEqual({ kind: "finish-failed" });
      expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "running" }]);
      expect(registry.startedChecks(run.attemptId)).not.toBeNull();
      expect(collected.records).toEqual([
        expect.objectContaining({
          event: "finish-failed",
          failure: "raised-by-trigger",
          constraint: "none",
        }),
      ]);
      expectNoSecretInLog(collected.lines, secretsOf(run));
    });
  });

  it("I-fin-6 fails with nothing sent when the guarded update matched no row of a running attempt", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events, commit } = await startedRun(db, [
      commandCheck("a"),
    ]);
    expect((await commit("a", PASSED)).kind).toBe("committed");

    await withInjectedTrigger(db, "finish-update-skipped", async () => {
      const outcome = await finishCheckRun(db.db, run, deps);

      expect(outcome).toEqual({ kind: "finish-failed" });
      expect(await db.rows("SELECT status, finished_at FROM attempts")).toEqual([
        { status: "running", finished_at: null },
      ]);
      expect(eventTypes(events)).not.toContain("end");
      expect(registry.startedChecks(run.attemptId)?.has("a")).toBe(true);
      expect(collected.records).toEqual([
        expect.objectContaining({ event: "finish-failed", failure: "other", constraint: "none" }),
      ]);
      expectNoSecretInLog(collected.lines, secretsOf(run));
    });
  });

  it("I-fin-7 logs finish-failed as connection-failure when the finish loses its connection while it waits", async () => {
    const db = await fresh();
    const { run, deps, collected, commit } = await startedRun(db, [commandCheck("a")]);
    expect((await commit("a", PASSED)).kind).toBe("committed");
    const holder = await holdLock(db, [LOCK_ATTEMPT_ROW]);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let call: ReturnType<typeof finishCheckRun> | undefined;
    try {
      call = finishCheckRun(db.db, run, deps);
      await waitUntilBlockedBy(db, holder.pid);
      expect(await terminateBlockedBy(db, holder.pid)).toBe(1);
      const outcome = await call;

      expect(outcome).toEqual({ kind: "finish-failed" });
      expect(collected.records).toEqual([
        {
          event: "finish-failed",
          courseId: COURSE_ID,
          lessonId: run.lesson.id,
          failure: "connection-failure",
          constraint: "none",
        },
      ]);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError.mock.calls[0]?.[0]).toMatch(
        /^@academy\/db: checked-out pool client error /,
      );
      expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "running" }]);
      expectNoSecretInLog(collected.lines, secretsOf(run));
    } finally {
      await holder.release();
      await call?.catch(() => undefined);
      consoleError.mockRestore();
    }
  });
});
