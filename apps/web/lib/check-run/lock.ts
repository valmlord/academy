import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { DbTransaction, LessonKey } from "../progress/facts";

// The lesson lock of a check run: a transaction-level advisory lock per (user, course, lesson). The
// start takes it before it reads the running attempt, and restart and reset take the same lock
// through lockCheckRunLesson (lib/workspace/maintenance.ts), so the key must stay identical for both.
//
// The two-int form, because the migration lock (MIGRATION_LOCK_KEY in packages/db/src/migrate.ts)
// uses the single-bigint form, and Postgres keeps the two key spaces apart: no hash value can
// collide with it. The hash is SHA-256 over the UTF-8 bytes of the three ids joined with U+0000, a
// character a Postgres text value cannot hold, so ("ab", "c") and ("a", "bc") hash different inputs.
// Its first four bytes are read as a signed integer, because the int4 cast refuses a value above
// 2^31-1. A collision between two lessons only serialises their starts for one short transaction.

/** Names the key space of check runs in the two-int form; any fixed int4 would do ("chkr" in ASCII). */
export const CHECK_RUN_LOCK_CLASS = 0x63686b72;

/**
 * Every holder of the lock is a short DB-only transaction. One that hangs would otherwise park
 * every start of the lesson on a pool connection: for up to 10 s when it is idle (createDb's
 * idle-in-transaction timeout), and, when its statement does not end, until the waiting statement
 * gives up after createDb's query timeout (20 s) and its rollback after the same again. The same
 * 2 s bound as the startup recompute's row lock (STARTUP_ROW_LOCK_TIMEOUT_MS), for the same kind
 * of holder.
 */
export const START_LOCK_TIMEOUT_MS = 2000;

const KEY_SEPARATOR = "\u0000";

export function checkRunLockKey(key: LessonKey): readonly [number, number] {
  const joined = [key.userId, key.courseId, key.lessonId].join(KEY_SEPARATOR);
  const digest = createHash("sha256").update(joined, "utf8").digest();
  return [CHECK_RUN_LOCK_CLASS, digest.readInt32BE(0)];
}

/**
 * Takes the lesson lock in the caller's transaction and opens none; the caller's commit or rollback
 * releases it. The lock_timeout it sets stays in force for every later statement of that
 * transaction, not only for the lock.
 */
export async function lockCheckRunLesson(tx: DbTransaction, key: LessonKey): Promise<void> {
  const [lockClass, hash] = checkRunLockKey(key);
  // SET takes no bind parameter; set_config with is_local true is SET LOCAL.
  await tx.execute(sql`SELECT set_config('lock_timeout', ${`${START_LOCK_TIMEOUT_MS}ms`}, true)`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockClass}::int4, ${hash}::int4)`);
}
