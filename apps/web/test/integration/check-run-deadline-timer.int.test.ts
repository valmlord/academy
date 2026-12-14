import type { Database } from "@academy/db";
import { afterEach, describe, expect, it } from "vitest";
import { type DriverOutcome, launchCheckRun, type RunHandle } from "@/lib/check-run/driver";
import { checkRunLockKey } from "@/lib/check-run/lock";
import { type CheckRunEvent, CheckRunRegistry } from "@/lib/check-run/registry";
import { RUN_DEADLINE_SETTINGS } from "@/lib/check-run/run-deadline";
import { startCheckRun } from "@/lib/check-run/start";
import type { CheckStreamOutcome } from "@/lib/workspace/check-run-client";
import { collectingLog, expectNoSecretInLog, STDOUT_MARKER } from "@/test/log-absence";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import { manualTimers } from "@/test/run-deadline-timers";
import {
  collectEvents,
  holdLock,
  LOCK_BOUND_UPPER_MS,
  waitUntilBlockedBy,
  withInjectedTrigger,
} from "./check-run-helpers";
import {
  commitAnswerLostOnce,
  type ScriptedPort,
  type Step,
  scriptedCapture,
  scriptedPort,
  settleWithin,
  startDepsFor,
} from "./check-run-port";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, type SeededLesson, seedUser } from "./progress-seed";

// I-rd: the run deadline armed by launchCheckRun, against a migrated database, one fresh database
// per test, with manual timers the test fires, three tries and a capture port that answers no path.
// Every wait is bounded well under the integration test timeout, so a hang shows as "timed-out" or
// as the pending list. Every test ends with expectSettled: no timer left, the whole records
// compared, the log absence check.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "6d1f3a8c-2e4b-4c97-9a05-b3e7c1d5f286";
const LESSON_ID = lessonWith([]).id;
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: LESSON_ID };
const LOCK_HASH = String(checkRunLockKey(KEY)[1]);
// Upper-case, so it never passes the formatter's slug pattern.
const LOST_ANSWER_SECRET = "LOST-ANSWER-SECRET-K3PZ";
const W = 5_000;
const RETRY_MS = RUN_DEADLINE_SETTINGS.retryIntervalMs;
const WAIT_RECORD_MS = 60_000;
// Two command checks of 60 s, each with its 70 s margin.
const TWO_CHECK_BUDGET_MS = 260_000;

const RESULTS = "SELECT check_id, status, raw_error FROM check_results ORDER BY check_id";
const ATTEMPT_STATUS = "SELECT status FROM attempts";
// Every progress row of the test's database, which holds the one of its run: blocks the result
// commit's applyLessonOutcome row lock and nothing earlier in the run.
const LOCK_PROGRESS_ROWS = "SELECT 1 FROM lesson_progress FOR NO KEY UPDATE";

const STOP = "platform-stop: run-deadline";
const STOPPED: DriverOutcome = { kind: "stopped" };
const PASS: Step = { started: true, answer: exitWith(0) };
const NEVER: Promise<void> = new Promise(() => undefined);
// Started, then held until the deadline's abort.
const HELD: Step = { started: true, gate: NEVER, answer: exitWith(0) };

function exitWith(exitCode: number): CheckStreamOutcome {
  return { kind: "end", end: { end: "exit", exitCode, stdout: STDOUT_MARKER }, hasStarted: true };
}

/** A started run over command checks with these ids, with the collector subscribed. */
async function startRun(checkIds: string[]) {
  const db = await testDatabase();
  database = db;
  await seedUser(db.db, USER_ID);
  const collected = collectingLog();
  const registry = new CheckRunRegistry(collected.log);
  const deps = startDepsFor(registry, collected.log);
  const lesson = lessonWith(checkIds.map((checkId) => commandCheck(checkId)));
  const input = { userId: USER_ID, courseId: COURSE_ID, lesson };
  const outcome = await startCheckRun(db.db, input, deps);
  if (outcome.kind !== "started") throw new Error(`the run did not start: ${outcome.kind}`);
  const events = collectEvents(registry, outcome.run.attemptId);
  const timers = manualTimers();
  const settings = { ...RUN_DEADLINE_SETTINGS, timers, tries: 3 };
  return { db, run: outcome.run, deps, registry, collected, events, timers, settings };
}

