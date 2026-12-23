import type { Database } from "@academy/db";
import type { Lesson } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  isAccountDeletionStarted,
  recordAccountDeletionStart,
} from "@/lib/account/deletion-record";
import { type DriverOutcome, launchCheckRun, type RunHandle } from "@/lib/check-run/driver";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import type { CheckRun, StartDeps } from "@/lib/check-run/start";
import {
  type CheckStartActionDeps,
  createCheckStartAction,
  type EntryStartDeps,
  productionCheckStartDeps,
  type StartCheck,
  type StartCheckResult,
} from "@/lib/check-run/start-entry";
import type { CourseLookup } from "@/lib/course/courses";
import type { SessionData } from "@/lib/session-reader";
import type { CheckRunPort } from "@/lib/workspace/check-run-client";
import type { ReadSession } from "@/lib/workspace/environment";
import { getMaintenanceMarkers } from "@/lib/workspace/maintenance";
import type { TranscriptCapturePort } from "@/lib/workspace/transcript-client";
import {
  type CollectingLog,
  collectingLog,
  expectNoSecretInLog,
  STDOUT_MARKER,
} from "@/test/log-absence";
import { commandCheck, quizCheck } from "@/test/progress-facts";
import {
  type ScriptedPort,
  type Step,
  scriptedCapture,
  scriptedPort,
  settleWithin,
  startDepsFor,
} from "./check-run-port";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, insertAttempt, insertResult, seedProgress, seedUser } from "./progress-seed";

// I-act: the check start action over a migrated database, one fresh database per test, with the
// real startCheckRun and each started run launched on a scripted port. Every run is awaited before
// its database drops.

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "9d4b7e2a-6c1f-4a8d-b3e5-2f7c9a1d4e68";
const SECRET_DETAIL = "DETAIL-SECRET-K3PX";
const WORKSPACE = { image: "academy-workspace:dev", starter: "starter" };
const WAIT_MS = 5_000;

const COMMAND_LESSON: Lesson = {
  ...readyLesson("command-lesson", [commandCheck("a"), commandCheck("b")]),
  workspace: WORKSPACE,
};
// A quiz and a workspace: practice is locked until the quiz passes or closes (ADR-0015), and once
// it has, no check is in the next run, because a quiz is counted but never in a run (#36).
const QUIZ_LESSON: Lesson = {
  ...readyLesson("quiz-lesson", [quizCheck("q")]),
  workspace: WORKSPACE,
};
const BARE_LESSON: Lesson = readyLesson("bare-lesson", [commandCheck("a")]);
const COURSE: CourseLookup = {
  kind: "course",
  tree: tree([COMMAND_LESSON, QUIZ_LESSON, BARE_LESSON]),
};

const ATTEMPTS = "SELECT id, status FROM attempts";
const RESULT_STATUSES = "SELECT check_id, status FROM check_results ORDER BY check_id";
const START_FAILED_LINE = "web: check start failed failure=connection-failure constraint=none";

const FINISHED: DriverOutcome = { kind: "finished" };
const PASS: Step = {
  started: true,
  answer: {
    kind: "end",
    end: { end: "exit", exitCode: 0, stdout: STDOUT_MARKER },
    hasStarted: true,
  },
};

let database: TestDatabase | undefined;
// Every handle the harness launched, in launch order; afterEach empties it.
const launched: RunHandle[] = [];

afterEach(async () => {
  // Taken out first, so the next test starts with an empty list even when this one throws. Aborted
  // first, so a gated or failed test cannot hold a run past its database.
  let unsettled = 0;
  for (const handle of launched.splice(0)) {
    handle.abort();
    if ((await settleWithin(handle.done, WAIT_MS)) === "timed-out") unsettled += 1;
  }
  const db = database;
  database = undefined;
  await db?.drop();
  if (unsettled > 0) throw new Error(`${unsettled} runs did not settle within ${WAIT_MS} ms`);
});

async function courseById(courseId: unknown): Promise<CourseLookup> {
  return courseId === COURSE_ID ? COURSE : { kind: "not-found" };
}

