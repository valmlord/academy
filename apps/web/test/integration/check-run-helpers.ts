import { sql } from "drizzle-orm";
import type { DbTransaction } from "@/lib/progress/facts";
import type { TestDatabase } from "./db";

// Bounds, not measurements. The limit is longer than the start's 2 s lock_timeout, so a poll that sees
// the waiter only after that shows as a poll timeout or a lock-timeout start-failed, not as a hang.
const LOCK_WAIT_LIMIT_MS = 5_000;
const LOCK_WAIT_POLL_MS = 20;

export async function backendPid(tx: DbTransaction): Promise<number> {
  const { rows } = await tx.execute(sql`SELECT pg_backend_pid() AS pid`);
  const pid = rows[0]?.pid;
  if (typeof pid !== "number") {
    throw new Error(`pg_backend_pid() returned a ${typeof pid}, not a number`);
  }
  return pid;
}

/**
 * Polls until some backend waits on a lock the holder holds, any lock type, or fails at the limit.
 * Keyed by the holder's pid, because a pooled start does not expose its own, and a holder pid is
 * unique in the cluster, so another test's waits never satisfy it.
 */
export async function waitUntilBlockedBy(db: TestDatabase, holderPid: number): Promise<void> {
  const deadline = Date.now() + LOCK_WAIT_LIMIT_MS;
  while (Date.now() < deadline) {
    const { rows } = await db.db.execute(
      sql`SELECT 1 FROM pg_stat_activity WHERE ${holderPid}::int4 = ANY (pg_blocking_pids(pid))`,
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_POLL_MS));
  }
  throw new Error(`no backend waited on holder ${holderPid} within ${LOCK_WAIT_LIMIT_MS} ms`);
}
