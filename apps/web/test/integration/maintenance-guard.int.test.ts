import { createDb, type Database } from "@academy/db";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { checkRunLockKey, lockCheckRunLesson, START_LOCK_TIMEOUT_MS } from "@/lib/check-run/lock";
import { classifyFailure } from "@/lib/check-run/log";
import type { LessonKey } from "@/lib/progress/facts";
import type { IncludedCheck } from "@/lib/progress/rules";
import { decideMaintenance, MaintenanceMarkers } from "@/lib/workspace/maintenance";
import { LOWER_BOUND_MARGIN_MS } from "./check-run-helpers";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, insertAttempt, seedProgress } from "./progress-seed";

// G: decideMaintenance, the restart and reset guard, against a migrated database, one fresh
// database per test.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER_ID = "c7e3a9f1-5b2d-4e8a-9f06-d4b1e2a7c3f5";
const KEY: LessonKey = { userId: USER_ID, courseId: COURSE_ID, lessonId: "lesson" };
const INCLUDED: IncludedCheck[] = [{ checkId: "a", checkKind: "command" }];

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

/** Whether the lesson lock is free: tries it in a transaction of its own, which releases it again. */
async function isLockFree(db: Database, key: LessonKey): Promise<boolean> {
  const [lockClass, hash] = checkRunLockKey(key);
  const { rows } = await db.execute(
    sql`SELECT pg_try_advisory_xact_lock(${lockClass}::int4, ${hash}::int4) AS free`,
  );
  return rows[0]?.free === true;
}

class CommitAnswerLostError extends Error {
  constructor() {
    super("the commit answer was lost");
    this.name = "CommitAnswerLostError";
  }
}

describe("decideMaintenance", () => {
  it("G1 refuses with the running attempt's id and marks nothing", async () => {
    const db = await fresh();
    await seedProgress(db.db, KEY);
    const running = await insertAttempt(db.db, KEY, { status: "running", included: INCLUDED });
    const markers = new MaintenanceMarkers();

    const decision = await decideMaintenance(db.db, markers, KEY);

    expect(decision).toEqual({ kind: "check-running", runningAttemptId: running });
    expect(markers.isSet(KEY)).toBe(false);
    expect(await isLockFree(db.db, KEY)).toBe(true);
  });

  it("G2 proceeds and marks the lesson when only another lesson runs and this lesson's attempts finished", async () => {
    const db = await fresh();
    const other: LessonKey = { ...KEY, lessonId: "other-lesson" };
    await seedProgress(db.db, KEY);
    await seedProgress(db.db, other);
    await insertAttempt(db.db, KEY, { status: "failed", included: INCLUDED });
    await insertAttempt(db.db, other, { status: "running", included: INCLUDED });
    const markers = new MaintenanceMarkers();

    const decision = await decideMaintenance(db.db, markers, KEY);

    expect(decision.kind).toBe("proceed");
    expect(markers.isSet(KEY)).toBe(true);
    expect(markers.isSet(other)).toBe(false);
    expect(await isLockFree(db.db, KEY)).toBe(true);
    if (decision.kind === "proceed") decision.release();
    expect(markers.isSet(KEY)).toBe(false);
  });

  it("G3 fails with lock-timeout behind a held lesson lock and marks nothing", async () => {
    const db = await fresh();
    const holder = createDb(db.url);
    let releaseHolder: () => void = () => undefined;
    const holderReleased = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    let signalLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const holding = holder.db.transaction(async (tx) => {
      await lockCheckRunLesson(tx, KEY);
      signalLocked();
      await holderReleased;
    });
    const markers = new MaintenanceMarkers();
    try {
      await locked;

      const calledAt = performance.now();
      const error = await decideMaintenance(db.db, markers, KEY).then(
        () => new Error("guard did not wait on the lock"),
        (rejection: unknown) => rejection,
      );
      const elapsedMs = performance.now() - calledAt;

      expect(classifyFailure(error).failure, "guard did not wait on the lock").toBe("lock-timeout");
      expect(elapsedMs).toBeGreaterThanOrEqual(START_LOCK_TIMEOUT_MS - LOWER_BOUND_MARGIN_MS);
      expect(markers.isSet(KEY)).toBe(false);
    } finally {
      releaseHolder();
      await holding.catch(() => undefined);
      await holder.close();
    }
  });

  it("G4 releases the mark when the commit answer is lost", async () => {
    const db = await fresh();
    await seedProgress(db.db, KEY);
    const markers = new MaintenanceMarkers();
    const losingCommitAnswer: Pick<Database, "transaction"> = {
      transaction: async (run, config) => {
        await db.db.transaction(run, config);
        throw new CommitAnswerLostError();
      },
    };

    const settled = decideMaintenance(losingCommitAnswer, markers, KEY);

    await expect(settled).rejects.toBeInstanceOf(CommitAnswerLostError);
    expect(markers.isSet(KEY)).toBe(false);
  });
});
