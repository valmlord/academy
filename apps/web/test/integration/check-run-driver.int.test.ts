import type { ServerResponse } from "node:http";
import type { Check } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finishRunAtDeadline } from "@/lib/check-run/deadline";
import {
  type DriverOutcome,
  driveCheckRun,
  launchCheckRun,
  type RunHandle,
} from "@/lib/check-run/driver";
import { checkRunLockKey } from "@/lib/check-run/lock";
import type { CheckRunLog } from "@/lib/check-run/log";
import { type AttemptEnd, type CheckRunEvent, CheckRunRegistry } from "@/lib/check-run/registry";
import { UnknownRunCheckError } from "@/lib/check-run/result";
import { type CheckRun, type StartCheckRunDeps, startCheckRun } from "@/lib/check-run/start";
import {
  type CheckStreamDeps,
  OpenStreamCounter,
  STREAM_KEEPALIVE_MS,
} from "@/lib/check-run/stream";
import { readAttempt } from "@/lib/progress/check-state";
import type { CheckKind } from "@/lib/progress/shipped-kinds";
import type { SessionData } from "@/lib/session-reader";
import type {
  CheckRunPort,
  CheckStreamOutcome,
  ServiceEnd,
  StreamFault,
} from "@/lib/workspace/check-run-client";
import {
  type CollectingLog,
  collectingLog,
  expectNoSecretInLog,
  STDOUT_MARKER,
} from "@/test/log-absence";
import { budgetStdout, MEASURED_API_ERROR_STDOUT, verdictStdout } from "@/test/mentor-results";
import { commandCheck, lessonWith, rubricCheck } from "@/test/progress-facts";
import { inertRunDeadline } from "@/test/run-deadline-timers";
import {
  collectEvents,
  holdLock,
  type InjectedTrigger,
  waitUntilBlockedBy,
  withInjectedTrigger,
} from "./check-run-helpers";
import {
  closeLoopbackServices,
  commitAnswerLostOnce,
  loopbackService,
  type ScriptedPort,
  type Step,
  scriptedCapture,
  scriptedPort,
  settleWithin,
  startDepsFor,
} from "./check-run-port";
import {
  CountingRegistry,
  cancelOpenedStreams,
  LESSON,
  lookupTarget,
  named,
  openStream,
} from "./check-stream-helpers";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, type SeededLesson, seedUser } from "./progress-seed";

// The marker throws outside Next's server layers; I-drv-wire drives the real client.
vi.mock("server-only", () => ({}));

const { createCheckRunClient } = await import("@/lib/workspace/check-run-client");

// I-drv: the run driver against a migrated database, one fresh database per test, on a run started
// by startCheckRun and driven through a scripted port, or in I-drv-wire through the real client
// against a loopback service. Every test compares the whole records the run logged and ends with
// the log absence check over their lines. Every wait is bounded, so a driver that hangs shows as
// "timed-out", not as the test timeout. Each run is launched with a run deadline whose timers never
// fire (inertRunDeadline), so the driver's own ends are what the tests see, and with a capture port
// that answers no path.

let database: TestDatabase | undefined;
// Every handle launch() returned, in launch order; afterEach empties it.
const launched: RunHandle[] = [];

afterEach(async () => {
  // Taken out first, so the next test starts with an empty list even when this one throws. Aborting
  // a settled handle does nothing; a gated run is stopped before its database drops.
  let unsettled = 0;
  for (const handle of launched.splice(0)) {
    handle.abort();
    if ((await settleWithin(handle.done, WAIT_MS)) === "timed-out") unsettled += 1;
  }
  const db = database;
  database = undefined;
  try {
    await cancelOpenedStreams();
    await closeLoopbackServices();
  } finally {
    await db?.drop();
  }
  if (unsettled > 0) throw new Error(`${unsettled} runs did not settle within ${WAIT_MS} ms`);
});

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "4c8e2a6f-3b1d-4e9a-a7c5-0f2d8b6e4a19";
const LESSON_ID = lessonWith([]).id;
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: LESSON_ID };
const LOCK_HASH = String(checkRunLockKey(KEY)[1]);
// Upper-case, so it never passes the formatter's slug pattern.
const CRASH_MARKER = "CRASH-MARKER-Q7WD";
const WAIT_MS = 5_000;

const RESULTS = `SELECT check_id, status, is_format_error, raw_error, message FROM check_results
  ORDER BY check_id`;
const RESULT_STATUSES = "SELECT check_id, status FROM check_results ORDER BY check_id";
const ATTEMPT_STATUS = "SELECT status FROM attempts";
// Every progress row of the test's database, which holds the one of its run: blocks the result
// commit's applyLessonOutcome row lock and nothing earlier in the run.
const LOCK_PROGRESS_ROWS = "SELECT 1 FROM lesson_progress FOR NO KEY UPDATE";
// Blocks the finish's guarded UPDATE, not the result insert's foreign key check (FOR KEY SHARE).
const LOCK_ATTEMPT_ROWS = "SELECT 1 FROM attempts FOR NO KEY UPDATE";

