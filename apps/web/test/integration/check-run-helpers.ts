import { createDb, type Database } from "@academy/db";
import { sql } from "drizzle-orm";
import { checkRunLockKey } from "@/lib/check-run/lock";
import type { CheckRunEvent, CheckRunRegistry } from "@/lib/check-run/registry";
import type { DbTransaction, LessonKey } from "@/lib/progress/facts";
import type { TestDatabase } from "./db";

// Bounds, not measurements. The limit is longer than the start's 2 s lock_timeout, so a poll that sees
// the waiter only after that shows as a poll timeout or a lock-timeout start-failed, not as a hang.
const LOCK_WAIT_LIMIT_MS = 5_000;
const LOCK_WAIT_POLL_MS = 20;
// Absorbs timer granularity between performance.now() and the server's lock_timeout.
export const LOWER_BOUND_MARGIN_MS = 100;
// A lock-bound test races its call against this: the 2 s lock_timeout plus 1 s for the statements
// around the wait. A bound raised to this value or more loses the race, so the limit is kept this
// tight rather than at the start test's settle limit.
export const LOCK_BOUND_UPPER_MS = 3_000;

export async function backendPid(tx: DbTransaction): Promise<number> {
  const { rows } = await tx.execute(sql`SELECT pg_backend_pid() AS pid`);
  const pid = rows[0]?.pid;
  if (typeof pid !== "number") {
    throw new Error(`pg_backend_pid() returned a ${typeof pid}, not a number`);
  }
  return pid;
}

/**
 * Polls until at least `waiterCount` backends wait on a lock the holder holds, any lock type, or
 * fails at the limit. Keyed by the holder's pid, because a pooled start does not expose its own, and
 * a holder pid is unique in the cluster, so another test's waits never satisfy it.
 */
export async function waitUntilBlockedBy(
  db: TestDatabase,
  holderPid: number,
  waiterCount = 1,
): Promise<void> {
  const deadline = Date.now() + LOCK_WAIT_LIMIT_MS;
  while (Date.now() < deadline) {
    const { rows } = await db.db.execute(
      sql`SELECT count(*)::int4 AS waiters FROM pg_stat_activity WHERE ${holderPid}::int4 = ANY (pg_blocking_pids(pid))`,
    );
    const waiters = rows[0]?.waiters;
    if (typeof waiters === "number" && waiters >= waiterCount) return;
    await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_POLL_MS));
  }
  throw new Error(
    `fewer than ${waiterCount} backends waited on holder ${holderPid} within ${LOCK_WAIT_LIMIT_MS} ms`,
  );
}

/** Terminates every backend blocked by the holder and returns how many were terminated. */
export async function terminateBlockedBy(db: TestDatabase, holderPid: number): Promise<number> {
  const { rows } = await db.db.execute(
    sql`SELECT pg_terminate_backend(pid) AS terminated FROM pg_stat_activity WHERE ${holderPid}::int4 = ANY (pg_blocking_pids(pid))`,
  );
  return rows.filter((row) => row.terminated === true).length;
}

/** Whether the lesson lock is free: tries it in a transaction of its own, which releases it again. */
export async function isLessonLockFree(db: Database, key: LessonKey): Promise<boolean> {
  const [lockClass, hash] = checkRunLockKey(key);
  const { rows } = await db.execute(
    sql`SELECT pg_try_advisory_xact_lock(${lockClass}::int4, ${hash}::int4) AS free`,
  );
  return rows[0]?.free === true;
}

export interface Holder {
  /** The holder's backend, for waitUntilBlockedBy. */
  readonly pid: number;
  /** Commits the holder's transaction and closes its handle; a later call waits for the same end. */
  release(): Promise<void>;
}

/**
 * Runs the statements in a transaction on a handle of its own and keeps it open, with every lock
 * they took, until `release()`. The statements are constant text per kind of hold, so no test value
 * reaches SQL text. Rejects, with the handle closed, when a statement fails.
 */
export async function holdLock(db: TestDatabase, statements: readonly string[]): Promise<Holder> {
  const handle = createDb(db.url);
  let open: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    open = resolve;
  });
  let signalHeld: (pid: number) => void = () => undefined;
  const held = new Promise<number>((resolve) => {
    signalHeld = resolve;
  });
  const holding = handle.db.transaction(async (tx) => {
    const pid = await backendPid(tx);
    for (const statement of statements) await tx.execute(statement);
    signalHeld(pid);
    await released;
  });
  // A holder that ended before it held resolves the race with undefined; a failed one rejects it.
  const pid = await Promise.race([held, holding.then(() => undefined)]).catch(
    async (error: unknown) => {
      await handle.close();
      throw error;
    },
  );
  if (pid === undefined) {
    await handle.close();
    throw new Error("the lock holder ended before it held its locks");
  }
  let ended: Promise<void> | undefined;
  return {
    pid,
    release: () => {
      open();
      ended ??= holding.finally(() => handle.close());
      return ended;
    },
  };
}

/** Subscribes to the attempt's live entry and returns the array every later event is pushed to. */
export function collectEvents(registry: CheckRunRegistry, attemptId: string): CheckRunEvent[] {
  const events: CheckRunEvent[] = [];
  const unsubscribe = registry.subscribe(attemptId, (event) => {
    events.push(event);
  });
  // A setup bug; the message names no id, because the attempt id is one of the test's secrets.
  if (unsubscribe === null) throw new Error("no live entry for the attempt");
  return events;
}

