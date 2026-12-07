import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { createDb, type Database, type DbHandle } from "../../src/client.js";
import { inspected } from "../assertions.js";
import {
  type FreshDatabase,
  failureOf,
  freshDatabase,
  sqlState,
  terminateOtherSessions,
  testPassword,
  type UncaughtErrors,
  uncaughtErrors,
  waitForSleepingStatement,
} from "./helpers.js";

const POOL_ERROR_WAIT_MS = 5_000;
const POLL_MS = 50;

// pg-pool's default `max`; createDb passes none, so every pool it makes holds at most this many clients.
const DEFAULT_POOL_MAX = 10;
// More failed begins than the pool has clients: if each one kept its client, the last rounds would wait.
const BEGIN_FAILURE_ROUNDS = DEFAULT_POOL_MAX + 2;
const REUSE_RUNS = 3;
// Each awaited step here settles in milliseconds on a healthy pool, while a never-released client
// leaves it pending forever. This limit turns that into a failure in seconds that names the wait,
// instead of the 30 s testTimeout or the 60 s hookTimeout of vitest.integration.config.ts.
const SETTLE_LIMIT_MS = 5_000;
const DIVISION_BY_ZERO = "22012";
const IN_FAILED_SQL_TRANSACTION = "25P02";

let databases: FreshDatabase[] = [];
let handles: DbHandle[] = [];
let collectors: UncaughtErrors[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const collector of collectors) {
    collector.restore();
  }
  collectors = [];
  const closes = await Promise.allSettled(
    handles.map((handle) => settleWithin(handle.close(), "handle.close() in afterEach")),
  );
  handles = [];
  // DROP DATABASE ... WITH (FORCE) also ends backends a leaked client still holds, so the drop runs
  // even when a close did not settle, and only then is the close failure reported.
  await Promise.all(databases.map((created) => created.drop()));
  databases = [];
  for (const outcome of closes) {
    if (outcome.status === "rejected") {
      const reason: unknown = outcome.reason;
      throw reason;
    }
  }
});

async function database(): Promise<string> {
  const created = await freshDatabase();
  databases.push(created);
  return created.url;
}

/** A string as console prints it; anything else fully inspected, so a secret in an object shows. */
function loggedArgument(argument: unknown): string {
  return typeof argument === "string" ? argument : inspected(argument);
}

async function waitUntil(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + POOL_ERROR_WAIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(POLL_MS);
  }
}