// Named here rather than read from SHIPPED_CHECK_KINDS, so the rubric rows include their check
// whatever the shipped list holds.
const RUBRIC_SHIPPED: ReadonlySet<CheckKind> = new Set<CheckKind>(["command", "rubric"]);

const FINISHED: DriverOutcome = { kind: "finished" };
const STOPPED: DriverOutcome = { kind: "stopped" };
const FAILED: DriverOutcome = { kind: "failed" };

function ended(end: ServiceEnd, hasStarted: boolean): CheckStreamOutcome {
  return { kind: "end", end, hasStarted };
}

function exitWith(exitCode: number): CheckStreamOutcome {
  return ended({ end: "exit", exitCode, stdout: STDOUT_MARKER }, true);
}

const PASS: Step = { started: true, answer: exitWith(0) };
const NOT_RUNNING: Step = {
  answer: ended({ end: "not-started", stage: "container-not-running" }, false),
};
const NEVER: Promise<void> = new Promise(() => undefined);

interface Started {
  db: TestDatabase;
  run: CheckRun;
  deps: StartCheckRunDeps;
  registry: CheckRunRegistry;
  collected: CollectingLog;
  events: CheckRunEvent[];
}

interface StartOptions {
  registry?: (log: CheckRunLog) => CheckRunRegistry;
  wrapLog?: (inner: CheckRunLog) => CheckRunLog;
  /** The lesson's checks, in place of command checks built from the ids. */
  checks?: Check[];
}

/**
 * A started run over command checks with these ids, or over `options.checks`, in lesson order, and
 * the collector subscribed.
 */
async function startRun(checkIds: string[], options: StartOptions = {}): Promise<Started> {
  const db = await testDatabase();
  database = db;
  await seedUser(db.db, USER_ID);
  const collected = collectingLog();
  const log = options.wrapLog?.(collected.log) ?? collected.log;
  const registry = options.registry?.(log) ?? new CheckRunRegistry(log);
  const deps = { ...startDepsFor(registry, log), shippedKinds: RUBRIC_SHIPPED };
  const lesson = lessonWith(options.checks ?? checkIds.map((checkId) => commandCheck(checkId)));
  const outcome = await startCheckRun(
    db.db,
    { userId: USER_ID, courseId: COURSE_ID, lesson },
    deps,
  );
  if (outcome.kind !== "started") throw new Error(`the run did not start: ${outcome.kind}`);
  const events = collectEvents(registry, outcome.run.attemptId);
  return { db, run: outcome.run, deps, registry, collected, events };
}

function launch(s: Started, port: CheckRunPort): RunHandle {
  const handle = launchCheckRun(
    s.db.db,
    s.run,
    s.deps,
    port,
    scriptedCapture(),
    inertRunDeadline(),
  );
  launched.push(handle);
  return handle;
}

function sessionOf(userId: string): () => Promise<SessionData> {
  return async () => ({
    user: { id: userId, email: `${userId}@example.com`, name: "Learner" },
    session: { expiresAt: new Date("2026-12-31T00:00:00Z") },
  });
}

/** The deps of one check stream of USER_ID over the test's database, its lines pushed to `lines`. */
function streamDeps(s: Started, registry: CheckRunRegistry, lines: string[]): CheckStreamDeps {
  return {
    readSession: sessionOf(USER_ID),
    lookupTarget,
    readAttempt: (target) => readAttempt(s.db.db, target, { live: registry }),
    registry,
    counter: new OpenStreamCounter(),
    maxStreamsPerUser: 1,
    log: (line) => lines.push(line),
    keepaliveMs: STREAM_KEEPALIVE_MS,
  };
}

function settled<T>(promise: Promise<T>): Promise<T | "timed-out"> {
  return settleWithin(promise, WAIT_MS);
}

function callIds(port: ScriptedPort): string[] {
  return port.calls.map((call) => call.checkId);
}

function eventTypes(events: readonly CheckRunEvent[]): string[] {
  return events.map((event) =>
    event.type === "result" ? `result ${event.result.checkId}` : event.type,
  );
}

function expectLogged(s: Started, records: unknown[], extraSecrets: string[] = []): void {
  expect(s.collected.records).toEqual(records);
  expectNoSecretInLog(s.collected.lines, [
    STDOUT_MARKER,
    USER_ID,
    s.run.attemptId,
    LOCK_HASH,
    ...extraSecrets,
  ]);
}

function ids(checkId: string) {
  return { courseId: COURSE_ID, lessonId: LESSON_ID, checkId };
}

function row(status: string, rawError: string | null, message: string | null = null) {
  return {
    check_id: "a",
    status,
    is_format_error: false,
    raw_error: rawError,
    message,
  };
}

