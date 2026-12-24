import { createDb } from "@academy/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { lockCheckRunLesson } from "@/lib/check-run/lock";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import { type StartOutcome, startCheckRun } from "@/lib/check-run/start";
import { readCourseById } from "@/lib/course/courses";
import type { DbTransaction, LessonKey } from "@/lib/progress/facts";
import type { OutcomeTarget } from "@/lib/progress/outcome-writer";
import type { SessionData } from "@/lib/session-reader";
import type { Workspace, WorkspaceClient } from "@/lib/workspace/client";
import { createEnvironmentActions, type MaintenanceResult } from "@/lib/workspace/environment";
import { decideMaintenance, MaintenanceMarkers } from "@/lib/workspace/maintenance";
import {
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  fixtureSource,
} from "@/test/course-fixture";
import { collectingLog } from "@/test/log-absence";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import { fakeWorkspaceClient, NO_SLEEP } from "@/test/workspace-fakes";
import { backendPid, isLessonLockFree, waitUntilBlockedBy } from "./check-run-helpers";
import { type TestDatabase, testDatabase } from "./db";
import { insertAttempt, seedProgress, seedUser } from "./progress-seed";

// I-lock: restart and reset through createEnvironmentActions, with the real guard over a migrated
// database and a fake workspace client, against startCheckRun on the same lesson lock (R34-18 in
// both orders). One fresh database per test.

let database: TestDatabase | undefined;
let fixture: CourseFixture;

beforeAll(() => {
  fixture = createCourseFixture();
});

afterAll(() => {
  fixture.remove();
});

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER_ID = "c7e3a9f1-5b2d-4e8a-9f06-d4b1e2a7c3f5";
// The fixture course's visible lesson with a workspace section.
const LESSON = "second-lesson";
const KEY: LessonKey = { userId: USER_ID, courseId: FIXTURE_COURSE_ID, lessonId: LESSON };
const START_TARGET: OutcomeTarget = {
  userId: USER_ID,
  courseId: FIXTURE_COURSE_ID,
  lesson: { ...lessonWith([commandCheck("a")]), id: LESSON },
};
// The guard's 2 s lock_timeout plus room for the statements around it.
const REACH_LIMIT_MS = 5_000;
const RUNNING_RESULT = { kind: "running", outcome: "started", isVolumeRecreated: false };
const ACTIONS = ["restartEnvironment", "resetEnvironment"] as const;

const RUNNING_WORKSPACE: Workspace = {
  id: "0123456789abcdef0123",
  userId: USER_ID,
  courseId: FIXTURE_COURSE_ID,
  lessonId: LESSON,
  state: "running",
  outcome: "started",
  image: "node:22.23.4-alpine",
  idle: null,
  exit: null,
  limits: { nanoCpus: 2_000_000_000, memoryBytes: 2_147_483_648, pidsLimit: 512 },
};

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

async function readSession(): Promise<SessionData> {
  return {
    user: { id: USER_ID, email: "learner@example.com", name: "Learner" },
    session: { expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
  };
}

/**
 * The actions over the real guard. Every stop, remove and ensure call is recorded; the `held` method
 * waits after its record until `answerHeld()`, and `reached` resolves when it was called.
 */
function rig(db: TestDatabase, held?: keyof WorkspaceClient) {
  const markers = new MaintenanceMarkers();
  const calls: string[] = [];
  let signalReached: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    signalReached = resolve;
  });
  let answerHeld: () => void = () => undefined;
  const answered = new Promise<void>((resolve) => {
    answerHeld = resolve;
  });
  const record = async (method: keyof WorkspaceClient): Promise<void> => {
    calls.push(method);
    if (method !== held) return;
    signalReached();
    await answered;
  };
  const actions = createEnvironmentActions({
    getCourseById: (courseId) => readCourseById(fixtureSource(fixture.root), courseId),
    client: fakeWorkspaceClient({
      stop: async () => {
        await record("stop");
        return { kind: "not-found" };
      },
      remove: async () => {
        await record("remove");
        return { kind: "removed" };
      },
      ensure: async () => {
        await record("ensure");
        return { kind: "workspace", workspace: RUNNING_WORKSPACE };
      },
    }),
    mintTicket: () => ({ ticket: "minted", renewInMs: 1 }),
    now: () => Date.now(),
    recordStarted: async () => {},
    readStarted: async () => false,
    log: () => {},
    sleep: NO_SLEEP,
    decideMaintenance: (key) => decideMaintenance(db.db, markers, key),
    readPracticeLocked: async () => false,
    readDeletionStarted: async () => false,
  });
  return { actions, markers, calls, reached, answerHeld };
}

function start(markers: MaintenanceMarkers, db: TestDatabase): Promise<StartOutcome> {
  const { log } = collectingLog();
  return startCheckRun(db.db, START_TARGET, {
    registry: new CheckRunRegistry(log),
    log,
    maintenance: markers,
  });
}

class HolderRollback extends Error {
  constructor() {
    super("the lock holder rolls back");
    this.name = "HolderRollback";
  }
}