async function settleWithin<T>(operation: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what} did not settle within ${SETTLE_LIMIT_MS} ms`)),
      SETTLE_LIMIT_MS,
    );
  });
  try {
    return await Promise.race([operation, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Removed from `handles` first, so afterEach never ends the pool a second time (pg-pool rejects it). */
async function closeWithinLimit(handle: DbHandle): Promise<void> {
  handles = handles.filter((held) => held !== handle);
  await settleWithin(handle.close(), "handle.close()");
}

async function openHandle(): Promise<DbHandle> {
  const handle = createDb(await database());
  handles.push(handle);
  return handle;
}

// Database does not declare $client, and a test-only accessor on DbHandle would widen its API.
function poolOf(handle: DbHandle): pg.Pool {
  const client: unknown = Reflect.get(handle.db, "$client");
  if (!(client instanceof pg.Pool)) {
    throw new Error("db.$client is not a pg.Pool");
  }
  return client;
}

function pidOf(rows: readonly Record<string, unknown>[]): number {
  const pid = rows[0]?.pid;
  if (typeof pid !== "number") {
    throw new Error(`pg_backend_pid() returned a value of type ${typeof pid}`);
  }
  return pid;
}

async function backendPid(executor: Pick<Database, "execute">): Promise<number> {
  const result = await executor.execute(sql`SELECT pg_backend_pid() AS pid`);
  return pidOf(result.rows);
}

class HelperClientDiscardedError extends Error {
  constructor() {
    super("poisonIdleClient discarded its client after a failed step");
    this.name = "HelperClientDiscardedError";
  }
}

/**
 * Leaves one pooled client idle inside an aborted transaction, so the next `begin` on it fails with
 * 25P02, and returns its backend pid. A plain release does it: pg-pool never looks at the status.
 */
async function poisonIdleClient(pool: pg.Pool): Promise<number> {
  const client = await pool.connect();
  let pid: number;
  try {
    const status = client.getTransactionStatus();
    if (status !== "I") {
      throw new Error(`the pool handed out a client in transaction status ${status}`);
    }
    pid = pidOf(
      (await client.query<Record<string, unknown>>("SELECT pg_backend_pid() AS pid")).rows,
    );
    await client.query("BEGIN");
    const { code } = await failureOf(client.query("SELECT 1/0"));
    if (code !== DIVISION_BY_ZERO) {
      throw new Error(`expected ${DIVISION_BY_ZERO} from SELECT 1/0, got ${code}`);
    }
  } catch (error: unknown) {
    // Ended by pg-pool instead of left checked out, so a failed step here is the test's only reason
    // line and the afterEach close does not wait on this client.
    client.release(new HelperClientDiscardedError());
    throw error;
  }
  client.release();
  return pid;
}

/** Its own class, so an identity check cannot match an error drizzle or pg made. */
class CallbackFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CallbackFailure";
  }
}

describe("createDb pool errors", () => {
  it("I8 survives a terminated idle connection and reports it to onPoolError", async () => {
    const url = await database();
    const poolErrors: Error[] = [];
    const handle = createDb(url, { onPoolError: (error) => poolErrors.push(error) });
    handles.push(handle);
    await handle.db.execute(sql`SELECT 1`);

    await terminateOtherSessions(url);
    await waitUntil(() => poolErrors.length > 0, "onPoolError");

    const result = await handle.db.execute(sql`SELECT 1 AS alive`);
    expect(result.rows).toEqual([{ alive: 1 }]);
  });

  it("I8b logs one line with the code and no connection string by default", async () => {
    const url = await database();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const handle = createDb(url);
    handles.push(handle);
    await handle.db.execute(sql`SELECT 1`);

    await terminateOtherSessions(url);
    await waitUntil(() => consoleError.mock.calls.length > 0, "the default pool error log");

    expect(consoleError).toHaveBeenCalledTimes(1);
    const logged = consoleError.mock.calls.flat().map(loggedArgument).join(" ");
    expect(logged).toContain("@academy/db: idle pool client error");
    expect(logged).toContain("57P01");
    expect(logged).not.toContain(testPassword());
    expect(logged).not.toContain(url);
  });
});

interface CheckedOutArrangement {
  url: string;
  handle: DbHandle;
  consoleError: MockInstance<typeof console.error>;
  escaped: string[];
}

/** A pool with the default logger whose one client is idle after a warm-up query. */
async function checkedOutArrangement(): Promise<CheckedOutArrangement> {
  const url = await database();
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const collector = uncaughtErrors();
  collectors.push(collector);
  const handle = createDb(url);
  handles.push(handle);
  await handle.db.execute(sql`SELECT 1`);
  return { url, handle, consoleError, escaped: collector.escaped };
}

describe("createDb checked-out client errors", () => {
  it("survives a backend termination between two statements of a transaction and logs one line with the code", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();

    const transaction = handle.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1`);
      await terminateOtherSessions(url);
      await waitUntil(
        () => consoleError.mock.calls.length > 0 || escaped.length > 0,
        "the checked-out client error",
      );
      await tx.execute(sql`SELECT 1`);
    });

    await expect(transaction).rejects.toThrow();
    expect(escaped).toEqual([]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    const call = consoleError.mock.calls[0] ?? [];
    expect(call).toHaveLength(1);
    const [line] = call;
    expect(line).toMatch(/^@academy\/db: checked-out pool client error \(57P01\): /);
    expect(line).not.toContain(testPassword());
    expect(line).not.toContain(url);
    const result = await handle.db.execute(sql`SELECT 1 AS alive`);
    expect(result.rows).toEqual([{ alive: 1 }]);
  });

  it("survives a backend termination during an active statement of a transaction and logs one line", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();
    let statementCode: string | undefined;

    const transaction = handle.db.transaction(async (tx) => {
      const statement = tx.execute(sql`SELECT pg_sleep(30)`);
      const outcome = statement.then(
        () => undefined,
        (error: unknown) => error,
      );
      await waitForSleepingStatement(url);
      await terminateOtherSessions(url);
      const failure = await outcome;
      statementCode = sqlState(failure).code;
      throw failure;
    });
    const transactionOutcome = await transaction.then(
      () => "resolved",
      () => "rejected",
    );

    expect(statementCode).toBe("57P01");
    expect(transactionOutcome).toBe("rejected");
    expect(escaped).toEqual([]);
    await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
    expect(consoleError).toHaveBeenCalledTimes(1);
    const call = consoleError.mock.calls[0] ?? [];
    expect(call).toHaveLength(1);
    const [line] = call;
    expect(line).toMatch(/^@academy\/db: checked-out pool client error \(unknown\): /);
    expect(line).not.toContain(testPassword());
    expect(line).not.toContain(url);
    const result = await handle.db.execute(sql`SELECT 1 AS alive`);
    expect(result.rows).toEqual([{ alive: 1 }]);
  });
});