/** Drives check `a` alone with one step and reads what the run left. */
async function driveOne(step: Step) {
  const s = await startRun(["a"]);
  const outcome = await settled(launch(s, scriptedPort(s.db, { a: step })).done);
  return { s, outcome, rows: await s.db.rows(RESULTS), eventTypes: eventTypes(s.events) };
}

function startedEvents(started: boolean | undefined): string[] {
  return started === true ? ["running", "result a", "end"] : ["result a", "end"];
}

describe("driveCheckRun: every service end becomes one classified row", () => {
  const notStarted = (stage: "exec-create" | "exec-start" | "checks-missing") => ({
    step: { answer: ended({ end: "not-started", stage }, false) },
    stored: row("error", `pre-start: ${stage}`),
  });
  it.each([
    { id: 1, end: "exit 0", step: PASS, stored: row("passed", null, STDOUT_MARKER) },
    {
      id: 2,
      end: "exit 1",
      step: { started: true, answer: exitWith(1) },
      stored: row("failed", null, STDOUT_MARKER),
    },
    {
      id: 3,
      end: "exit 3",
      step: { started: true, answer: exitWith(3) },
      stored: { ...row("failed", null, STDOUT_MARKER), is_format_error: true },
    },
    {
      id: 4,
      end: "timeout-kill",
      step: { started: true, answer: ended({ end: "timeout-kill" }, true) },
      stored: row("timeout", null),
    },
    {
      id: 5,
      end: "no-result",
      step: { started: true, answer: ended({ end: "no-result" }, true) },
      stored: row("failed", null),
    },
    {
      id: 6,
      end: "container-ended",
      step: { started: true, answer: ended({ end: "container-ended" }, true) },
      stored: row("failed", null),
    },
    {
      id: 7,
      end: "service-stop after started",
      step: { started: true, answer: ended({ end: "service-stop" }, true) },
      stored: row("error", "platform-stop: service-stop"),
    },
    {
      id: 8,
      end: "service-stop before started",
      step: { answer: ended({ end: "service-stop" }, false) },
      stored: row("error", "platform-stop: service-stop"),
    },
    { id: 9, end: "not-started exec-create", ...notStarted("exec-create") },
    { id: 10, end: "not-started exec-start", ...notStarted("exec-start") },
    { id: 11, end: "not-started checks-missing", ...notStarted("checks-missing") },
    {
      id: 12,
      end: "not-started container-not-running",
      step: NOT_RUNNING,
      stored: row("error", "pre-start: container-not-running"),
    },
  ])(
    "I-drv-end-$id stores status $stored.status, format error $stored.is_format_error, raw_error $stored.raw_error for $end",
    async ({ step, stored }) => {
      const { s, outcome, rows, eventTypes: types } = await driveOne(step);

      expect(outcome).toEqual(FINISHED);
      expect(rows).toEqual([stored]);
      expect(types).toEqual(startedEvents(step.started));
      expectLogged(s, []);
    },
  );
});

interface FaultRow {
  id: number;
  fault: string;
  step: Step;
  stored: object;
  record: object;
}

function faultRow(id: number, fault: StreamFault, hasStarted: boolean): FaultRow {
  return {
    id,
    fault: hasStarted ? `${fault} after started` : fault,
    step: { started: hasStarted, answer: { kind: "fault", fault, hasStarted } },
    stored: hasStarted ? row("failed", null) : row("error", "pre-start: service-unreachable"),
    record: { event: "service-fault", ...ids("a"), fault, hasStarted },
  };
}

// The faults that can come on either side of started.
const STREAM_FAULTS: StreamFault[] = [
  "stream-cut",
  "stream-error",
  "malformed-line",
  "oversize-line",
  "inactivity",
];

const FAULT_ROWS: FaultRow[] = [
  faultRow(1, "unconfigured", false),
  faultRow(2, "network", false),
  {
    id: 3,
    fault: "refused 404",
    step: { answer: { kind: "refused", httpStatus: 404 } },
    stored: row("error", "pre-start: service-unreachable"),
    record: { event: "service-refused", ...ids("a"), httpStatus: 404 },
  },
  ...STREAM_FAULTS.map((fault, index) => faultRow(4 + index, fault, false)),
  ...STREAM_FAULTS.map((fault, index) => faultRow(9 + index, fault, true)),
];

describe("driveCheckRun: a web-detected fault is uncounted before started and counted after", () => {
  it.each(FAULT_ROWS)(
    "I-drv-fault-$id stores status $stored.status, raw_error $stored.raw_error for $fault and logs it once",
    async ({ step, stored, record }) => {
      const { s, outcome, rows, eventTypes: types } = await driveOne(step);

      expect(outcome).toEqual(FINISHED);
      expect(rows).toEqual([stored]);
      expect(types).toEqual(startedEvents(step.started));
      expectLogged(s, [record]);
    },
  );
});

