import { checkResults } from "@academy/db";
import type { Check } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it } from "vitest";
import { hiddenTaskEnd } from "@/lib/check-run/hidden-task-end";
import { checkRunLockKey } from "@/lib/check-run/lock";
import { type CheckRunEvent, CheckRunRegistry } from "@/lib/check-run/registry";
import { commitCheckResult } from "@/lib/check-run/result";
import { type CheckRun, type StartCheckRunDeps, startCheckRun } from "@/lib/check-run/start";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import {
  type CollectingLog,
  collectingLog,
  expectNoSecretInLog,
  STDOUT_MARKER,
} from "@/test/log-absence";
import { commandCheck, hiddenTaskCheck, lessonWith } from "@/test/progress-facts";
import { collectEvents, withInjectedTrigger } from "./check-run-helpers";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, insertResult, type SeededLesson, seedUser } from "./progress-seed";

// I-res: commitCheckResult against a migrated database, one fresh database per test, each on a run
// started by startCheckRun. Every test ends with the log absence check over the lines its writers
// logged.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "a2f4c6e8-1b3d-4f5a-8c7e-9d0b2a4c6e81";
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: lessonWith([]).id };
const LOCK_HASH = String(checkRunLockKey(KEY)[1]);

const RESULT_ROWS = `SELECT check_id, check_kind, status, is_format_error, message, raw_error, details
  FROM check_results`;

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
  return { run, deps, registry, collected, events };
}

function secretsOf(run: CheckRun): string[] {
  return [STDOUT_MARKER, USER_ID, run.attemptId, LOCK_HASH];
}