describe("createDb transactions", () => {
  it("I-tx-1 keeps serving queries and closes after more begin failures than the pool's 10 clients", async () => {
    const { handle, consoleError, escaped } = await checkedOutArrangement();
    const pool = poolOf(handle);
    const callback = vi.fn(async () => undefined);

    for (let round = 1; round <= BEGIN_FAILURE_ROUNDS; round += 1) {
      await settleWithin(poisonIdleClient(pool), `poisoning a client in round ${round}`);
      const failure = await settleWithin(
        failureOf(handle.db.transaction(callback)),
        `the transaction in round ${round}`,
      );
      expect(failure.code).toBe(IN_FAILED_SQL_TRANSACTION);
    }

    expect(callback).not.toHaveBeenCalled();
    const result = await settleWithin(
      handle.db.execute(sql`SELECT 1 AS alive`),
      "a query after the failed begins",
    );
    expect(result.rows).toEqual([{ alive: 1 }]);
    expect(escaped).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
    await closeWithinLimit(handle);
  });

  it("I-tx-2 runs the next transaction on a new backend after a begin on an aborted client fails", async () => {
    const handle = await openHandle();
    const poisonedPid = await settleWithin(poisonIdleClient(poolOf(handle)), "poisoning a client");

    const failure = await settleWithin(
      failureOf(handle.db.transaction(async () => undefined)),
      "the failing transaction",
    );
    const nextPid = await settleWithin(
      handle.db.transaction((tx) => backendPid(tx)),
      "the next transaction",
    );

    expect(failure.code).toBe(IN_FAILED_SQL_TRANSACTION);
    expect(nextPid).not.toBe(poisonedPid);
    await closeWithinLimit(handle);
  });

  it("I-tx-3 discards a client whose begin failed while it still looked idle", async () => {
    const { handle, escaped } = await checkedOutArrangement();
    const pool = poolOf(handle);
    const idlePid = await backendPid(handle.db);
    const beginFailure = new Error("begin failure injected by the test");
    let hasInjected = false;
    // Registered only after backendPid, which checks out a client too. The injected rejection stands
    // for the server's FATAL: the client keeps status I and stays queryable, like in the real race.
    pool.on("acquire", (client) => {
      if (hasInjected) {
        return;
      }
      hasInjected = true;
      vi.spyOn(client, "query").mockRejectedValueOnce(beginFailure);
    });
    const callback = vi.fn(async () => undefined);

    const rejection = await settleWithin(
      handle.db.transaction(callback).then(
        () => undefined,
        (error: unknown) => error,
      ),
      "the transaction",
    );
    const nextPid = await settleWithin(
      handle.db.transaction((tx) => backendPid(tx)),
      "the next transaction",
    );

    expect(rejection).toHaveProperty("cause", beginFailure);
    expect(callback).not.toHaveBeenCalled();
    expect(nextPid).not.toBe(idlePid);
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-tx-4 rejects with the callback's own error, rolls back and reuses the backend", async () => {
    const handle = await openHandle();
    await handle.db.execute(sql`CREATE TABLE probe_rows (n integer)`);
    const pids: number[] = [];

    for (let run = 1; run <= REUSE_RUNS; run += 1) {
      const failure = new CallbackFailure(`callback failure in run ${run}`);
      const transaction = handle.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO probe_rows (n) VALUES (${run})`);
        pids.push(await backendPid(tx));
        throw failure;
      });
      await expect(settleWithin(transaction, `the transaction in run ${run}`)).rejects.toBe(
        failure,
      );
    }

    const count = await handle.db.execute(sql`SELECT count(*)::int AS n FROM probe_rows`);
    expect(count.rows).toEqual([{ n: 0 }]);
    expect(new Set(pids).size).toBe(1);
    await closeWithinLimit(handle);
  });

  it("I-tx-5 returns a committed transaction's result, keeps its writes and reuses the backend", async () => {
    const handle = await openHandle();
    await handle.db.execute(sql`CREATE TABLE probe_rows (n integer)`);

    const committedPid = await settleWithin(
      handle.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO probe_rows (n) VALUES (1)`);
        return backendPid(tx);
      }),
      "the committed transaction",
    );
    const count = await handle.db.execute(sql`SELECT count(*)::int AS n FROM probe_rows`);
    const nextPid = await settleWithin(
      handle.db.transaction((tx) => backendPid(tx)),
      "the next transaction",
    );

    expect(count.rows).toEqual([{ n: 1 }]);
    expect(nextPid).toBe(committedPid);
    await closeWithinLimit(handle);
  });

  it("I-tx-6 passes the isolation level and access mode to the transaction", async () => {
    const handle = await openHandle();

    const settings = await settleWithin(
      handle.db.transaction(
        async (tx) =>
          (
            await tx.execute(
              sql`SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only`,
            )
          ).rows,
        { isolationLevel: "serializable", accessMode: "read only" },
      ),
      "the configured transaction",
    );

    // The server default is read committed and read-write, so a dropped config shows here.
    expect(settings).toEqual([{ isolation: "serializable", read_only: "on" }]);
    await closeWithinLimit(handle);
  });

  it("I-tx-7 discards a client left inside a transaction by a failed rollback", async () => {
    const { handle, escaped } = await checkedOutArrangement();
    const pool = poolOf(handle);
    const idlePid = await backendPid(handle.db);
    let acquired: pg.PoolClient | undefined;
    pool.on("acquire", (client) => {
      acquired = client;
    });
    const rollbackFailure = new Error("rollback failure injected by the test");

    // drizzle's next statement on the client after the callback throws is its rollback, which then
    // rejects without being sent, so the client stays in status T on a live connection.
    const rejection = await settleWithin(
      handle.db
        .transaction(async () => {
          if (acquired === undefined) {
            throw new Error("no client was acquired for the transaction");
          }
          vi.spyOn(acquired, "query").mockRejectedValueOnce(rollbackFailure);
          throw new CallbackFailure("callback failure before the rollback");
        })
        .then(
          () => undefined,
          (error: unknown) => error,
        ),
      "the transaction",
    );
    const nextPid = await settleWithin(
      handle.db.transaction((tx) => backendPid(tx)),
      "the next transaction",
    );

    // The rollback error replaces the callback's; drizzle did that before this wrapper too (#387).
    expect(rejection).toHaveProperty("cause", rollbackFailure);
    expect(nextPid).not.toBe(idlePid);
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });
});