type Started = Awaited<ReturnType<typeof startRun>>;

function launch(s: Started, port: ScriptedPort, db: Database = s.db.db): RunHandle {
  return launchCheckRun(db, s.run, s.deps, port, scriptedCapture(), s.settings);
}

/** Resolves on the attempt's first event of this type; subscribed at the call. */
function untilEvent(s: Started, type: CheckRunEvent["type"]): Promise<void> {
  return new Promise((resolve, reject) => {
    const unsubscribe = s.registry.subscribe(s.run.attemptId, (event) => {
      if (event.type === type) resolve();
    });
    // A setup bug; the message names no id, because the attempt id is one of the test's secrets.
    if (unsubscribe === null) reject(new Error("no live entry for the attempt"));
  });
}

function eventTypes(events: readonly CheckRunEvent[]): string[] {
  return events.map((event) =>
    event.type === "result" ? `result ${event.result.checkId}` : event.type,
  );
}

function callIds(port: ScriptedPort): string[] {
  return port.calls.map((call) => call.checkId);
}

const IDS = { courseId: COURSE_ID, lessonId: LESSON_ID };

function failedTry(failure: string) {
  return { event: "deadline-failed", ...IDS, failure, constraint: "none" };
}

/** Fires the next timer, then waits for the attempt's first event of this type. */
function fireUntil(s: Started, type: CheckRunEvent["type"]): Promise<void | "timed-out"> {
  const reached = untilEvent(s, type);
  s.timers.fireNext();
  return settleWithin(reached, W);
}

async function expectSettled(s: Started, records: unknown[], extraSecrets: string[] = []) {
  expect(await s.timers.pendingWithin([], W)).toEqual([]);
  expect(s.collected.records).toEqual(records);
  const secrets = [STDOUT_MARKER, USER_ID, s.run.attemptId, LOCK_HASH, ...extraSecrets];
  expectNoSecretInLog(s.collected.lines, secrets);
}

const RUN_DEADLINE_ROW = (check_id: string) => ({ check_id, status: "error", raw_error: STOP });
const NO_RESULT_ROW = (check_id: string) => ({ check_id, status: "failed", raw_error: null });

/** Starts check `a` held and resolves once the service reported it started. */
async function heldRun(launchDb?: (db: TestDatabase) => Database): Promise<Started> {
  const s = await startRun(["a"]);
  const port = scriptedPort(s.db, { a: HELD });
  launch(s, port, launchDb?.(s.db));
  expect(await settleWithin(port.started("a"), W)).not.toBe("timed-out");
  return s;
}