// What a rubric row stores beyond RESULTS: the graded columns only a mentor's end sets.
const GRADED_RESULTS = `SELECT check_id, status, raw_error, message, score, cost_usd FROM check_results
  ORDER BY check_id`;
const ATTEMPT_END = "SELECT status, finished_at IS NOT NULL AS has_finished FROM attempts";
const RUBRIC_ID = "review";
const MENTOR_FEEDBACK = "The plan names no risk; which one would stop you first?";

function rubricExit(exitCode: number, stdout: string): Step {
  return { started: true, answer: ended({ end: "exit", exitCode, stdout }, true) };
}

function graded(
  checkId: string,
  status: string,
  rawError: string | null,
  message: string | null,
  score: number | null,
  costUsd: string | null,
) {
  return { check_id: checkId, status, raw_error: rawError, message, score, cost_usd: costUsd };
}

async function driveWithRubric(script: Record<string, Step>, checks: Check[]) {
  const s = await startRun([], { checks });
  const outcome = await settled(launch(s, scriptedPort(s.db, script)).done);
  return { s, outcome, rows: await s.db.rows(GRADED_RESULTS) };
}

describe("driveCheckRun: a rubric check's exit end is graded from the mentor's result", () => {
  it("I-d1 stores passed for a command check's exit 0 and failed with feedback, score and cost for a rubric's failed verdict", async () => {
    const verdict = { passed: false, score: 0.4, feedback: MENTOR_FEEDBACK };

    const { s, outcome, rows } = await driveWithRubric(
      { a: PASS, [RUBRIC_ID]: rubricExit(0, verdictStdout(verdict, 0.0421)) },
      [commandCheck("a"), rubricCheck(RUBRIC_ID)],
    );

    expect(outcome).toEqual(FINISHED);
    expect(rows).toEqual([
      graded("a", "passed", null, STDOUT_MARKER, null, null),
      graded(RUBRIC_ID, "failed", null, MENTOR_FEEDBACK, 0.4, "0.042100"),
    ]);
    // The score and cost stay in the row: no event the stream sends carries them.
    const results = s.events.flatMap((event) => (event.type === "result" ? [event.result] : []));
    expect(results.map((result) => Object.keys(result).sort())).toEqual(
      results.map(() =>
        [
          "checkId",
          "checkKind",
          "finishedAt",
          "isFormatError",
          "message",
          "rawError",
          "status",
        ].sort(),
      ),
    );
    expectLogged(s, []);
  });

  it("I-d2 stores error mentor: budget-exceeded with the cost past the cap, within the table's constraints", async () => {
    const { s, outcome, rows } = await driveWithRubric(
      { [RUBRIC_ID]: rubricExit(1, budgetStdout(1.0213)) },
      [rubricCheck(RUBRIC_ID)],
    );

    expect(outcome).toEqual(FINISHED);
    expect(rows).toEqual([
      graded(RUBRIC_ID, "error", "mentor: budget-exceeded", null, null, "1.021300"),
    ]);
    expectLogged(s, [
      {
        event: "mentor-failed",
        ...ids(RUBRIC_ID),
        reason: "budget-exceeded",
        costMicroUsd: 1_021_300,
      },
    ]);
  });

  it("I-d3 finishes the attempt with a rubric row as with command rows: one end, aggregated over both", async () => {
    const verdict = { passed: true, score: 0.9, feedback: MENTOR_FEEDBACK };

    const { s, outcome } = await driveWithRubric(
      { a: PASS, [RUBRIC_ID]: rubricExit(0, verdictStdout(verdict)) },
      [commandCheck("a"), rubricCheck(RUBRIC_ID)],
    );

    expect(outcome).toEqual(FINISHED);
    expect(await s.db.rows(ATTEMPT_END)).toEqual([{ status: "passed", has_finished: true }]);
    expect(eventTypes(s.events)).toEqual([
      "running",
      "result a",
      "running",
      `result ${RUBRIC_ID}`,
      "end",
    ]);
    expectLogged(s, []);
  });

  it("I-d4 stores the measured API error with exit code 1 as uncounted error mentor: api-error, not failed", async () => {
    const { s, outcome, rows } = await driveWithRubric(
      { [RUBRIC_ID]: rubricExit(1, MEASURED_API_ERROR_STDOUT) },
      [rubricCheck(RUBRIC_ID)],
    );

    expect(outcome).toEqual(FINISHED);
    expect(rows).toEqual([graded(RUBRIC_ID, "error", "mentor: api-error", null, null, "0.000000")]);
    expect(await s.db.rows(ATTEMPT_END)).toEqual([{ status: "error", has_finished: true }]);
    expectLogged(s, [
      { event: "mentor-failed", ...ids(RUBRIC_ID), reason: "api-error", costMicroUsd: 0 },
    ]);
  });
});