// Failure injection without mocking the writer. Every statement is constant text keyed by the kind,
// so no test value reaches DDL. The raising functions put the whole row into the error's detail, as
// Postgres's own "Failing row contains" does, so a classified error carries the test's secrets.
// Kinds on one table share the trigger name and the raising kinds but finish-commit-fails-once share
// the function, so a second kind that shares either fails at CREATE; a test installs one kind at a
// time.
export type InjectedTrigger =
  | "result-commit-fails"
  | "result-message-refused"
  | "finish-commit-fails"
  | "finish-commit-fails-once"
  | "finish-update-skipped";

interface InjectedTriggerDdl {
  table: string;
  functionName: string;
  createFunction: string;
  createTrigger: string;
  createSequence?: string;
}

const CREATE_FAILURE_FUNCTION = `CREATE FUNCTION test_injected_failure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'injected' USING DETAIL = row_to_json(NEW)::text;
END $$`;

// A sequence advance survives the rollback of its transaction, so only the first COMMIT fails.
const CREATE_FAILURE_ONCE_FUNCTION = `CREATE FUNCTION test_injected_failure_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF nextval('test_injected_once') = 1 THEN
    RAISE EXCEPTION 'injected' USING DETAIL = row_to_json(NEW)::text;
  END IF;
  RETURN NULL;
END $$`;

const CREATE_SKIP_FUNCTION = `CREATE FUNCTION test_injected_skip() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RETURN NULL;
END $$`;

const INJECTED_TRIGGERS: Readonly<Record<InjectedTrigger, InjectedTriggerDdl>> = {
  // Deferred to the COMMIT: the insert and applyLessonOutcome succeed, then the COMMIT fails.
  "result-commit-fails": {
    table: "check_results",
    functionName: "test_injected_failure",
    createFunction: CREATE_FAILURE_FUNCTION,
    createTrigger: `CREATE CONSTRAINT TRIGGER test_injected AFTER INSERT ON check_results
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_injected_failure()`,
  },
  // Refuses the insert as a statement while it carries a message; the retry without one passes.
  "result-message-refused": {
    table: "check_results",
    functionName: "test_injected_failure",
    createFunction: CREATE_FAILURE_FUNCTION,
    createTrigger: `CREATE TRIGGER test_injected BEFORE INSERT ON check_results
  FOR EACH ROW WHEN (NEW.message IS NOT NULL) EXECUTE FUNCTION test_injected_failure()`,
  },
  // Deferred to the COMMIT: the guarded UPDATE and applyLessonOutcome succeed, then the COMMIT fails.
  "finish-commit-fails": {
    table: "attempts",
    functionName: "test_injected_failure",
    createFunction: CREATE_FAILURE_FUNCTION,
    createTrigger: `CREATE CONSTRAINT TRIGGER test_injected AFTER UPDATE ON attempts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_injected_failure()`,
  },
  // As finish-commit-fails for the first COMMIT that updates an attempt; later ones pass.
  "finish-commit-fails-once": {
    table: "attempts",
    functionName: "test_injected_failure_once",
    createSequence: "CREATE SEQUENCE test_injected_once",
    createFunction: CREATE_FAILURE_ONCE_FUNCTION,
    createTrigger: `CREATE CONSTRAINT TRIGGER test_injected AFTER UPDATE ON attempts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_injected_failure_once()`,
  },
  // A BEFORE trigger returning NULL skips the row: the UPDATE matches none and the row stays running.
  "finish-update-skipped": {
    table: "attempts",
    functionName: "test_injected_skip",
    createFunction: CREATE_SKIP_FUNCTION,
    createTrigger: `CREATE TRIGGER test_injected BEFORE UPDATE ON attempts
  FOR EACH ROW EXECUTE FUNCTION test_injected_skip()`,
  },
};

type Settled = { isRejected: false } | { isRejected: true; error: unknown };

async function settle(work: () => Promise<void>): Promise<Settled> {
  try {
    await work();
    return { isRejected: false };
  } catch (error: unknown) {
    return { isRejected: true, error };
  }
}

async function removeTrigger(db: TestDatabase, ddl: InjectedTriggerDdl): Promise<void> {
  // The trigger first: dropping a function while a trigger uses it fails (2BP01).
  await db.db.execute(`DROP TRIGGER IF EXISTS test_injected ON ${ddl.table}`);
  await db.db.execute(`DROP FUNCTION IF EXISTS ${ddl.functionName}()`);
  if (ddl.createSequence !== undefined) {
    await db.db.execute("DROP SEQUENCE IF EXISTS test_injected_once");
  }
}

/**
 * Installs the trigger, runs `body` and removes the trigger again. A failed body keeps its own error,
 * so the report shows the assertion diff rather than the cleanup: the remover's error alone only when
 * the body passed, both in an AggregateError (body first) when both failed.
 */
export async function withInjectedTrigger(
  db: TestDatabase,
  kind: InjectedTrigger,
  body: () => Promise<void>,
): Promise<void> {
  const ddl = INJECTED_TRIGGERS[kind];
  if (ddl.createSequence !== undefined) await db.db.execute(ddl.createSequence);
  await db.db.execute(ddl.createFunction);
  await db.db.execute(ddl.createTrigger);
  const ran = await settle(body);
  const removed = await settle(() => removeTrigger(db, ddl));
  if (ran.isRejected && removed.isRejected) {
    throw new AggregateError(
      [ran.error, removed.error],
      "test body failed and its trigger remover failed too",
    );
  }
  if (ran.isRejected) throw ran.error;
  if (removed.isRejected) throw removed.error;
}