function sessionData(userId: string): SessionData {
  return {
    user: { id: userId, email: `${userId}@example.com`, name: "Learner" },
    session: { expiresAt: new Date("2026-12-31T00:00:00Z") },
  };
}

function sessionOf(userId: string): ReadSession {
  return async () => sessionData(userId);
}

// Holds the user id in its message and a secret in its cause's detail, as a database error can.
function databaseDown(): Error {
  return new Error(`session read for ${USER_ID} failed`, {
    cause: { code: "08006", detail: `Key (id)=(${SECRET_DETAIL})` },
  });
}

/** The database dependency with every transaction rejecting with `error`; other calls reach it. */
function transactionsFail(db: Database, error: Error): Database {
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property !== "transaction") return Reflect.get(target, property, receiver);
      return () => Promise.reject(error);
    },
  });
}

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

interface Launch {
  db: Database;
  run: CheckRun;
  deps: StartDeps;
  port: CheckRunPort;
  capturePort: TranscriptCapturePort;
}

interface Harness {
  collected: CollectingLog;
  port: ScriptedPort;
  capturePort: TranscriptCapturePort;
  /** Every object the action's startDeps returned. */
  made: EntryStartDeps[];
  launches: Launch[];
  /** The action's own lines. */
  lines: string[];
  startCheck: StartCheck;
}

function harness(
  db: TestDatabase,
  script: Record<string, Step>,
  overrides: Partial<CheckStartActionDeps> = {},
): Harness {
  const collected = collectingLog();
  const registry = new CheckRunRegistry(collected.log);
  const port = scriptedPort(db, script);
  const capturePort = scriptedCapture();
  const made: EntryStartDeps[] = [];
  const launches: Launch[] = [];
  const lines: string[] = [];
  const startCheck = createCheckStartAction({
    getCourseById: courseById,
    db: () => db.db,
    startDeps: () => {
      const deps = startDepsFor(registry, collected.log);
      made.push(deps);
      return deps;
    },
    port,
    capturePort,
    launch: (runDb, run, deps, runPort, runCapturePort) => {
      const handle = launchCheckRun(runDb, run, deps, runPort, runCapturePort);
      launched.push(handle);
      launches.push({ db: runDb, run, deps, port: runPort, capturePort: runCapturePort });
      return handle;
    },
    log: (line) => lines.push(line),
    readDeletionStarted: (userId) => isAccountDeletionStarted(db.db, userId),
    ...overrides,
  });
  return { collected, port, capturePort, made, launches, lines, startCheck };
}

function firstLaunched(): RunHandle {
  const handle = launched[0];
  if (handle === undefined) throw new Error("no run was launched");
  return handle;
}

function expectNoSecret(h: Harness, secrets: string[] = []): void {
  expectNoSecretInLog([...h.lines, ...h.collected.lines], [USER_ID, ...secrets]);
}

