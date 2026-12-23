import { users } from "@academy/db";
import { afterEach, describe, expect, it } from "vitest";
import {
  EXISTING_USER_RECORD_MAX_AGE_MS,
  type SweepPassDeps,
  type SweepTimers,
  startAccountDeletionSweep,
  sweepAccountDeletions,
} from "@/lib/account/deletion-sweep";
import { type TestDatabase, testDatabase } from "./db";

// I-sweep: the account deletion sweep's start and passes against a migrated database, one fresh database per test,
// with a fake removal. Ages are set on the database clock, 10 s either side of the bound under test.

const SETTLE_MS = 180_000;
const DELETED_USER = "4e8a1c6f-2b9d-4f37-a5e0-9c3d7b1f6a28";
const OTHER_DELETED_USER = "7b2d9f4a-1c8e-4a63-b0f5-3e6c8a2d9b17";
const EXISTING_USER = "c1f6a3e9-5d2b-4c78-9a04-6b8e2f7d3c51";
const OTHER_EXISTING_USER = "a9d3e7b2-6f1c-4e85-b2a7-1d5c9f3e8b64";
const REMOVED_ONE = "web: account deletion sweep: removed the files of 1 deleted account(s)";
const LEFT_ONE =
  "web: account deletion sweep: files of 1 deleted account(s) left, tried again at the next pass";

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

async function seedUserRow(db: TestDatabase, userId: string): Promise<void> {
  await db.db
    .insert(users)
    .values({ id: userId, name: "Learner", email: `${userId}@example.invalid` });
}

/** A record whose start lies `age` (a Postgres interval literal) before the database's now. */
async function seedRecord(db: TestDatabase, userId: string, age: string): Promise<void> {
  await db.rows(
    `INSERT INTO account_deletions (user_id, started_at) VALUES ('${userId}', now() - interval '${age}')`,
  );
}

async function recordedUsers(db: TestDatabase): Promise<unknown[]> {
  const rows = await db.rows("SELECT user_id FROM account_deletions ORDER BY user_id");
  return rows.map((row) => row.user_id);
}

interface FakeSweep {
  deps: SweepPassDeps;
  removed: string[];
  infoLines: string[];
  errorLines: string[];
  /** What the next removals answer, in call order; true once empty. */
  answers: boolean[];
}

function fakeSweep(): FakeSweep {
  const removed: string[] = [];
  const infoLines: string[] = [];
  const errorLines: string[] = [];
  const answers: boolean[] = [];
  const deps: SweepPassDeps = {
    removeAll: async (userId) => {
      removed.push(userId);
      return answers.shift() ?? true;
    },
    settleMs: SETTLE_MS,
    logError: (line) => errorLines.push(line),
    logInfo: (line) => infoLines.push(line),
  };
  return { deps, removed, infoLines, errorLines, answers };
}

function expectNoUserIdIn(lines: string[]): void {
  for (const userId of [DELETED_USER, OTHER_DELETED_USER, EXISTING_USER, OTHER_EXISTING_USER]) {
    expect(lines.join("\n")).not.toContain(userId);
  }
}