/**
 * Takes the lesson lock on a handle of its own, runs `work` in that transaction and keeps it open
 * until `end`, which commits or rolls back and closes the handle.
 */
async function holdLessonLock<T>(db: TestDatabase, work: (tx: DbTransaction) => Promise<T>) {
  const handle = createDb(db.url);
  let finish: (isRollback: boolean) => void = () => undefined;
  const ended = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  let signalHeld: (held: { pid: number; value: T }) => void = () => undefined;
  const held = new Promise<{ pid: number; value: T }>((resolve) => {
    signalHeld = resolve;
  });
  const holding = handle.db
    .transaction(async (tx) => {
      const pid = await backendPid(tx);
      await lockCheckRunLesson(tx, KEY);
      signalHeld({ pid, value: await work(tx) });
      if (await ended) throw new HolderRollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof HolderRollback)) throw error;
    });
  const ending = holding.finally(() => handle.close());
  // A holder that ended before it held resolves the race with undefined; a failed one rejects it.
  const acquired = await Promise.race([held, ending.then(() => undefined)]);
  if (acquired === undefined) throw new Error("the lock holder ended before it held the lock");
  return {
    pid: acquired.pid,
    value: acquired.value,
    end: (isRollback: boolean): Promise<void> => {
      finish(isRollback);
      return ending;
    },
  };
}

/** Whether `promise` settled within `ms`. */
async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([promise.then(() => true), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

describe("restart and reset under the lesson lock", () => {
  it.each(ACTIONS)(
    "I-lock-1 %s refuses during a run with the running attempt's id",
    async (name) => {
      const db = await fresh();
      await seedProgress(db.db, KEY);
      const running = await insertAttempt(db.db, KEY, {
        status: "running",
        included: [{ checkId: "a", checkKind: "command" }],
      });
      const { actions, markers, calls } = rig(db);

      const result = await actions[name](readSession, FIXTURE_COURSE_ID, LESSON);

      expect(result.kind, "failed here means the guard hit lock_timeout").toBe("check-running");
      expect(result).toEqual({ kind: "check-running", runningAttemptId: running });
      expect(calls).toEqual([]);
      expect(markers.isSet(KEY)).toBe(false);
      expect(await db.rows("SELECT id, status FROM attempts")).toEqual([
        { id: running, status: "running" },
      ]);
    },
  );

  it("I-lock-2 a reset that waits on a start's lesson lock refuses once the start commits", async () => {
    const db = await fresh();
    await seedProgress(db.db, KEY);
    const { actions, markers, calls } = rig(db);
    const holder = await holdLessonLock(db, (tx) =>
      insertAttempt(tx, KEY, {
        status: "running",
        included: [{ checkId: "a", checkKind: "command" }],
      }),
    );
    let reset: Promise<MaintenanceResult> | undefined;
    try {
      reset = actions.resetEnvironment(readSession, FIXTURE_COURSE_ID, LESSON);
      await waitUntilBlockedBy(db, holder.pid);
      await holder.end(false);
      const result = await reset;

      expect(result).toEqual({ kind: "check-running", runningAttemptId: holder.value });
      expect(calls).toEqual([]);
      expect(markers.isSet(KEY)).toBe(false);
    } finally {
      await holder.end(true);
      await reset?.catch(() => undefined);
    }
  });

  it.each(ACTIONS)(
    "I-lock-3 %s: a start queued behind the guard is refused until the service calls answer",
    async (name) => {
      const db = await fresh();
      await seedUser(db.db, USER_ID);
      const { actions, markers, reached, answerHeld } = rig(
        db,
        name === "restartEnvironment" ? "stop" : "remove",
      );
      const holder = await holdLessonLock(db, async () => undefined);
      let action: Promise<MaintenanceResult> | undefined;
      let queuedStart: Promise<StartOutcome> | undefined;
      try {
        action = actions[name](readSession, FIXTURE_COURSE_ID, LESSON);
        await waitUntilBlockedBy(db, holder.pid);
        queuedStart = start(markers, db);
        await waitUntilBlockedBy(db, holder.pid, 2);
        await holder.end(true);
        const isReached = await settlesWithin(reached, REACH_LIMIT_MS);
        const startOutcome = await queuedStart;
        const attemptsWhilePending = await db.rows("SELECT id FROM attempts");
        const isLockFreeWhilePending = await isLessonLockFree(db.db, KEY);
        answerHeld();
        const result = await action;
        const isSetAfter = markers.isSet(KEY);
        const later = await start(markers, db);

        expect(isReached, "the guard likely hit lock_timeout").toBe(true);
        expect(startOutcome, "start-failed without the reason means its lock_timeout").toEqual({
          kind: "start-failed",
          reason: "environment-maintenance",
        });
        expect(attemptsWhilePending).toEqual([]);
        expect(isLockFreeWhilePending).toBe(true);
        expect(result).toEqual(RUNNING_RESULT);
        expect(isSetAfter).toBe(false);
        expect(later.kind).toBe("started");
      } finally {
        await holder.end(true);
        answerHeld();
        await action?.catch(() => undefined);
        await queuedStart?.catch(() => undefined);
      }
    },
  );
});