describe("commitCheckResult", () => {
  it("I-res-1 stores a counted exit normalised, applies it to the lesson and releases it after its commit", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events } = await startedRun(db, [
      commandCheck("a", { limit: 1 }),
    ]);

    const outcome = await commitCheckResult(
      db.db,
      run,
      "a",
      { end: "exit", exitCode: 1, stdout: `${STDOUT_MARKER} a\u0000b \uD800` },
      deps,
    );

    // Written by hand, so the test does not compute its expectation with the normaliser it checks.
    const message = `${STDOUT_MARKER} ab �`;
    expect(outcome).toEqual({
      kind: "committed",
      result: {
        checkId: "a",
        checkKind: "command",
        status: "failed",
        isFormatError: false,
        message,
        rawError: null,
        finishedAt: expect.any(Date),
      },
    });
    // Only narrows the type: the assertion above has already failed for any other kind.
    if (outcome.kind !== "committed") return;
    const rows = await db.rows(RESULT_ROWS);
    expect(rows).toEqual([
      {
        check_id: "a",
        check_kind: "command",
        status: "failed",
        is_format_error: false,
        message,
        raw_error: null,
        details: null,
      },
    ]);
    // Through Drizzle, which parses the timestamp as the insert's RETURNING did; raw rows hold text.
    const stored = await db.db.select({ createdAt: checkResults.createdAt }).from(checkResults);
    expect(stored.map((row) => row.createdAt.getTime())).toEqual([
      outcome.result.finishedAt.getTime(),
    ]);
    expect(await db.rows("SELECT status FROM lesson_progress")).toEqual([{ status: "not-passed" }]);
    expect(await db.rows("SELECT check_id FROM check_closures")).toEqual([{ check_id: "a" }]);
    expect(events).toEqual([
      { type: "running", attemptId: run.attemptId, checkId: "a", startedAt: expect.any(Date) },
      { type: "result", attemptId: run.attemptId, result: outcome.result },
    ]);
    expect(registry.runningChecks(run.attemptId).has("a")).toBe(false);
    expect(registry.startedChecks(run.attemptId)).toEqual(new Set(["a"]));
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("W-res-1 stores a hidden-task budget stop as a counted failure with is_budget_exhausted", async () => {
    const db = await fresh();
    const { run, deps, collected } = await startedRun(db, [
      hiddenTaskCheck("task", 2, { limit: 1 }),
    ]);
    const end = hiddenTaskEnd(JSON.stringify({ agent: "budget-exhausted", verify: null }));

    const outcome = await commitCheckResult(db.db, run, "task", end, deps);

    expect(outcome).toEqual({
      kind: "committed",
      result: {
        checkId: "task",
        checkKind: "hidden-task",
        status: "failed",
        isFormatError: false,
        message: null,
        rawError: null,
        finishedAt: expect.any(Date),
      },
    });
    expect(
      await db.rows(
        "SELECT check_kind, status, is_budget_exhausted, message, score, cost_usd FROM check_results",
      ),
    ).toEqual([
      {
        check_kind: "hidden-task",
        status: "failed",
        is_budget_exhausted: true,
        message: null,
        score: null,
        cost_usd: null,
      },
    ]);
    // Counted: the one failure the limit allows closes the check and fails the lesson.
    expect(await db.rows("SELECT check_id FROM check_closures")).toEqual([{ check_id: "task" }]);
    expect(await db.rows("SELECT status FROM lesson_progress")).toEqual([{ status: "not-passed" }]);
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("I-res-3 discards a result whose row another writer already stored", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events } = await startedRun(db, [commandCheck("a")]);
    await insertResult(db.db, run.attemptId, {
      checkId: "a",
      status: "error",
      rawError: "platform-stop: run-deadline",
    });

    const outcome = await commitCheckResult(
      db.db,
      run,
      "a",
      { end: "exit", exitCode: 0, stdout: STDOUT_MARKER },
      deps,
    );

    expect(outcome).toEqual({ kind: "discarded" });
    expect(events.map((event) => event.type)).toEqual(["running"]);
    expect(registry.runningChecks(run.attemptId).has("a")).toBe(false);
    expect(await db.rows("SELECT status, message, raw_error FROM check_results")).toEqual([
      { status: "error", message: null, raw_error: "platform-stop: run-deadline" },
    ]);
    // Compares no id field, so an id-shaped secret in one is left to the absence check.
    expect(collected.records).toEqual([expect.objectContaining({ event: "result-discarded" })]);
    expectNoSecretInLog(collected.lines, secretsOf(run));
  });

  it("I-res-4 retries an insert refused for its message without the message", async () => {
    const db = await fresh();
    const { run, deps, collected, events } = await startedRun(db, [commandCheck("a")]);

    await withInjectedTrigger(db, "result-message-refused", async () => {
      const outcome = await commitCheckResult(
        db.db,
        run,
        "a",
        { end: "exit", exitCode: 1, stdout: STDOUT_MARKER },
        deps,
      );

      expect(outcome).toEqual({
        kind: "committed",
        result: expect.objectContaining({ message: null, status: "failed" }),
      });
      expect(await db.rows("SELECT message, status FROM check_results")).toEqual([
        { message: null, status: "failed" },
      ]);
      expect(events.filter((event) => event.type === "result")).toEqual([
        expect.objectContaining({ result: expect.objectContaining({ message: null }) }),
      ]);
      expect(collected.records).toEqual([
        expect.objectContaining({
          event: "result-retry",
          failure: "raised-by-trigger",
          constraint: "none",
        }),
      ]);
      expectNoSecretInLog(collected.lines, secretsOf(run));
    });
  });

  it("I-res-5 streams no result for an insert whose commit fails", async () => {
    const db = await fresh();
    const { run, deps, registry, collected, events } = await startedRun(db, [commandCheck("a")]);

    await withInjectedTrigger(db, "result-commit-fails", async () => {
      const outcome = await commitCheckResult(
        db.db,
        run,
        "a",
        { end: "exit", exitCode: 0, stdout: STDOUT_MARKER },
        deps,
      );

      expect(events.map((event) => event.type)).toEqual(["running"]);
      expect(outcome).toEqual({ kind: "lost" });
      expect(registry.runningChecks(run.attemptId).has("a")).toBe(true);
      expect(await db.rows("SELECT check_id FROM check_results")).toEqual([]);
      expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "running" }]);
      expect(collected.records).toEqual([
        expect.objectContaining({
          event: "result-retry",
          failure: "raised-by-trigger",
          constraint: "none",
        }),
        expect.objectContaining({
          event: "result-lost",
          failure: "raised-by-trigger",
          constraint: "none",
        }),
      ]);
      expectNoSecretInLog(collected.lines, secretsOf(run));
    });
  });
});
