import { afterEach, describe, expect, it } from "vitest";
import { type CheckReads, createCheckReads, type LookupCheckTarget } from "@/lib/check-run/reads";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import { startCheckRun } from "@/lib/check-run/start";
import { readAttempt, readCheckState } from "@/lib/progress/check-state";
import type { SessionData } from "@/lib/session-reader";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import { collectingLog } from "@/test/log-absence";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, seedUser } from "./progress-seed";

// I-reads: the lesson actions' reads with the real check-state reads, one fresh database per test.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER_A = "d3b5f7a9-2c4e-4a6b-8d0f-1e3a5c7e9b02";
const USER_B = "a9c1e3f5-7b2d-4c6e-9a0b-5d7f9b1d3f48";
const UNKNOWN_ATTEMPT_ID = "0b1d3f5a-7c9e-4b2d-8f6a-3c5e7a9b1d26";
const LESSON = lessonWith([commandCheck("a"), commandCheck("b")]);
const STARTED_AT = new Date("2026-12-01T09:00:00Z");

function sessionOf(userId: string): () => Promise<SessionData> {
  return async () => ({
    user: { id: userId, email: `${userId}@example.com`, name: "Learner" },
    session: { expiresAt: new Date("2026-12-31T00:00:00Z") },
  });
}

// Every call counted, so a test can show that a read did not happen.
interface CountedReads {
  reads: CheckReads;
  calls: { lookup: number; state: number; attempt: number };
}

function checkReads(db: TestDatabase, registry: CheckRunRegistry): CountedReads {
  const calls = { lookup: 0, state: 0, attempt: 0 };
  const lookupTarget: LookupCheckTarget = async (userId, courseId, lessonId) => {
    calls.lookup += 1;
    return courseId === COURSE_ID && lessonId === LESSON.id
      ? { userId, courseId: COURSE_ID, lesson: LESSON }
      : null;
  };
  const reads = createCheckReads({
    lookupTarget,
    readState: (target) => {
      calls.state += 1;
      return readCheckState(db.db, target, { live: registry });
    },
    readAttempt: (target) => {
      calls.attempt += 1;
      return readAttempt(db.db, target, { live: registry });
    },
    readHistory: () => Promise.reject(new Error("not read here")),
    log: () => undefined,
  });
  return { reads, calls };
}

async function startedAttempt(
  db: TestDatabase,
  registry: CheckRunRegistry,
  userId: string,
): Promise<string> {
  await seedUser(db.db, userId);
  const outcome = await startCheckRun(
    db.db,
    { userId, courseId: COURSE_ID, lesson: LESSON },
    { registry, log: collectingLog().log, maintenance: new MaintenanceMarkers() },
  );
  if (outcome.kind !== "started") throw new Error(`the run did not start: ${outcome.kind}`);
  return outcome.run.attemptId;
}

describe("check reads", () => {
  it("R1 reads another user's attempt as not found, like an unknown id", async () => {
    database = await testDatabase();
    const registry = new CheckRunRegistry(collectingLog().log);
    await seedUser(database.db, USER_A);
    const foreignAttemptId = await startedAttempt(database, registry, USER_B);
    const { reads } = checkReads(database, registry);

    const foreign = await reads.readAttempt(
      sessionOf(USER_A),
      COURSE_ID,
      LESSON.id,
      foreignAttemptId,
    );
    const unknown = await reads.readAttempt(
      sessionOf(USER_A),
      COURSE_ID,
      LESSON.id,
      UNKNOWN_ATTEMPT_ID,
    );

    expect(foreign).toEqual({ kind: "not-found" });
    expect(unknown).toEqual(foreign);
  });

  it("R2 reads the signed-in learner's check state with the running attempt's live checks", async () => {
    database = await testDatabase();
    const registry = new CheckRunRegistry(collectingLog().log);
    const attemptId = await startedAttempt(database, registry, USER_A);
    registry.checkStarted(attemptId, "a", STARTED_AT);
    const { reads } = checkReads(database, registry);

    const result = await reads.readCheckState(sessionOf(USER_A), COURSE_ID, LESSON.id);

    if (result.kind !== "state") throw new Error(`expected a state, got ${result.kind}`);
    expect(result.state.runningAttemptId).toBe(attemptId);
    expect(result.state.runningAttempt?.checks).toEqual([
      { checkId: "a", state: "running", runningStartedAt: STARTED_AT, result: null },
      { checkId: "b", state: "queued", runningStartedAt: null, result: null },
    ]);
  });

  it("R3 answers unauthenticated without reading", async () => {
    database = await testDatabase();
    const { reads, calls } = checkReads(database, new CheckRunRegistry(collectingLog().log));
    const signedOut = async (): Promise<null> => null;

    const state = await reads.readCheckState(signedOut, COURSE_ID, LESSON.id);
    const attempt = await reads.readAttempt(signedOut, COURSE_ID, LESSON.id, UNKNOWN_ATTEMPT_ID);

    expect(state).toEqual({ kind: "unauthenticated" });
    expect(attempt).toEqual({ kind: "unauthenticated" });
    expect(calls).toEqual({ lookup: 0, state: 0, attempt: 0 });
  });
});
