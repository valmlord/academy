import { accountDeletions, type Database, users } from "@academy/db";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";

// The statements on `account_deletions` (ADR-0007 item 6 as amended by #78). Each rejects with the driver's error;
// callers log it through describeDbError only (ADR-0008 item 11). Ages are compared on the database clock, never
// web's.

/** The record write answered no `started_at` text, which an INSERT ... RETURNING of one row cannot do. */
export class AccountDeletionStartUnreadError extends Error {
  override name = "AccountDeletionStartUnreadError";
}

/**
 * Records that the user's deletion has started and returns the stored `started_at` as text: this deletion's own start
 * token. Text, not a Date: a Date keeps milliseconds and timestamptz keeps microseconds, so a Date round trip would
 * make the refusal's equality miss. The text carries its UTC offset, so `::timestamptz` reads it back exactly under
 * the server's default ISO DateStyle. GREATEST, because a write that web gave up on may be applied later with an
 * older now(), and must not move the start of a later deletion back.
 */
export async function recordAccountDeletionStart(db: Database, userId: string): Promise<string> {
  const rows = await db
    .insert(accountDeletions)
    .values({ userId })
    .onConflictDoUpdate({
      target: accountDeletions.userId,
      set: { startedAt: sql`GREATEST(${accountDeletions.startedAt}, now())` },
    })
    .returning({ startedAt: sql<unknown>`${accountDeletions.startedAt}::text` });
  const startedAt = rows[0]?.startedAt;
  if (typeof startedAt !== "string") {
    throw new AccountDeletionStartUnreadError(
      "the account deletion record write returned no start",
    );
  }
  return startedAt;
}

/** Drops the record of a refused deletion, only while the user row exists and the record carries its start. */
export async function dropAccountDeletionOfExistingUser(
  db: Database,
  userId: string,
  startedAt: string,
): Promise<void> {
  await db
    .delete(accountDeletions)
    .where(
      and(
        eq(accountDeletions.userId, userId),
        sql`${accountDeletions.startedAt} = ${startedAt}::timestamptz`,
        sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${userId})`,
      ),
    );
}

export async function isAccountDeletionStarted(db: Database, userId: string): Promise<boolean> {
  const rows = await db
    .select({ one: sql`1` })
    .from(accountDeletions)
    .where(eq(accountDeletions.userId, userId))
    .limit(1);
  return rows.length > 0;
}

/** The record is at least `minAgeMs` old on the database clock; the age is a bound parameter. */
function isStartedAtLeast(minAgeMs: number): SQL {
  return sql`${accountDeletions.startedAt} <= now() - make_interval(secs => ${minAgeMs / 1000}::double precision)`;
}

/** Drops every record at least `minAgeMs` old whose user row still exists; answers how many went. */
export async function dropAccountDeletionsOfExistingUsers(
  db: Database,
  minAgeMs: number,
): Promise<number> {
  const dropped = await db
    .delete(accountDeletions)
    .where(
      and(
        isStartedAtLeast(minAgeMs),
        sql`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${accountDeletions.userId})`,
      ),
    )
    .returning({ userId: accountDeletions.userId });
  return dropped.length;
}

/** The user ids of records at least `minAgeMs` old whose user row is gone, oldest start first. */
export async function selectAccountDeletionsOfDeletedUsers(
  db: Database,
  minAgeMs: number,
): Promise<string[]> {
  const rows = await db
    .select({ userId: accountDeletions.userId })
    .from(accountDeletions)
    .where(
      and(
        isStartedAtLeast(minAgeMs),
        sql`NOT EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${accountDeletions.userId})`,
      ),
    )
    .orderBy(asc(accountDeletions.startedAt));
  return rows.map((row) => row.userId);
}

export async function dropAccountDeletion(db: Database, userId: string): Promise<void> {
  await db.delete(accountDeletions).where(eq(accountDeletions.userId, userId));
}