describe("driveCheckRun: order and the checks it calls", () => {
  it("I-drv-order calls the checks one at a time in lesson order with the run's own key", async () => {
    const s = await startRun(["c", "a", "b"]);
    const port = scriptedPort(s.db, { a: PASS, b: PASS, c: PASS });

    const outcome = await settled(launch(s, port).done);

    expect(callIds(port)).toEqual(["c", "a", "b"]);
    expect(port.calls.map((call) => call.rowsSeen)).toEqual([[], ["c"], ["a", "c"]]);
    for (const call of port.calls) {
      expect(call.key).toEqual({ userId: USER_ID, courseId: COURSE_ID, lessonId: s.run.lesson.id });
    }
    expect(outcome).toEqual(FINISHED);
    expectLogged(s, []);
  });

  it.each([
    { id: 1, first: "container-not-running", a: NOT_RUNNING },
    {
      id: 2,
      first: "service-stop before started",
      a: { answer: ended({ end: "service-stop" }, false) },
    },
  ])(
    "I-drv-all-called-$id calls every later check after a $first end and logs a later fault by its own check id",
    async ({ a }) => {
      const s = await startRun(["a", "b", "c"]);
      const port = scriptedPort(s.db, {
        a,
        b: PASS,
        c: { answer: { kind: "fault", fault: "network", hasStarted: false } },
      });

      const outcome = await settled(launch(s, port).done);

      expect(callIds(port)).toEqual(["a", "b", "c"]);
      expect((await s.db.rows(RESULT_STATUSES)).map((stored) => stored.check_id)).toEqual([
        "a",
        "b",
        "c",
      ]);
      expect(outcome).toEqual(FINISHED);
      expectLogged(s, [
        { event: "service-fault", ...ids("c"), fault: "network", hasStarted: false },
      ]);
    },
  );
});

describe("driveCheckRun: the writers' answers", () => {
  it("I-drv-lost leaves the run to the deadline after a lost result, with no later check", async () => {
    const s = await startRun(["a", "b", "c"]);
    const port = scriptedPort(s.db, {
      a: { started: true, answer: { kind: "fault", fault: "stream-cut", hasStarted: true } },
      b: PASS,
      c: PASS,
    });
    let outcome: DriverOutcome | "timed-out" | undefined;

    await withInjectedTrigger(s.db, "result-commit-fails", async () => {
      outcome = await settled(launch(s, port).done);
    });

    expect(outcome).toEqual({ kind: "left-to-deadline", cause: "result-lost" });
    expect(callIds(port)).toEqual(["a"]);
    expect(await s.db.rows(RESULT_STATUSES)).toEqual([]);
    expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: "running" }]);
    expect(s.registry.startedChecks(s.run.attemptId)).toEqual(new Set(["a"]));
    expect([...s.registry.runningChecks(s.run.attemptId).keys()]).toEqual(["a"]);
    const failure = { failure: "raised-by-trigger", constraint: "none" };
    expectLogged(s, [
      { event: "service-fault", ...ids("a"), fault: "stream-cut", hasStarted: true },
      { event: "result-retry", ...ids("a"), ...failure },
      { event: "result-lost", ...ids("a"), ...failure },
    ]);
  });

  it("I-drv-discarded-other goes on after results another writer stored, then closes the entry", async () => {
    const s = await startRun(["a", "b", "c"]);
    const other = collectingLog();
    const otherDeps = { registry: new CheckRunRegistry(other.log), log: other.log };
    let deadline: unknown;
    const port = scriptedPort(s.db, {
      a: {
        ...PASS,
        before: async () => {
          deadline = (await finishRunAtDeadline(s.db.db, s.run, otherDeps)).kind;
        },
      },
      b: PASS,
      c: PASS,
    });

    const outcome = await settled(launch(s, port).done);

    expect(deadline).toBe("finished");
    expect(outcome).toEqual(FINISHED);
    expect(callIds(port)).toEqual(["a", "b", "c"]);
    expect(await s.db.rows(RESULT_STATUSES)).toEqual(
      ["a", "b", "c"].map((checkId) => ({ check_id: checkId, status: "failed" })),
    );
    expect(eventTypes(s.events).at(-1)).toBe("end");
    expect(s.registry.startedChecks(s.run.attemptId)).toBeNull();
    expect(other.records).toEqual([]);
    expectLogged(
      s,
      ["a", "b", "c"].map((checkId) => ({ event: "result-discarded", ...ids(checkId) })),
    );
  });

  it("I-drv-discarded-self goes on after its own commit whose answer was lost", async () => {
    const s = await startRun(["a", "b"]);
    const port = scriptedPort(s.db, { a: PASS, b: PASS });
    const lossy = commitAnswerLostOnce(s.db.db, s.run.attemptId);

    const outcome = await settled(
      launchCheckRun(lossy, s.run, s.deps, port, scriptedCapture(), inertRunDeadline()).done,
    );

    expect(outcome).toEqual(FINISHED);
    expect(callIds(port)).toEqual(["a", "b"]);
    expect(await s.db.rows(RESULT_STATUSES)).toEqual([
      { check_id: "a", status: "passed" },
      { check_id: "b", status: "passed" },
    ]);
    expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: "passed" }]);
    expectLogged(s, [
      { event: "result-retry", ...ids("a"), failure: "connection-failure", constraint: "none" },
      { event: "result-discarded", ...ids("a") },
    ]);
  });

  const finishRetryRows: {
    id: number;
    trigger: InjectedTrigger;
    expected: DriverOutcome;
    failedRecords: number;
    attempt: string;
    lastEvent: string;
  }[] = [
    {
      id: 1,
      trigger: "finish-commit-fails-once",
      expected: FINISHED,
      failedRecords: 1,
      attempt: "passed",
      lastEvent: "end",
    },
    {
      id: 2,
      trigger: "finish-commit-fails",
      expected: { kind: "left-to-deadline", cause: "finish-failed" },
      failedRecords: 2,
      attempt: "running",
      lastEvent: "result a",
    },
  ];
  it.each(finishRetryRows)(
    "I-drv-finish-retry-$id retries a failed finish once at once under $trigger",
    async ({ trigger, expected, failedRecords, attempt, lastEvent }) => {
      const s = await startRun(["a"]);
      const port = scriptedPort(s.db, { a: PASS });
      let outcome: DriverOutcome | "timed-out" | undefined;

      await withInjectedTrigger(s.db, trigger, async () => {
        outcome = await settled(launch(s, port).done);
      });

      expect(outcome).toEqual(expected);
      expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: attempt }]);
      expect(eventTypes(s.events).at(-1)).toBe(lastEvent);
      expect(s.registry.startedChecks(s.run.attemptId) === null).toBe(attempt !== "running");
      const record = {
        event: "finish-failed",
        courseId: COURSE_ID,
        lessonId: LESSON_ID,
        failure: "raised-by-trigger",
        constraint: "none",
      };
      expectLogged(s, Array(failedRecords).fill(record));
    },
  );

  it("I-drv-rows-missing leaves the run to the deadline without a retry when a row is gone", async () => {
    const s = await startRun(["a", "b"]);
    const port = scriptedPort(s.db, {
      a: PASS,
      b: {
        ...PASS,
        before: async () => {
          await s.db.rows("DELETE FROM check_results WHERE check_id = 'a'");
        },
      },
    });

    const outcome = await settled(launch(s, port).done);

    expect(outcome).toEqual({ kind: "left-to-deadline", cause: "rows-missing" });
    expectLogged(s, [
      { event: "finish-rows-missing", courseId: COURSE_ID, lessonId: LESSON_ID, missingCount: 1 },
    ]);
  });
});