describe("the run deadline armed by launchCheckRun", () => {
  it("I-rd-1 fires during a running check: stops it and labels both checks", async () => {
    const s = await startRun(["a", "b"]);
    const port = scriptedPort(s.db, { a: HELD, b: PASS });
    const handle = launch(s, port);
    const pendingAtLaunch = s.timers.pending();
    expect(await settleWithin(port.started("a"), W)).not.toBe("timed-out");

    const ended = await fireUntil(s, "end");

    expect(ended).not.toBe("timed-out");
    expect(pendingAtLaunch).toEqual([TWO_CHECK_BUDGET_MS]);
    expect(await settleWithin(handle.done, W)).toEqual(STOPPED);
    expect(callIds(port)).toEqual(["a"]);
    expect(await s.db.rows(RESULTS)).toEqual([NO_RESULT_ROW("a"), RUN_DEADLINE_ROW("b")]);
    expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: "error" }]);
    expect(eventTypes(s.events)).toEqual(["running", "result a", "result b", "end"]);
    await expectSettled(s, []);
  });

  it("I-rd-2 fires after the driver left the run to the deadline with a lost result", async () => {
    const s = await startRun(["a", "b"]);
    const port = scriptedPort(s.db, { a: PASS, b: PASS });
    let outcome: DriverOutcome | "timed-out" | undefined;
    let pendingAfterDone: number[] = [];
    await withInjectedTrigger(s.db, "result-commit-fails", async () => {
      outcome = await settleWithin(launch(s, port).done, W);
      pendingAfterDone = s.timers.pending();
    });

    const ended = await fireUntil(s, "end");

    expect(ended).not.toBe("timed-out");
    expect(outcome).toEqual({ kind: "left-to-deadline", cause: "result-lost" });
    expect(pendingAfterDone).toEqual([TWO_CHECK_BUDGET_MS]);
    expect(callIds(port)).toEqual(["a"]);
    expect(await s.db.rows(RESULTS)).toEqual([NO_RESULT_ROW("a"), RUN_DEADLINE_ROW("b")]);
    const failure = { failure: "raised-by-trigger", constraint: "none" };
    await expectSettled(s, [
      { event: "result-retry", ...IDS, checkId: "a", ...failure },
      { event: "result-lost", ...IDS, checkId: "a", ...failure },
    ]);
  });

  it("I-rd-3 a run its driver finished clears its timer", async () => {
    const s = await startRun(["a"]);

    const outcome = await settleWithin(launch(s, scriptedPort(s.db, { a: PASS })).done, W);

    expect(outcome).toEqual({ kind: "finished" });
    await expectSettled(s, []);
  });

  it("I-rd-4 retries a failed deadline after the interval, then finishes", async () => {
    const s = await heldRun();
    const afterFail: Record<string, unknown> = {};
    await withInjectedTrigger(s.db, "finish-commit-fails", async () => {
      s.timers.fireNext();
      afterFail.pending = await s.timers.pendingWithin([RETRY_MS], W);
      afterFail.records = [...s.collected.records];
      afterFail.attempt = await s.db.rows(ATTEMPT_STATUS);
      afterFail.rows = await s.db.rows(RESULTS);
    });

    const ended = await fireUntil(s, "end");

    expect(ended).not.toBe("timed-out");
    expect(afterFail).toEqual({
      pending: [RETRY_MS],
      records: [failedTry("raised-by-trigger")],
      attempt: [{ status: "running" }],
      rows: [],
    });
    expect(await s.db.rows(RESULTS)).toEqual([NO_RESULT_ROW("a")]);
    expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: "failed" }]);
    await expectSettled(s, [failedTry("raised-by-trigger")]);
  });

  it("I-rd-5 a retry after a lost commit answer ends on already-finished", async () => {
    const s = await heldRun((db) => commitAnswerLostOnce(db.db, LOST_ANSWER_SECRET));
    const eventsBeforeFire = s.events.length;
    s.timers.fireNext();
    const pendingAfterLoss = await s.timers.pendingWithin([RETRY_MS], W);
    const finishedAt = await s.db.rows("SELECT finished_at FROM attempts");

    const ended = await fireUntil(s, "end");

    expect(ended).not.toBe("timed-out");
    expect(pendingAfterLoss).toEqual([RETRY_MS]);
    expect(eventTypes(s.events.slice(eventsBeforeFire))).toEqual(["end"]);
    expect(await s.db.rows(RESULTS)).toEqual([NO_RESULT_ROW("a")]);
    expect(await s.db.rows("SELECT finished_at FROM attempts")).toEqual(finishedAt);
    await expectSettled(s, [failedTry("connection-failure")], [LOST_ANSWER_SECRET]);
  });

  it("I-rd-6 gives up after the last try and drops the entry", async () => {
    const s = await heldRun();
    const eventsBeforeFire = s.events.length;
    const pendingBetweenTries: number[][] = [];
    let dropped: void | "timed-out" = "timed-out";

    await withInjectedTrigger(s.db, "finish-commit-fails", async () => {
      for (const _try of [1, 2]) {
        s.timers.fireNext();
        pendingBetweenTries.push(await s.timers.pendingWithin([RETRY_MS], W));
      }
      dropped = await fireUntil(s, "dropped");
    });

    expect(dropped).not.toBe("timed-out");
    expect(pendingBetweenTries).toEqual([[RETRY_MS], [RETRY_MS]]);
    expect(eventTypes(s.events.slice(eventsBeforeFire))).toEqual(["dropped"]);
    expect(s.registry.startedChecks(s.run.attemptId)).toBeNull();
    expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: "running" }]);
    expect(await s.db.rows(RESULTS)).toEqual([]);
    const failed = failedTry("raised-by-trigger");
    await expectSettled(s, [failed, failed, failed, { event: "deadline-given-up", ...IDS }]);
  });

  it.each([
    {
      id: 7,
      change: "a deleted attempt is logged once",
      statements: ["DELETE FROM attempts"],
      attempt: [],
      record: { event: "deadline-attempt-gone", ...IDS },
    },
    {
      id: 8,
      change: "an attempt with no included check is logged with its reason",
      statements: ["UPDATE attempts SET included_check_ids = '{}', included_check_kinds = '{}'"],
      attempt: [{ status: "running" }],
      record: { event: "deadline-attempt-unfinishable", ...IDS, reason: "no-included-checks" },
    },
    {
      id: 9,
      change: "an attempt with an unknown stored kind is logged with its reason",
      // Stands in for a kind a newer image wrote, as stale-sweep.int.test.ts does. Constant text.
      statements: [
        "ALTER TABLE attempts DROP CONSTRAINT attempts_included_check_kinds_check",
        "UPDATE attempts SET included_check_kinds = '{retired-kind}'",
      ],
      attempt: [{ status: "running" }],
      record: { event: "deadline-attempt-unfinishable", ...IDS, reason: "unknown-stored-kind" },
    },
  ])("I-rd-$id $change and dropped", async ({ statements, attempt, record }) => {
    const s = await heldRun();
    const eventsBeforeFire = s.events.length;
    for (const statement of statements) await s.db.db.execute(statement);

    const dropped = await fireUntil(s, "dropped");

    expect(dropped).not.toBe("timed-out");
    expect(eventTypes(s.events.slice(eventsBeforeFire))).toEqual(["dropped"]);
    expect(s.registry.startedChecks(s.run.attemptId)).toBeNull();
    expect(await s.db.rows(ATTEMPT_STATUS)).toEqual(attempt);
    await expectSettled(s, [record]);
  });

  it("I-rd-10 a write in flight completes before the deadline runs, and the wait is recorded once", async () => {
    const s = await startRun(["a", "b"]);
    const port = scriptedPort(s.db, { a: PASS, b: PASS });
    const holder = await holdLock(s.db, [LOCK_PROGRESS_ROWS]);
    const handle = launch(s, port);
    try {
      // a's commit waits in applyLessonOutcome on the held progress row.
      await waitUntilBlockedBy(s.db, holder.pid);

      s.timers.fireNext();
      const doneWhileHeld = await settleWithin(handle.done, LOCK_BOUND_UPPER_MS);
      const whileHeld = {
        records: [...s.collected.records],
        pending: s.timers.pending(),
        attempt: await s.db.rows(ATTEMPT_STATUS),
        rows: await s.db.rows(RESULTS),
      };
      s.timers.fireNext();
      const afterRecord = { records: [...s.collected.records], pending: s.timers.pending() };
      const ended = untilEvent(s, "end");
      await holder.release();

      expect(await settleWithin(ended, W)).not.toBe("timed-out");
      expect(doneWhileHeld).toBe("timed-out");
      expect(whileHeld).toEqual({
        records: [],
        pending: [WAIT_RECORD_MS],
        attempt: [{ status: "running" }],
        rows: [],
      });
      const waiting = { event: "deadline-waiting", ...IDS };
      expect(afterRecord).toEqual({ records: [waiting], pending: [] });
      expect(await s.db.rows(RESULTS)).toEqual([
        { check_id: "a", status: "passed", raw_error: null },
        RUN_DEADLINE_ROW("b"),
      ]);
      expect(callIds(port)).toEqual(["a"]);
      expect(await settleWithin(handle.done, W)).toEqual(STOPPED);
      await expectSettled(s, [waiting]);
    } finally {
      await holder.release();
      await settleWithin(handle.done, W);
    }
  });
});
