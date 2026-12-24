import { users } from "@academy/db";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterEach, describe, expect, it } from "vitest";
import {
  dropAccountDeletionOfExistingUser,
  recordAccountDeletionStart,
} from "@/lib/account/deletion-record";
import { type TestDatabase, testDatabase } from "./db";

const USER_ID = "user-rec";

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

async function databaseWithUser(): Promise<TestDatabase> {
  const fresh = await testDatabase();
  await fresh.db
    .insert(users)
    .values({ id: USER_ID, name: "Learner", email: "rec@example.invalid" });
  return fresh;
}

async function storedStart(db: TestDatabase): Promise<unknown> {
  const rows = await db.rows(
    `SELECT started_at::text AS started_at FROM account_deletions WHERE user_id = '${USER_ID}'`,
  );
  return rows[0]?.started_at;
}

describe("account deletion record (#78)", () => {
  it("I-rec-1 a refusal's drop keeps a record whose start a later write moved on", async () => {
    database = await databaseWithUser();
    const firstStart = await recordAccountDeletionStart(database.db, USER_ID);
    const laterStart = await recordAccountDeletionStart(database.db, USER_ID);

    await dropAccountDeletionOfExistingUser(database.db, USER_ID, firstStart);

    expect(laterStart).not.toBe(firstStart);
    expect(await storedStart(database)).toBe(laterStart);
  });

  it("I-rec-2 a refusal's drop removes the record that still carries its own start", async () => {
    database = await databaseWithUser();
    const start = await recordAccountDeletionStart(database.db, USER_ID);
    const matches = await database.db.execute(
      sql`SELECT started_at = ${start}::timestamptz AS same FROM account_deletions WHERE user_id = ${USER_ID}`,
    );

    await dropAccountDeletionOfExistingUser(database.db, USER_ID, start);

    expect(start).toMatch(/^[^.]*(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/);
    expect(matches.rows[0]?.same).toBe(true);
    expect(await storedStart(database)).toBeUndefined();
  });

  it("I-rec-3 a record write whose transaction began before the stored start leaves the start where it is", async () => {
    database = await databaseWithUser();
    const heldPool = drizzle(database.url).$client;
    const heldClient = await heldPool.connect();
    try {
      const held = drizzle(heldClient);
      await held.execute(sql`BEGIN`);
      await held.execute(sql`SELECT now()`);
      const poolStart = await recordAccountDeletionStart(database.db, USER_ID);

      const heldStart = await recordAccountDeletionStart(held, USER_ID);
      await held.execute(sql`COMMIT`);

      expect(heldStart).toBe(poolStart);
      expect(await storedStart(database)).toBe(poolStart);
    } finally {
      heldClient.release();
      await heldPool.end();
    }
  });
});