/** A registry whose close throws a caller-bug error that carries the check marker and the attempt id. */
class CrashingRegistry extends CheckRunRegistry {
  closeAttempt(attemptId: string, _end: AttemptEnd): void {
    const error = new UnknownRunCheckError(CRASH_MARKER);
    error.cause = { detail: `attempt ${attemptId}` };
    throw error;
  }
}

describe("driveCheckRun: a defect ends in one closed record", () => {
  it("I-drv-crash-1 resolves failed and logs driver-failed with no text from the error", async () => {
    const s = await startRun(["a"], { registry: (log) => new CrashingRegistry(log) });
    const port = scriptedPort(s.db, { a: PASS });

    const outcome = await settled(
      driveCheckRun(s.db.db, s.run, s.deps, port, new AbortController().signal),
    );

    expect(outcome).toEqual(FAILED);
    expectLogged(
      s,
      [
        {
          event: "driver-failed",
          courseId: COURSE_ID,
          lessonId: LESSON_ID,
          failure: "other",
          constraint: "none",
        },
      ],
      [CRASH_MARKER],
    );
  });

  it("I-drv-crash-2 resolves done as failed when the sink throws on driver-failed", async () => {
    const s = await startRun(["a"], {
      registry: (log) => new CrashingRegistry(log),
      wrapLog: (inner) => (record) => {
        if (record.event === "driver-failed") throw new Error("the sink is down");
        inner(record);
      },
    });
    const port = scriptedPort(s.db, { a: PASS });

    const outcome = await settled(launch(s, port).done);

    expect(outcome).toEqual(FAILED);
    expectLogged(s, []);
  });
});