/** A gate the test opens once. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe("createCheckStartAction: a start that reaches startCheckRun", () => {
  it("I-act-started answers the attempt id only and launches a run that finishes", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const h = harness(db, { a: PASS, b: PASS });

    const answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");
    const outcome = await settleWithin(firstLaunched().done, WAIT_MS);

    const [attempt] = await db.rows(ATTEMPTS);
    expect(answer).toEqual({ kind: "started", attemptId: attempt?.id });
    expect(outcome).toEqual(FINISHED);
    expect(h.port.calls.map((call) => call.checkId)).toEqual(["a", "b"]);
    expect(await db.rows(RESULT_STATUSES)).toEqual([
      { check_id: "a", status: "passed" },
      { check_id: "b", status: "passed" },
    ]);
    expect(attempt?.status).toBe("passed");
    expect(h.lines).toEqual([]);
    expect(h.collected.records).toEqual([]);
    expectNoSecret(h, [String(attempt?.id)]);
  });

  it("I-act-one-deps builds the start deps once and launches with that object, the database and both service ports", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const h = harness(db, { a: PASS, b: PASS });

    const answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");
    const outcome = await settleWithin(firstLaunched().done, WAIT_MS);

    expect(h.made).toHaveLength(1);
    expect(h.launches).toHaveLength(1);
    const [launch] = h.launches;
    expect(launch?.deps).toBe(h.made[0]);
    expect(launch?.db).toBe(db.db);
    expect(launch?.port).toBe(h.port);
    expect(launch?.capturePort).toBe(h.capturePort);
    if (answer.kind !== "started") throw new Error(`expected started, got ${answer.kind}`);
    expect(launch?.run.attemptId).toBe(answer.attemptId);
    expect(outcome).toEqual(FINISHED);
    expectNoSecret(h, [answer.attemptId]);
  });

  it("I-act-running answers a second start with the running attempt's id and launches once", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const gateA = gate();
    const h = harness(db, { a: { ...PASS, gate: gateA.opened }, b: PASS });
    try {
      const first = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");
      const second = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");
      gateA.open();
      const outcome = await settleWithin(firstLaunched().done, WAIT_MS);

      if (first.kind !== "started") throw new Error(`expected started, got ${first.kind}`);
      expect(second).toEqual({ kind: "check-running", runningAttemptId: first.attemptId });
      expect(h.launches).toHaveLength(1);
      expect(h.made).toHaveLength(2);
      expect(outcome).toEqual(FINISHED);
      expectNoSecret(h, [first.attemptId]);
    } finally {
      gateA.open();
    }
  });

  it("I-act-locked passes the practice-locked refusal through, writes no attempt and launches nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const h = harness(db, {});

    const answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "quiz-lesson");

    expect(answer).toEqual({ kind: "refused", reason: "practice-locked" });
    expect(await db.rows(ATTEMPTS)).toEqual([]);
    expect(h.launches).toEqual([]);
    expect(h.lines).toEqual([]);
    expectNoSecret(h);
  });

  it("I-act-refused passes the refusal of a run with no check through and launches nothing", async () => {
    const db = await fresh();
    const quizKey = { userId: USER_ID, courseId: COURSE_ID, lessonId: "quiz-lesson" };
    await seedProgress(db.db, quizKey);
    const quizAttemptId = await insertAttempt(db.db, quizKey, {
      status: "passed",
      included: [{ checkId: "q", checkKind: "quiz" }],
    });
    await insertResult(db.db, quizAttemptId, { checkId: "q", checkKind: "quiz", status: "passed" });
    const h = harness(db, {});

    const answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "quiz-lesson");

    expect(answer).toEqual({ kind: "refused", reason: "no-check-in-next-run" });
    expect(await db.rows(ATTEMPTS)).toEqual([{ id: quizAttemptId, status: "passed" }]);
    expect(h.launches).toEqual([]);
    expect(h.lines).toEqual([]);
    expectNoSecret(h);
  });

  it("I-act-start-failed passes start-failed with no reason through when the start's transaction fails", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const h = harness(db, {}, { db: () => transactionsFail(db.db, databaseDown()) });

    const answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");

    expect(answer).toEqual({ kind: "start-failed" });
    expect(await db.rows(ATTEMPTS)).toEqual([]);
    expect(h.launches).toEqual([]);
    expect(h.lines).toEqual([]);
    expect(h.collected.records).toEqual([
      {
        event: "start-failed",
        courseId: COURSE_ID,
        lessonId: "command-lesson",
        failure: "connection-failure",
        constraint: "none",
      },
    ]);
    expectNoSecret(h, [SECRET_DETAIL]);
  });

  it("I-act-maint answers environment-maintenance with the production deps while the process marks the lesson", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    const h = harness(db, { a: PASS, b: PASS }, { startDeps: productionCheckStartDeps });
    const key = { userId: USER_ID, courseId: COURSE_ID, lessonId: "command-lesson" };
    const release = getMaintenanceMarkers().begin(key);
    let answer: StartCheckResult;
    try {
      answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");
    } finally {
      release();
    }

    expect(answer).toEqual({ kind: "start-failed", reason: "environment-maintenance" });
    expect(await db.rows(ATTEMPTS)).toEqual([]);
    expect(h.launches).toEqual([]);
    expect(h.lines).toEqual([]);
    expect(getMaintenanceMarkers().isSet(key)).toBe(false);
    expectNoSecret(h);
  });
});

describe("createCheckStartAction: a start that never reaches startCheckRun", () => {
  it("I-act-deletion answers failed, writes no attempt and launches nothing while the account deletion record exists", async () => {
    const db = await fresh();
    await seedUser(db.db, USER_ID);
    await recordAccountDeletionStart(db.db, USER_ID);
    const h = harness(db, { a: PASS, b: PASS });

    const answer = await h.startCheck(sessionOf(USER_ID), COURSE_ID, "command-lesson");

    expect(answer).toEqual({ kind: "failed" });
    expect(await db.rows(ATTEMPTS)).toEqual([]);
    expect(h.made).toEqual([]);
    expect(h.launches).toEqual([]);
    expect(h.port.calls).toEqual([]);
    expect(h.lines).toEqual([]);
  });

  it("I-act-throw answers failed and logs one closed line when the session read rejects", async () => {
    const db = await fresh();
    const h = harness(db, {});
    const readSession: ReadSession = () => Promise.reject(databaseDown());

    const answer = await h.startCheck(readSession, COURSE_ID, "command-lesson");

    expect(answer).toEqual({ kind: "failed" });
    expect(h.lines).toEqual([START_FAILED_LINE]);
    expect(h.made).toEqual([]);
    expect(await db.rows(ATTEMPTS)).toEqual([]);
    expectNoSecret(h, [SECRET_DETAIL]);
  });

  // The second course read answers not-found, as when the course changed between the two lookups.
  const firstReadOnly = (): ((courseId: unknown) => Promise<CourseLookup>) => {
    let reads = 0;
    return async (courseId) => {
      reads += 1;
      return reads === 1 ? courseById(courseId) : { kind: "not-found" };
    };
  };
  const lookupRows: {
    id: number;
    case: string;
    session: SessionData | null;
    courseId: unknown;
    lessonId: unknown;
    getCourseById?: () => (courseId: unknown) => Promise<CourseLookup>;
    expected: "unauthenticated" | "failed";
  }[] = [
    {
      id: 1,
      case: "no session",
      session: null,
      courseId: COURSE_ID,
      lessonId: "command-lesson",
      expected: "unauthenticated",
    },
    {
      id: 2,
      case: "a user id the service refuses",
      session: sessionData("user.dot"),
      courseId: COURSE_ID,
      lessonId: "command-lesson",
      expected: "failed",
    },
    {
      id: 3,
      case: "a lesson id that is no string",
      session: sessionData(USER_ID),
      courseId: COURSE_ID,
      lessonId: 42,
      expected: "failed",
    },
    {
      id: 4,
      case: "an unknown course",
      session: sessionData(USER_ID),
      courseId: "other-course",
      lessonId: "command-lesson",
      expected: "failed",
    },
    {
      id: 5,
      case: "an unknown lesson",
      session: sessionData(USER_ID),
      courseId: COURSE_ID,
      lessonId: "missing-lesson",
      expected: "failed",
    },
    {
      id: 6,
      case: "a lesson with no workspace",
      session: sessionData(USER_ID),
      courseId: COURSE_ID,
      lessonId: "bare-lesson",
      expected: "failed",
    },
    {
      id: 7,
      case: "a course gone at the second read",
      session: sessionData(USER_ID),
      courseId: COURSE_ID,
      lessonId: "command-lesson",
      getCourseById: firstReadOnly,
      expected: "failed",
    },
  ];
  it.each(lookupRows)(
    "I-act-lookup-$id answers $expected for $case and writes, launches and logs nothing",
    async ({ session, courseId, lessonId, getCourseById, expected }) => {
      const db = await fresh();
      const h = harness(
        db,
        {},
        getCourseById === undefined ? {} : { getCourseById: getCourseById() },
      );

      const answer = await h.startCheck(async () => session, courseId, lessonId);

      expect(answer).toEqual({ kind: expected });
      expect(await db.rows(ATTEMPTS)).toEqual([]);
      expect(h.launches).toEqual([]);
      expect(h.lines).toEqual([]);
      expect(h.collected.records).toEqual([]);
      expectNoSecret(h);
    },
  );
});