describe("account deletion sweep pass", () => {
  it("I-sweep-1 removes the files of a deleted user whose record is older than the settle time, then drops the record", async () => {
    const db = await fresh();
    await seedRecord(db, DELETED_USER, "190 seconds");
    const sweep = fakeSweep();

    await sweepAccountDeletions(db.db, sweep.deps, EXISTING_USER_RECORD_MAX_AGE_MS);

    expect(sweep.removed).toEqual([DELETED_USER]);
    expect(await recordedUsers(db)).toEqual([]);
    expect(sweep.infoLines).toEqual([REMOVED_ONE]);
    expect(sweep.errorLines).toEqual([]);
    expectNoUserIdIn([...sweep.infoLines, ...sweep.errorLines]);
  });

  it("I-sweep-2 sends no removal and keeps the record of a deleted user younger than the settle time", async () => {
    const db = await fresh();
    await seedRecord(db, DELETED_USER, "170 seconds");
    const sweep = fakeSweep();

    await sweepAccountDeletions(db.db, sweep.deps, EXISTING_USER_RECORD_MAX_AGE_MS);

    expect(sweep.removed).toEqual([]);
    expect(await recordedUsers(db)).toEqual([DELETED_USER]);
    expect([...sweep.infoLines, ...sweep.errorLines]).toEqual([]);
  });

  it("I-sweep-3 keeps the record and logs one line when the removal fails, and drops it after a later pass succeeds", async () => {
    const db = await fresh();
    await seedRecord(db, DELETED_USER, "190 seconds");
    const sweep = fakeSweep();
    sweep.answers.push(false);

    await sweepAccountDeletions(db.db, sweep.deps, EXISTING_USER_RECORD_MAX_AGE_MS);
    const keptAfterFailure = await recordedUsers(db);
    const errorsAfterFailure = [...sweep.errorLines];
    await sweepAccountDeletions(db.db, sweep.deps, EXISTING_USER_RECORD_MAX_AGE_MS);

    expect(keptAfterFailure).toEqual([DELETED_USER]);
    expect(errorsAfterFailure).toEqual([LEFT_ONE]);
    expect(sweep.removed).toEqual([DELETED_USER, DELETED_USER]);
    expect(await recordedUsers(db)).toEqual([]);
    expect(sweep.infoLines).toEqual([REMOVED_ONE]);
    expect(sweep.errorLines).toEqual([LEFT_ONE]);
    expectNoUserIdIn([...sweep.infoLines, ...sweep.errorLines]);
  });

  it("I-sweep-4 drops an existing user's record older than a day and sends no removal, keeps a younger one", async () => {
    const db = await fresh();
    await seedUserRow(db, EXISTING_USER);
    await seedUserRow(db, OTHER_EXISTING_USER);
    await seedRecord(db, EXISTING_USER, "24 hours 1 minute");
    await seedRecord(db, OTHER_EXISTING_USER, "23 hours 59 minutes");
    const sweep = fakeSweep();

    await sweepAccountDeletions(db.db, sweep.deps, EXISTING_USER_RECORD_MAX_AGE_MS);

    expect(sweep.removed).toEqual([]);
    expect(await recordedUsers(db)).toEqual([OTHER_EXISTING_USER]);
    expect(sweep.infoLines).toEqual([
      "web: account deletion sweep: dropped 1 record(s) of accounts that still exist",
    ]);
    expect(sweep.errorLines).toEqual([]);
  });
});

describe("account deletion sweep start", () => {
  it("I-sweep-5 at start drops every existing user's record whatever its age and keeps every deleted user's record", async () => {
    const db = await fresh();
    await seedUserRow(db, EXISTING_USER);
    await seedRecord(db, EXISTING_USER, "1 second");
    await seedRecord(db, DELETED_USER, "1 second");
    await seedRecord(db, OTHER_DELETED_USER, "2 days");
    const sweep = fakeSweep();
    const armed: number[] = [];
    // Records the arming only, so no pass runs in this test.
    const timers: SweepTimers = { set: (_fn, ms) => armed.push(ms) };

    await startAccountDeletionSweep({ databaseUrl: db.url, ...sweep.deps }, timers);

    expect(await recordedUsers(db)).toEqual([DELETED_USER, OTHER_DELETED_USER].sort());
    expect(sweep.removed).toEqual([]);
    expect(armed).toEqual([0]);
    expect(sweep.infoLines).toEqual([
      "web: account deletion sweep: dropped 1 record(s) of accounts that still exist",
      "web: account deletion sweep armed: settle 180 s, a pass now and 5 min after each pass ends",
    ]);
    expect(sweep.errorLines).toEqual([]);
  });
});