describe("launchCheckRun: abort", () => {
  it("I-drv-abort-before calls nothing for a signal aborted before the run", async () => {
    const s = await startRun(["a"]);
    const port = scriptedPort(s.db, { a: PASS });

    const outcome = await settled(driveCheckRun(s.db.db, s.run, s.deps, port, AbortSignal.abort()));

    expect(outcome).toEqual(STOPPED);
    expect(port.calls).toEqual([]);
    expect(await s.db.rows(RESULT_STATUSES)).toEqual([]);
    expectLogged(s, []);
  });

  it.each([
    {
      id: 1,
      state: "before started",
      isStarted: false,
      a: row("error", "platform-stop: run-deadline"),
    },
    { id: 2, state: "after started", isStarted: true, a: row("failed", null) },
  ])(
    "I-drv-abort-gated-$id writes nothing for a check aborted $state; the deadline labels it",
    async ({ isStarted, a }) => {
      const s = await startRun(["a", "b"]);
      const port = scriptedPort(s.db, {
        a: { started: isStarted, gate: NEVER, answer: exitWith(0) },
      });
      const handle = launch(s, port);
      expect(handle.attemptId).toBe(s.run.attemptId);
      const reached = isStarted ? port.started("a") : port.called("a");
      expect(await settled(reached)).not.toBe("timed-out");

      handle.abort();
      const outcome = await settled(handle.done);

      expect(outcome).toEqual(STOPPED);
      expect(callIds(port)).toEqual(["a"]);
      expect(await s.db.rows(RESULT_STATUSES)).toEqual([]);
      expect(s.registry.startedChecks(s.run.attemptId)?.has("a")).toBe(isStarted);
      expect((await finishRunAtDeadline(s.db.db, s.run, s.deps)).kind).toBe("finished");
      expect(await s.db.rows(RESULTS)).toEqual([
        a,
        { ...row("error", "platform-stop: run-deadline"), check_id: "b" },
      ]);
      expectLogged(s, []);
    },
  );

  it("I-drv-abort-after-end drops an end read just before the abort and calls no later check", async () => {
    const s = await startRun(["a", "b"]);
    let handle: RunHandle | undefined;
    const port = scriptedPort(s.db, {
      a: { ...PASS, afterAnswer: () => handle?.abort() },
      b: PASS,
    });
    handle = launch(s, port);

    const outcome = await settled(handle.done);

    expect(outcome).toEqual(STOPPED);
    expect(await s.db.rows(RESULT_STATUSES)).toEqual([]);
    expect(callIds(port)).toEqual(["a"]);
    expect(s.registry.startedChecks(s.run.attemptId)).toEqual(new Set(["a"]));
    expectLogged(s, []);
  });

  it.each([
    {
      id: 1,
      held: "the progress row before a later check",
      checks: ["a", "b"],
      lock: LOCK_PROGRESS_ROWS,
      expected: STOPPED,
      attempt: "running",
      lastEvent: "result a",
    },
    {
      id: 2,
      held: "the progress row before the finish",
      checks: ["a"],
      lock: LOCK_PROGRESS_ROWS,
      expected: STOPPED,
      attempt: "running",
      lastEvent: "result a",
    },
    {
      id: 3,
      held: "the attempt row in the finish",
      checks: ["a"],
      lock: LOCK_ATTEMPT_ROWS,
      expected: FINISHED,
      attempt: "passed",
      lastEvent: "end",
    },
  ])(
    "I-drv-abort-held-$id settles done only after the writer blocked on $held settled",
    async ({ checks, lock, expected, attempt, lastEvent }) => {
      const s = await startRun(checks);
      const port = scriptedPort(s.db, { a: PASS, b: PASS });
      const holder = await holdLock(s.db, [lock]);
      const order: string[] = [];
      const handle = launch(s, port);
      try {
        void handle.done.then(() => order.push("done"));
        await waitUntilBlockedBy(s.db, holder.pid);

        handle.abort();
        await waitUntilBlockedBy(s.db, holder.pid);
        order.push("release");
        await holder.release();
        const outcome = await settled(handle.done);

        expect(order).toEqual(["release", "done"]);
        expect(outcome).toEqual(expected);
        expect(callIds(port)).toEqual(["a"]);
        expect(await s.db.rows(RESULT_STATUSES)).toEqual([{ check_id: "a", status: "passed" }]);
        expect(await s.db.rows(ATTEMPT_STATUS)).toEqual([{ status: attempt }]);
        expect(eventTypes(s.events).at(-1)).toBe(lastEvent);
        expectLogged(s, []);
      } finally {
        await holder.release();
        await settleWithin(
          handle.done.catch(() => undefined),
          WAIT_MS,
        );
      }
    },
  );

  it("I-drv-abort-retry starts no finish retry after an abort during the first finish", async () => {
    let handle: RunHandle | undefined;
    const s = await startRun(["a"], {
      wrapLog: (inner) => (record) => {
        inner(record);
        if (record.event === "finish-failed") handle?.abort();
      },
    });
    const port = scriptedPort(s.db, { a: PASS });
    let outcome: DriverOutcome | "timed-out" | undefined;

    await withInjectedTrigger(s.db, "finish-commit-fails", async () => {
      handle = launch(s, port);
      outcome = await settled(handle.done);
    });

    expect(outcome).toEqual(STOPPED);
    expectLogged(s, [
      {
        event: "finish-failed",
        courseId: COURSE_ID,
        lessonId: LESSON_ID,
        failure: "raised-by-trigger",
        constraint: "none",
      },
    ]);
  });
});

/** One NDJSON line. */
function serviceLine(line: object): string {
  return `${JSON.stringify(line)}\n`;
}

// The service's bearer secret, a canary for the log absence check.
const SECRET = "canary-driver-wire-secret".padEnd(40, "x");

/** A gate the test opens once. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe("launchCheckRun: the service wire and a browser that leaves", () => {
  it("I-drv-wire drives a run with the real check run client against a loopback service and commits each answer", async () => {
    const s = await startRun(["a", "b"]);
    const runPath = (checkId: string): string =>
      `/v1/users/${USER_ID}/courses/${COURSE_ID}/lessons/${LESSON_ID}/workspace/checks/${checkId}/run`;
    const service = await loopbackService((url: string, response: ServerResponse) => {
      if (url === runPath("a")) {
        response.writeHead(200, { "content-type": "application/x-ndjson" });
        response.write(serviceLine({ t: "keepalive" }));
        response.write(serviceLine({ t: "started" }));
        response.end(serviceLine({ t: "end", end: "exit", exitCode: 0, stdout: STDOUT_MARKER }));
      } else if (url === runPath("b")) {
        response.writeHead(200, { "content-type": "application/x-ndjson" });
        response.end(serviceLine({ t: "end", end: "not-started", stage: "container-not-running" }));
      } else {
        response.writeHead(404).end();
      }
    });
    const client = createCheckRunClient({
      config: () => ({ kind: "configured", baseUrl: service.baseUrl, secret: SECRET }),
    });

    const outcome = await settled(launch(s, client).done);

    expect(outcome).toEqual(FINISHED);
    expect(await s.db.rows(RESULTS)).toEqual([
      row("passed", null, STDOUT_MARKER),
      { ...row("error", "pre-start: container-not-running"), check_id: "b" },
    ]);
    expect(eventTypes(s.events)).toEqual(["running", "result a", "result b", "end"]);
    expect(service.exchanges).toEqual(
      ["a", "b"].map((checkId) => ({
        method: "POST",
        url: runPath(checkId),
        authorization: `Bearer ${SECRET}`,
        body: "",
      })),
    );
    expectLogged(s, [], [SECRET]);
  });

  it("I-drv-browser-leaves finishes the run after the browser left its stream, and a later read shows every result", async () => {
    const s = await startRun(["a", "b"], { registry: (log) => new CountingRegistry(log) });
    const counting = s.registry;
    if (!(counting instanceof CountingRegistry))
      throw new Error("the run has no counting registry");
    const gateA = gate();
    const gateB = gate();
    const port = scriptedPort(s.db, {
      a: { started: true, gate: gateA.opened, answer: exitWith(0) },
      b: { before: () => gateB.opened, started: true, answer: exitWith(0) },
    });
    const lines: string[] = [];
    try {
      const liveBeforeOpen = counting.live;
      const opened = await openStream(streamDeps(s, counting, lines), s.run.attemptId);
      if (opened.frames === null) throw new Error(`expected 200, got ${opened.response.status}`);
      // Read before the launch, so no driver change can coalesce into the first state.
      const snapshot = await opened.frames.nextEvents(2);
      const liveOpen = counting.live;

      const handle = launch(s, port);
      const startedA = await settled(port.started("a"));
      const running = await opened.frames.nextEvents(1);
      gateA.open();
      // b's call comes after a's commit, and `before` holds b ahead of onStarted, so exactly one
      // registry change lies between.
      const calledB = await settled(port.called("b"));
      const result = await opened.frames.nextEvents(1);
      opened.abort();
      const liveAfterAbort = counting.live;
      gateB.open();
      const outcome = await settled(handle.done);
      const view = await readAttempt(
        s.db.db,
        { userId: USER_ID, courseId: COURSE_ID, lesson: LESSON, attemptId: s.run.attemptId },
        { live: counting },
      );

      expect(snapshot.map(named)).toEqual(["queued a", "queued b"]);
      expect(running.map(named)).toEqual(["running a"]);
      expect(result.map(named)).toEqual(["result a"]);
      expect(startedA).not.toBe("timed-out");
      expect(calledB).not.toBe("timed-out");
      // startRun's own collector holds the standing 1 and never unsubscribes; the stream adds one
      // while open and gives it back when the browser leaves.
      expect([liveBeforeOpen, liveOpen, liveAfterAbort]).toEqual([1, 2, 1]);
      expect(outcome).toEqual(FINISHED);
      expect(view?.status).toBe("passed");
      expect(view?.checks.map((check) => check.state)).toEqual(["done", "done"]);
      expect(counting.live).toBe(1);
      expect(lines).toEqual([]);
      expectLogged(s, []);
    } finally {
      gateA.open();
      gateB.open();
    }
  });
});
