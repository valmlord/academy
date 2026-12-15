import { connect, createServer, type Server, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { type CreateDbOptions, createDb, type Database, type DbHandle } from "../../src/client.js";
import {
  PoolClientTimeoutError,
  QueryTimeoutError,
  StatementConnectionLostError,
  TransactionConnectionLostError,
} from "../../src/errors.js";
import { causeCodes, inspected } from "../assertions.js";
import {
  type FreshDatabase,
  failureOf,
  freshDatabase,
  openClient,
  queryRows,
  sqlState,
  terminateOtherSessions,
  testPassword,
  type UncaughtErrors,
  uncaughtErrors,
  waitForLockWait,
  waitForSleepingStatement,
} from "./helpers.js";

const POOL_ERROR_WAIT_MS = 5_000;
const POLL_MS = 50;

// pg-pool's default `max`; createDb passes none, so every pool it makes holds at most this many clients.
const DEFAULT_POOL_MAX = 10;
// More failed begins than the pool has clients: if each one kept its client, the last rounds would wait.
const BEGIN_FAILURE_ROUNDS = DEFAULT_POOL_MAX + 2;
const REUSE_RUNS = 3;
// Each awaited step here settles in milliseconds on a healthy pool. A never-released client leaves
// handle.close() pending forever, and once every client of the pool is held, a checkout waits for
// the pool's connection timeout (5 s unless the test passes connectionTimeoutMs) before it rejects.
// This limit turns such a wait into a failure in seconds that names the wait, instead of the 30 s
// testTimeout or the 60 s hookTimeout of vitest.integration.config.ts.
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
async function checkedOutArrangement(
  options: CreateDbOptions = {},
): Promise<CheckedOutArrangement> {
  const url = await database();
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const collector = uncaughtErrors();
  collectors.push(collector);
  const handle = createDb(url, options);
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

    // The rollback error replaces the callback's (drizzle does that), and on a live connection the
    // override passes it on as is.
    expect(rejection).toHaveProperty("cause", rollbackFailure);
    expect(nextPid).not.toBe(idlePid);
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });
});

// The server ends a session idle inside a transaction this long with 25P03. Far above the gap
// between two statements here (POLL_MS at most, plus a round trip), and far below SETTLE_LIMIT_MS,
// so a holder the server does not end fails the test on that limit.
const IDLE_IN_TRANSACTION_TEST_MS = 1_000;

function capturedClient(pool: pg.Pool): () => pg.PoolClient {
  let last: pg.PoolClient | undefined;
  pool.on("acquire", (client) => {
    last = client;
  });
  return () => {
    if (last === undefined) {
      throw new Error("no client was acquired");
    }
    return last;
  };
}

async function terminateBackend(url: string, pid: number): Promise<void> {
  await queryRows(url, "SELECT pg_terminate_backend($1)", [pid]);
}

function expectConnectionLost(rejection: unknown, url: string): void {
  expect(rejection).toBeInstanceOf(TransactionConnectionLostError);
  expect(rejection).toHaveProperty("code", "08006");
  expect(rejection).toHaveProperty("cause.query", "rollback");
  const text = inspected(rejection);
  expect(text).not.toContain(testPassword());
  expect(text).not.toContain(url);
}

function rejectionOf(transaction: Promise<unknown>, what: string): Promise<unknown> {
  return settleWithin(
    transaction.then(
      () => undefined,
      (error: unknown) => error,
    ),
    what,
  );
}

interface LostConnectionRow {
  case: string;
  options: CreateDbOptions;
  trigger: (url: string, client: pg.PoolClient) => Promise<void>;
  line: RegExp;
}

describe("createDb lost connections", () => {
  it("I-lost-1 rejects with TransactionConnectionLostError when the backend is terminated during an active statement", async () => {
    const { url, handle, escaped } = await checkedOutArrangement();
    let statementCode: string | undefined;

    const rejection = await rejectionOf(
      handle.db.transaction(async (tx) => {
        const outcome = tx.execute(sql`SELECT pg_sleep(30)`).then(
          () => undefined,
          (error: unknown) => error,
        );
        await waitForSleepingStatement(url);
        await terminateOtherSessions(url);
        const failure = await outcome;
        statementCode = sqlState(failure).code;
        throw failure;
      }),
      "the transaction",
    );

    expect(statementCode).toBe("57P01");
    expectConnectionLost(rejection, url);
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it.each<LostConnectionRow>([
    {
      case: "terminated",
      options: {},
      trigger: (url: string, _client: pg.PoolClient) => terminateOtherSessions(url),
      line: /\(57P01\): /,
    },
    {
      case: "idle-in-transaction timeout",
      options: { idleInTransactionTimeoutMs: IDLE_IN_TRANSACTION_TEST_MS },
      trigger: async (_url: string, _client: pg.PoolClient) => undefined,
      line: /\(25P03\): /,
    },
    {
      case: "socket destroyed",
      options: {},
      trigger: async (_url: string, client: pg.PoolClient) => {
        client.connection.stream.destroy();
      },
      line: /\(unknown\): /,
    },
  ])(
    "I-lost-2 rejects with TransactionConnectionLostError when the connection is lost between two statements ($case)",
    async (row) => {
      const { url, handle, consoleError, escaped } = await checkedOutArrangement(row.options);
      const acquired = capturedClient(poolOf(handle));

      const rejection = await rejectionOf(
        handle.db.transaction(async (tx) => {
          await tx.execute(sql`SELECT 1`);
          await row.trigger(url, acquired());
          await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
          await tx.execute(sql`SELECT 2`);
        }),
        "the transaction",
      );

      expectConnectionLost(rejection, url);
      const [line] = consoleError.mock.calls[0] ?? [];
      expect(line).toMatch(/^@academy\/db: checked-out pool client error /);
      expect(line).toMatch(row.line);
      expect(escaped).toEqual([]);
      await closeWithinLimit(handle);
    },
  );

  it("I-lost-3 rejects with TransactionConnectionLostError when the connection is lost after the callback resolved", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();
    let hasCallbackResolved = false;

    const rejection = await rejectionOf(
      handle.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1`);
        await terminateOtherSessions(url);
        await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
        hasCallbackResolved = true;
      }),
      "the transaction",
    );

    expect(hasCallbackResolved).toBe(true);
    expectConnectionLost(rejection, url);
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-lost-4 keeps a healthy commit's own error after a warning notice that claims 57P02", async () => {
    const { handle, consoleError, escaped } = await checkedOutArrangement();
    const acquired = capturedClient(poolOf(handle));
    await handle.db.execute(
      sql`CREATE TABLE probe_deferred (k integer UNIQUE DEFERRABLE INITIALLY DEFERRED)`,
    );
    const noticeCodes: (string | undefined)[] = [];

    const transaction = handle.db.transaction(async (tx) => {
      acquired().on("notice", (notice) => noticeCodes.push(notice.code));
      await tx.execute(
        sql`DO $$ BEGIN RAISE WARNING 'notice raised by the test' USING ERRCODE = '57P02'; END $$`,
      );
      // Accepted here: the unique check is deferred to the COMMIT.
      await tx.execute(sql`INSERT INTO probe_deferred (k) VALUES (1), (1)`);
    });

    const rejection = await rejectionOf(transaction, "the transaction");
    // The 25P01 is drizzle's rollback after the failed COMMIT (no transaction in progress).
    expect(noticeCodes).toEqual(["57P02", "25P01"]);
    expect(rejection).not.toBeInstanceOf(TransactionConnectionLostError);
    expect(rejection).toHaveProperty("query", "commit");
    expect(sqlState(rejection).code).toBe("23505");
    expect(consoleError).not.toHaveBeenCalled();
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-lost-5 keeps the commit error of a concurrent healthy transaction while another one loses its connection", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();
    await handle.db.execute(
      sql`CREATE TABLE probe_deferred (k integer UNIQUE DEFERRABLE INITIALLY DEFERRED)`,
    );
    let openT1Gate: () => void = () => undefined;
    const t1Gate = new Promise<void>((resolve) => {
      openT1Gate = resolve;
    });
    let confirmT1Inside: () => void = () => undefined;
    const t1Inside = new Promise<void>((resolve) => {
      confirmT1Inside = resolve;
    });

    const t1 = handle.db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO probe_deferred (k) VALUES (1), (1)`);
      confirmT1Inside();
      await t1Gate;
    });
    const t1Outcome = t1.then(
      () => undefined,
      (error: unknown) => error,
    );
    await settleWithin(t1Inside, "T1 inside its callback");
    const t2Rejection = await rejectionOf(
      handle.db.transaction(async (tx) => {
        const pid = await backendPid(tx);
        await terminateBackend(url, pid);
        await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
        await tx.execute(sql`SELECT 1`);
      }),
      "T2",
    );
    openT1Gate();
    const t1Rejection = await settleWithin(t1Outcome, "T1");

    expectConnectionLost(t2Rejection, url);
    expect(t1Rejection).not.toBeInstanceOf(TransactionConnectionLostError);
    expect(sqlState(t1Rejection).code).toBe("23505");
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-lost-6 leaves no error listener behind on a client that serves many transactions", async () => {
    const { handle } = await checkedOutArrangement();
    const acquired = capturedClient(poolOf(handle));
    const pids: number[] = [];
    const counts: number[] = [];

    for (let run = 1; run <= REUSE_RUNS; run += 1) {
      await settleWithin(
        handle.db.transaction(async (tx) => {
          pids.push(await backendPid(tx));
          counts.push(acquired().listenerCount("error"));
        }),
        `the transaction in run ${run}`,
      );
    }

    expect(new Set(pids).size).toBe(1);
    expect(counts).toEqual(counts.map(() => counts[0]));
    await closeWithinLimit(handle);
  });

  it("I-lost-7 keeps the callback's own coded error when the client reports an error event in the same transaction", async () => {
    const { handle, consoleError, escaped } = await checkedOutArrangement();
    const acquired = capturedClient(poolOf(handle));
    await handle.db.execute(sql`CREATE TABLE probe_keys (k integer PRIMARY KEY)`);
    await handle.db.execute(sql`INSERT INTO probe_keys (k) VALUES (1)`);
    let failure: unknown;

    const transaction = handle.db.transaction(async (tx) => {
      failure = await tx.execute(sql`INSERT INTO probe_keys (k) VALUES (1)`).then(
        () => undefined,
        (error: unknown) => error,
      );
      // Stands in for a FATAL that lands right after a successful rollback: the override sees
      // the same two inputs (flag set, the callback's own rejection), and an emitted event leaves
      // the connection queryable, so the rollback still succeeds.
      acquired().emit("error", new Error("error event raised by the test"));
      throw failure;
    });

    const rejection = await rejectionOf(transaction, "the transaction");
    expect(rejection).toBe(failure);
    expect(sqlState(rejection).code).toBe("23505");
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[0]).toMatch(
      /^@academy\/db: checked-out pool client error \(unknown\): /,
    );
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });
});

/**
 * Waits, inside the transaction `tx`, until another session waits for a lock it holds. Each poll is
 * a statement of `tx`, so its idle time starts again after the last one.
 */
async function waitForBlockedSession(tx: Pick<Database, "execute">): Promise<void> {
  const deadline = Date.now() + SETTLE_LIMIT_MS;
  while (Date.now() < deadline) {
    // Not pg_stat_activity: Postgres keeps one snapshot of it for the whole transaction.
    const { rows } = await tx.execute(
      sql`SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY (pg_blocking_pids(pid))`,
    );
    if (rows.length > 0) {
      return;
    }
    await sleep(POLL_MS);
  }
  throw new Error(`no session waited for this transaction within ${SETTLE_LIMIT_MS} ms`);
}

describe("createDb idle-in-transaction timeout", () => {
  it("I-idle-1 opens sessions with a 10 s bound when no option is given", async () => {
    const handle = await openHandle();

    const shown = await handle.db.execute(sql`SHOW idle_in_transaction_session_timeout`);

    expect(shown.rows).toEqual([{ idle_in_transaction_session_timeout: "10s" }]);
  });

  it("I-idle-2 ends a transaction that holds a row lock and stalls, so the writer waiting for the row gets it", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement({
      idleInTransactionTimeoutMs: IDLE_IN_TRANSACTION_TEST_MS,
    });
    const writer = createDb(url);
    handles.push(writer);
    await writer.db.execute(sql`CREATE TABLE probe_rows (id integer PRIMARY KEY, n integer)`);
    await writer.db.execute(sql`INSERT INTO probe_rows (id, n) VALUES (1, 0)`);
    let signalLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    let endStall: () => void = () => undefined;
    const stall = new Promise<void>((resolve) => {
      endStall = resolve;
    });
    let hasSeenWriterWait = false;

    const holderOutcome = handle.db
      .transaction(async (tx) => {
        await tx.execute(sql`UPDATE probe_rows SET n = n + 1 WHERE id = 1`);
        signalLocked();
        await waitForBlockedSession(tx);
        hasSeenWriterWait = true;
        await stall;
      })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    try {
      await settleWithin(Promise.race([locked, holderOutcome]), "the holder taking the row lock");
      const written = await settleWithin(
        writer.db.execute(sql`UPDATE probe_rows SET n = n + 10 WHERE id = 1 RETURNING n`),
        "the writer behind the stalled holder",
      );
      // The FATAL is read before the callback goes on, so its COMMIT always meets a lost
      // connection.
      await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
      endStall();
      const rejection = await settleWithin(holderOutcome, "the stalled transaction");

      expect(hasSeenWriterWait).toBe(true);
      // 11 would mean the ended holder's own write was applied.
      expect(written.rows).toEqual([{ n: 10 }]);
      expectConnectionLost(rejection, url);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError.mock.calls[0]?.[0]).toMatch(/\(25P03\): /);
      expect(escaped).toEqual([]);
      await closeWithinLimit(handle);
    } finally {
      // Lets the callback settle when a step above failed; a checked-out client would block
      // close().
      endStall();
      await holderOutcome;
    }
  });

  it("I-idle-3 does not end a transaction whose statement waits for a lock longer than the bound", async () => {
    const { url, handle } = await checkedOutArrangement({
      idleInTransactionTimeoutMs: IDLE_IN_TRANSACTION_TEST_MS,
    });
    await handle.db.execute(sql`CREATE TABLE probe_rows (id integer PRIMARY KEY, n integer)`);
    await handle.db.execute(sql`INSERT INTO probe_rows (id, n) VALUES (1, 0)`);
    const holder = await openClient(url);
    try {
      await holder.query("BEGIN");
      await holder.query("UPDATE probe_rows SET n = n + 1 WHERE id = 1");
      const outcome = handle.db
        .transaction(
          async (tx) =>
            (await tx.execute(sql`UPDATE probe_rows SET n = n + 10 WHERE id = 1 RETURNING n`)).rows,
        )
        .catch((error: unknown) => error);
      await waitForLockWait(url);

      await sleep(2 * IDLE_IN_TRANSACTION_TEST_MS);
      await holder.query("COMMIT");

      expect(await settleWithin(outcome, "the waiting transaction")).toEqual([{ n: 11 }]);
    } finally {
      await holder.end();
    }
    await closeWithinLimit(handle);
  });
});

// The text drizzle puts in DrizzleQueryError's `query`, so the rejection is shown to be this one's.
const SLEEPING_STATEMENT = "SELECT pg_sleep(30)";
const UNIQUE_VIOLATION = "23505";

function causeOf(rejection: unknown): unknown {
  return typeof rejection === "object" && rejection !== null && "cause" in rejection
    ? rejection.cause
    : undefined;
}

function expectStatementConnectionLost(rejection: unknown, emitted: unknown, url: string): void {
  expect(rejection).toHaveProperty("query", SLEEPING_STATEMENT);
  // classifyFailure takes the first code in the chain, so drizzle's level must carry none.
  expect(rejection).not.toHaveProperty("code");
  const cause = causeOf(rejection);
  expect(cause).toBeInstanceOf(StatementConnectionLostError);
  expect(cause).toHaveProperty("code", "08006");
  expect(causeOf(cause)).toBe(emitted);
  const text = inspected(rejection);
  expect(text).not.toContain(testPassword());
  expect(text).not.toContain(url);
}

describe("createDb lost statements outside a transaction", () => {
  it.each([
    {
      case: "socket destroyed",
      trigger: (client: pg.PoolClient) => {
        client.connection.stream.destroy();
      },
      line: /\(unknown\): /,
    },
    {
      case: "coded socket error",
      trigger: (client: pg.PoolClient) => {
        client.emit("error", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }));
      },
      line: /\(ECONNRESET\): /,
    },
  ])(
    "I-stmt-1 rejects with StatementConnectionLostError under drizzle's error when the client emits an error event during the statement ($case)",
    async (row) => {
      const { url, handle, consoleError, escaped } = await checkedOutArrangement();
      const acquired = capturedClient(poolOf(handle));
      const statement = rejectionOf(
        handle.db.execute(sql.raw(SLEEPING_STATEMENT)),
        "the statement",
      );
      await waitForSleepingStatement(url);
      let emitted: unknown;
      acquired().once("error", (error) => {
        emitted = error;
      });

      row.trigger(acquired());
      const rejection = await statement;

      expect(emitted).toBeInstanceOf(Error);
      expectStatementConnectionLost(rejection, emitted, url);
      expect(consoleError).toHaveBeenCalledTimes(1);
      const [line] = consoleError.mock.calls[0] ?? [];
      expect(line).toMatch(/^@academy\/db: checked-out pool client error /);
      expect(line).toMatch(row.line);
      const next = await settleWithin(
        handle.db.execute(sql`SELECT 1 AS alive`),
        "the next statement",
      );
      expect(next.rows).toEqual([{ alive: 1 }]);
      expect(escaped).toEqual([]);
      await closeWithinLimit(handle);
    },
  );

  it("I-stmt-2 keeps the server's 57P01 when the backend of a statement is terminated during it", async () => {
    const { url, handle, escaped } = await checkedOutArrangement();
    const statement = rejectionOf(handle.db.execute(sql.raw(SLEEPING_STATEMENT)), "the statement");
    await waitForSleepingStatement(url);

    await terminateOtherSessions(url);
    const rejection = await statement;

    expect(causeOf(rejection)).not.toBeInstanceOf(StatementConnectionLostError);
    expect(sqlState(rejection).code).toBe("57P01");
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-stmt-3 keeps the 23505 of a statement that fails after another client of the pool lost its connection", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();
    await handle.db.execute(sql`CREATE TABLE probe_keys (k integer PRIMARY KEY)`);
    const holder = await openClient(url);
    try {
      await holder.query("BEGIN");
      await holder.query("INSERT INTO probe_keys (k) VALUES (1)");
      const acquired = capturedClient(poolOf(handle));
      const lost = rejectionOf(
        handle.db.execute(sql.raw(SLEEPING_STATEMENT)),
        "the lost statement",
      );
      await waitForSleepingStatement(url);
      const lostClient = acquired();
      // Waits on the holder's uncommitted row, so it fails only after the other client's event.
      const healthy = rejectionOf(
        handle.db.execute(sql`INSERT INTO probe_keys (k) VALUES (1)`),
        "the healthy statement",
      );
      await waitForLockWait(url);

      lostClient.connection.stream.destroy();
      const lostRejection = await lost;
      await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
      await holder.query("COMMIT");
      const healthyRejection = await healthy;

      expect(causeOf(lostRejection)).toBeInstanceOf(StatementConnectionLostError);
      expect(causeOf(healthyRejection)).not.toBeInstanceOf(StatementConnectionLostError);
      expect(sqlState(healthyRejection).code).toBe(UNIQUE_VIOLATION);
    } finally {
      await holder.end();
    }
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-stmt-4 keeps the 22012 of a statement that fails on a live connection", async () => {
    const { handle, consoleError, escaped } = await checkedOutArrangement();

    const rejection = await rejectionOf(handle.db.execute(sql`SELECT 1/0`), "the statement");

    expect(causeOf(rejection)).not.toBeInstanceOf(StatementConnectionLostError);
    expect(sqlState(rejection).code).toBe(DIVISION_BY_ZERO);
    expect(consoleError).not.toHaveBeenCalled();
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-stmt-5 leaves pg-pool's callback form of query working and returning undefined", async () => {
    const { handle } = await checkedOutArrangement();
    let returned: unknown = "not called";

    const rows = await settleWithin(
      new Promise<unknown>((resolve, reject) => {
        returned = poolOf(handle).query("SELECT 1 AS alive", (error, result) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(result.rows);
        });
      }),
      "the callback",
    );

    expect(returned).toBeUndefined();
    expect(rows).toEqual([{ alive: 1 }]);
    await closeWithinLimit(handle);
  });
});

// Far above the 7-24 ms a connection here took to open (measured for #393), so filling the pool
// never meets it, and far below SETTLE_LIMIT_MS, so a waiter that it does not reject fails on
// that limit.
const CHECKOUT_TIMEOUT_TEST_MS = 1_000;
// pg-pool 3.14.0's texts for a waiter it gave up on and a connect it gave up on (index.js:224,
// :276), the texts withTimeoutCode in client.ts matches.
const PG_POOL_QUEUE_TIMEOUT_MESSAGE = "timeout exceeded when trying to connect";
const PG_POOL_CONNECT_TIMEOUT_MESSAGE = "Connection terminated due to connection timeout";
// pg 8.23.1's text for a statement it gave up on (client.js:707), the text client.ts matches.
const PG_QUERY_READ_TIMEOUT_MESSAGE = "Query read timeout";
const RAISED_EXCEPTION = "P0001";

interface FullPoolArrangement extends CheckedOutArrangement {
  pool: pg.Pool;
  held: pg.PoolClient[];
}

/**
 * A pool with the default logger and the test's short bound, whose `max` clients the test has all
 * checked out. On a failed checkout it releases the clients it got, so the afterEach close does not
 * wait on them.
 */
async function fullPoolArrangement(): Promise<FullPoolArrangement> {
  const url = await database();
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const collector = uncaughtErrors();
  collectors.push(collector);
  const handle = createDb(url, { connectionTimeoutMs: CHECKOUT_TIMEOUT_TEST_MS });
  handles.push(handle);
  const pool = poolOf(handle);
  const checkouts = await settleWithin(
    Promise.allSettled(Array.from({ length: DEFAULT_POOL_MAX }, () => pool.connect())),
    "checking out every client of the pool",
  );
  const held = checkouts.flatMap((checkout) =>
    checkout.status === "fulfilled" ? [checkout.value] : [],
  );
  if (held.length < DEFAULT_POOL_MAX) {
    for (const client of held) {
      client.release();
    }
    throw new Error(`checked out ${held.length} of the pool's ${DEFAULT_POOL_MAX} clients`);
  }
  return { url, handle, consoleError, escaped: collector.escaped, pool, held };
}

describe("createDb pool client timeout on a full pool", () => {
  it.each([
    {
      entry: "db.execute",
      call: (handle: DbHandle) => handle.db.execute(sql`SELECT 1`),
      timeoutOf: causeOf,
    },
    {
      entry: "a db.select builder",
      call: (handle: DbHandle) =>
        handle.db.select({ alive: sql<number>`1` }).from(sql`(SELECT 1) AS one`),
      timeoutOf: causeOf,
    },
    {
      entry: "db.transaction",
      call: (handle: DbHandle) => handle.db.transaction(async () => undefined),
      timeoutOf: (rejection: unknown) => rejection,
    },
    {
      entry: "the pool's own query",
      call: (handle: DbHandle) => poolOf(handle).query("SELECT 1"),
      timeoutOf: (rejection: unknown) => rejection,
    },
  ])(
    "I-pool-1 rejects $entry with PoolClientTimeoutError when every client stays checked out, then serves again",
    async (row) => {
      const { url, handle, consoleError, escaped, pool, held } = await fullPoolArrangement();
      let rejection: unknown;
      try {
        rejection = await rejectionOf(row.call(handle), `${row.entry} on a full pool`);
      } finally {
        for (const client of held) {
          client.release();
        }
      }

      // classifyFailure takes the first code in the chain, so it must be this one.
      expect(causeCodes(rejection)[0]).toBe("POOL_CLIENT_TIMEOUT");
      const timeout = row.timeoutOf(rejection);
      expect(timeout).toBeInstanceOf(PoolClientTimeoutError);
      expect(timeout).toHaveProperty("code", "POOL_CLIENT_TIMEOUT");
      expect(timeout).toHaveProperty("cause.message", PG_POOL_QUEUE_TIMEOUT_MESSAGE);
      expect(inspected(rejection)).not.toContain(testPassword());
      expect(inspected(rejection)).not.toContain(url);
      expect(pool.waitingCount).toBe(0);
      const next = await settleWithin(
        handle.db.execute(sql`SELECT 1 AS alive`),
        "the next statement",
      );
      expect(next.rows).toEqual([{ alive: 1 }]);
      expect(pool.totalCount).toBe(DEFAULT_POOL_MAX);
      expect(consoleError).not.toHaveBeenCalled();
      expect(escaped).toEqual([]);
      await closeWithinLimit(handle);
    },
  );

  it.each([
    { text: PG_POOL_QUEUE_TIMEOUT_MESSAGE },
    { text: PG_POOL_CONNECT_TIMEOUT_MESSAGE },
    { text: PG_QUERY_READ_TIMEOUT_MESSAGE },
  ])(
    "I-pool-2 keeps the code of a server error whose text is pg-pool's timeout text ($text)",
    async ({ text }) => {
      const { handle, escaped } = await checkedOutArrangement();

      // The texts are this file's own constants, with no quote in them.
      const rejection = await rejectionOf(
        handle.db.execute(sql.raw(`DO $$ BEGIN RAISE EXCEPTION '${text}'; END $$`)),
        "the statement",
      );

      expect(causeCodes(rejection)[0]).toBe(RAISED_EXCEPTION);
      expect(causeOf(rejection)).toHaveProperty("message", text);
      expect(escaped).toEqual([]);
      await closeWithinLimit(handle);
    },
  );
});

interface ForwardingProxy {
  url: string;
  stopForwarding(): void;
  freezeOpenConnections(): void;
  close(): Promise<void>;
}

interface ForwardedPair {
  downstream: Socket;
  upstream: Socket;
}

let proxies: ForwardingProxy[] = [];

/**
 * A TCP proxy on 127.0.0.1 in front of the test database. It forwards each connection it accepts
 * until stopForwarding(); a later one is accepted and never answered, as by a database that does
 * not answer. Connections forwarded before keep working. freezeOpenConnections() makes every
 * connection forwarded so far drop what it reads in both directions while both kernels keep
 * acknowledging, as a half-open connection or a frozen server does; later connections are
 * forwarded as before.
 */
async function forwardingProxy(databaseUrl: string): Promise<ForwardingProxy> {
  const target = new URL(databaseUrl);
  const sockets: Socket[] = [];
  const pairs: ForwardedPair[] = [];
  let isForwarding = true;
  const server: Server = createServer((socket) => {
    sockets.push(socket);
    socket.on("error", () => undefined);
    if (!isForwarding) {
      return;
    }
    const upstream = connect(Number(target.port), target.hostname);
    sockets.push(upstream);
    pairs.push({ downstream: socket, upstream });
    upstream.on("error", () => undefined);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the proxy has no TCP port");
  }
  const proxied = new URL(databaseUrl);
  proxied.hostname = "127.0.0.1";
  proxied.port = String(address.port);
  return {
    url: proxied.toString(),
    stopForwarding: () => {
      isForwarding = false;
    },
    freezeOpenConnections: () => {
      for (const { downstream, upstream } of pairs) {
        if (downstream.destroyed || upstream.destroyed) {
          continue;
        }
        downstream.unpipe(upstream);
        upstream.unpipe(downstream);
        // A reader keeps each socket flowing, so the kernel keeps acknowledging what arrives and
        // every byte is dropped here.
        for (const socket of [downstream, upstream]) {
          socket.on("data", () => undefined);
          socket.resume();
        }
      }
    },
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// Registered by each describe that uses a proxy, so it runs before the file's afterEach: a
// connection pg-pool still waits on, or a frozen one, keeps handle.close() pending until the
// proxy destroys its sockets.
async function closeProxies(): Promise<void> {
  await Promise.all(proxies.map((proxy) => proxy.close()));
  proxies = [];
}

describe("createDb pool client timeout on a warm pool", () => {
  afterEach(closeProxies);

  // pg-pool queues a call whenever an idle client exists. The first queued call gets the idle
  // client, the second a new connection, whose timer is armed after the call's queue timer with
  // the same delay; so a database that does not answer surfaces as the queue timeout here.
  it("I-pool-3 rejects the second of two statements on a warm pool with PoolClientTimeoutError when the connection opened for it does not answer", async () => {
    const url = await database();
    const proxy = await forwardingProxy(url);
    proxies.push(proxy);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const collector = uncaughtErrors();
    collectors.push(collector);
    const handle = createDb(proxy.url, { connectionTimeoutMs: CHECKOUT_TIMEOUT_TEST_MS });
    handles.push(handle);
    const pool = poolOf(handle);
    await settleWithin(handle.db.execute(sql`SELECT 1`), "warming one client");
    expect([pool.totalCount, pool.idleCount]).toEqual([1, 1]);
    proxy.stopForwarding();

    const [first, second] = await settleWithin(
      Promise.allSettled([
        handle.db.execute(sql`SELECT 1 AS alive`),
        handle.db.execute(sql`SELECT 1 AS alive`),
      ]),
      "two statements on a warm pool",
    );

    expect(first.status === "fulfilled" ? first.value.rows : first.reason).toEqual([{ alive: 1 }]);
    if (second.status !== "rejected") {
      throw new Error("the second statement was served");
    }
    const rejection: unknown = second.reason;
    // classifyFailure takes the first code in the chain, so it must be this one, not 08001.
    expect(causeCodes(rejection)[0]).toBe("POOL_CLIENT_TIMEOUT");
    expect(causeOf(rejection)).toBeInstanceOf(PoolClientTimeoutError);
    expect(causeOf(rejection)).toHaveProperty("cause.message", PG_POOL_QUEUE_TIMEOUT_MESSAGE);
    expect(inspected(rejection)).not.toContain(testPassword());
    expect(inspected(rejection)).not.toContain(proxy.url);
    await waitUntil(() => pool.totalCount === 1, "the unanswered connection to be dropped");
    expect(consoleError).not.toHaveBeenCalled();
    expect(collector.escaped).toEqual([]);
    await closeWithinLimit(handle);
  });
});

// The test's query bound: far above a statement's round trip to the test container, and twice it
// plus a margin stays below SETTLE_LIMIT_MS, so a transaction the bound does not end fails on that
// limit.
const QUERY_TIMEOUT_TEST_MS = 1_000;
// Node may run a timer a few ms off the requested delay against performance.now().
const TIMER_SLACK_MS = 10;
// Between the bound and twice the bound, 0.5 s from each.
const SLOW_STATEMENT_SECONDS = 1.5;
// QueryTimeoutError's message for the test bound, written out so a change of the message or of the
// bound it prints turns the tests red.
const QUERY_TIMEOUT_TEST_MESSAGE = "no answer to a statement within 1000 ms";

interface FrozenArrangement extends CheckedOutArrangement {
  proxy: ForwardingProxy;
  pool: pg.Pool;
}

/** A pool with the test's query bound behind a proxy, whose one client is idle after a warm-up. */
async function frozenArrangement(): Promise<FrozenArrangement> {
  const url = await database();
  const proxy = await forwardingProxy(url);
  proxies.push(proxy);
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const collector = uncaughtErrors();
  collectors.push(collector);
  const handle = createDb(proxy.url, { queryTimeoutMs: QUERY_TIMEOUT_TEST_MS });
  handles.push(handle);
  const pool = poolOf(handle);
  await settleWithin(handle.db.execute(sql`SELECT 1`), "warming one client");
  expect([pool.totalCount, pool.idleCount]).toEqual([1, 1]);
  return { url, proxy, handle, pool, consoleError, escaped: collector.escaped };
}

async function waitForStoredCount(url: string, expected: number): Promise<void> {
  const deadline = Date.now() + POOL_ERROR_WAIT_MS;
  while (Date.now() <= deadline) {
    const rows = await queryRows(url, "SELECT n FROM probe_rows WHERE id = 1");
    if (rows[0]?.n === expected) {
      return;
    }
    await sleep(POLL_MS);
  }
  throw new Error(`probe_rows.n did not reach ${expected} within ${POOL_ERROR_WAIT_MS} ms`);
}

function expectNoConnectionSecret(rejection: unknown, url: string): void {
  const text = inspected(rejection);
  expect(text).not.toContain(testPassword());
  expect(text).not.toContain(url);
}

describe("createDb query timeout", () => {
  afterEach(closeProxies);

  it("I-qt-1 rejects a statement on a frozen connection with QueryTimeoutError under drizzle's error after the bound, removes its client and serves the next statement", async () => {
    const { proxy, handle, pool, consoleError, escaped } = await frozenArrangement();

    proxy.freezeOpenConnections();
    const startedAt = performance.now();
    const rejection = await rejectionOf(
      handle.db.execute(sql`SELECT 2 AS two`),
      "the statement on a frozen connection",
    );
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeGreaterThanOrEqual(QUERY_TIMEOUT_TEST_MS - TIMER_SLACK_MS);
    expect(rejection).toHaveProperty("query", "SELECT 2 AS two");
    // classifyFailure takes the first code in the chain, so drizzle's level must carry none.
    expect(rejection).not.toHaveProperty("code");
    const timeout = causeOf(rejection);
    expect(timeout).toBeInstanceOf(QueryTimeoutError);
    expect(timeout).toHaveProperty("code", "QUERY_TIMEOUT");
    expect(timeout).toHaveProperty("message", QUERY_TIMEOUT_TEST_MESSAGE);
    expect(timeout).toHaveProperty("cause.message", PG_QUERY_READ_TIMEOUT_MESSAGE);
    expect(causeCodes(rejection)[0]).toBe("QUERY_TIMEOUT");
    await waitUntil(() => pool.totalCount === 0, "the timed-out client to be removed");
    expect([pool.idleCount, pool.waitingCount]).toEqual([0, 0]);
    const next = await settleWithin(
      handle.db.execute(sql`SELECT 1 AS alive`),
      "the next statement",
    );
    expect(next.rows).toEqual([{ alive: 1 }]);
    expect(pool.totalCount).toBe(1);
    expect(consoleError).not.toHaveBeenCalled();
    expect(escaped).toEqual([]);
    expectNoConnectionSecret(rejection, proxy.url);
    await closeWithinLimit(handle);
  });

  it.each([
    {
      case: "before begin",
      run: (db: Database, freeze: () => void) => {
        freeze();
        return db.transaction(async (tx) => (await tx.execute(sql`SELECT 2 AS two`)).rows);
      },
      minElapsedMs: QUERY_TIMEOUT_TEST_MS - TIMER_SLACK_MS,
      maxElapsedMs: 2 * QUERY_TIMEOUT_TEST_MS,
      failedQuery: expect.stringMatching(/^begin/),
    },
    {
      case: "between statements",
      run: (db: Database, freeze: () => void) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT 1`);
          freeze();
          return (await tx.execute(sql`SELECT 2 AS two`)).rows;
        }),
      // The statement gives up after the bound, then the rollback queued behind it after the same.
      minElapsedMs: 2 * QUERY_TIMEOUT_TEST_MS - TIMER_SLACK_MS,
      maxElapsedMs: undefined,
      failedQuery: "rollback",
    },
  ])(
    "I-qt-2 rejects a transaction frozen $case with QueryTimeoutError, removes its client and serves the next transaction",
    async (row) => {
      const { proxy, handle, pool, consoleError, escaped } = await frozenArrangement();
      let frozenAt = 0;
      const freeze = (): void => {
        proxy.freezeOpenConnections();
        frozenAt = performance.now();
      };

      const rejection = await rejectionOf(
        row.run(handle.db, freeze),
        `the transaction frozen ${row.case}`,
      );
      const elapsedMs = performance.now() - frozenAt;

      expect(elapsedMs).toBeGreaterThanOrEqual(row.minElapsedMs);
      if (row.maxElapsedMs !== undefined) {
        expect(elapsedMs).toBeLessThan(row.maxElapsedMs);
      }
      expect(rejection).toBeInstanceOf(QueryTimeoutError);
      expect(rejection).toHaveProperty("code", "QUERY_TIMEOUT");
      expect(rejection).toHaveProperty("message", QUERY_TIMEOUT_TEST_MESSAGE);
      expect(rejection).toHaveProperty("cause.query", row.failedQuery);
      expect(rejection).toHaveProperty("cause.cause.message", PG_QUERY_READ_TIMEOUT_MESSAGE);
      expect(causeCodes(rejection)[0]).toBe("QUERY_TIMEOUT");
      await waitUntil(() => pool.totalCount === 0, "the timed-out client to be removed");
      const next = await settleWithin(
        handle.db.transaction(async (tx) => (await tx.execute(sql`SELECT 1 AS alive`)).rows),
        "the next transaction",
      );
      expect(next).toEqual([{ alive: 1 }]);
      expect(consoleError).not.toHaveBeenCalled();
      expect(escaped).toEqual([]);
      expectNoConnectionSecret(rejection, proxy.url);
      await closeWithinLimit(handle);
    },
  );

  it("I-qt-3 rejects an autocommit write that waits for a row lock past the bound and removes its client, while the server still applies the write once the lock is free", async () => {
    const { url, handle, escaped } = await checkedOutArrangement({
      queryTimeoutMs: QUERY_TIMEOUT_TEST_MS,
    });
    const pool = poolOf(handle);
    await handle.db.execute(sql`CREATE TABLE probe_rows (id integer PRIMARY KEY, n integer)`);
    await handle.db.execute(sql`INSERT INTO probe_rows (id, n) VALUES (1, 0)`);
    const holder = await openClient(url);
    try {
      await holder.query("BEGIN");
      await holder.query("UPDATE probe_rows SET n = n + 1 WHERE id = 1");

      const write = rejectionOf(
        handle.db.execute(sql`UPDATE probe_rows SET n = n + 10 WHERE id = 1 RETURNING n`),
        "the write waiting for the row lock",
      );
      await waitForLockWait(url);
      const rejection = await write;

      expect(rejection).toHaveProperty(
        "query",
        "UPDATE probe_rows SET n = n + 10 WHERE id = 1 RETURNING n",
      );
      expect(rejection).not.toHaveProperty("code");
      const timeout = causeOf(rejection);
      expect(timeout).toBeInstanceOf(QueryTimeoutError);
      expect(timeout).toHaveProperty("code", "QUERY_TIMEOUT");
      expect(timeout).toHaveProperty("message", QUERY_TIMEOUT_TEST_MESSAGE);
      expect(timeout).toHaveProperty("cause.message", PG_QUERY_READ_TIMEOUT_MESSAGE);
      expect(causeCodes(rejection)[0]).toBe("QUERY_TIMEOUT");
      await waitUntil(() => pool.totalCount === 0, "the timed-out client to be removed");
      // pg told the server nothing, so the waiter's backend is still in the lock queue.
      await waitForLockWait(url);
      await holder.query("COMMIT");
      await waitForStoredCount(url, 11);
    } finally {
      // Rolls back a COMMIT not reached, so the waiter's backend ends and the drop does not wait.
      await holder.end();
    }
    expect(escaped).toEqual([]);
    await closeWithinLimit(handle);
  });

  it("I-qt-4 keeps the callback's own timeout error when the statement ends before its rollback's bound, and reuses the client", async () => {
    const { handle } = await checkedOutArrangement({ queryTimeoutMs: QUERY_TIMEOUT_TEST_MS });
    const pool = poolOf(handle);
    const firstPid = await handle.db.transaction((tx) => backendPid(tx));

    const rejection = await rejectionOf(
      handle.db.transaction((tx) =>
        tx.execute(sql.raw(`SELECT pg_sleep(${SLOW_STATEMENT_SECONDS})`)),
      ),
      "the transaction with a slow statement",
    );

    // First, so a transaction that resolved fails here: rejectionOf returns undefined for it, and
    // the next two assertions would pass on undefined.
    expect(rejection).toHaveProperty("query", "SELECT pg_sleep(1.5)");
    expect(rejection).not.toBeInstanceOf(QueryTimeoutError);
    expect(causeCodes(rejection)).toEqual([]);
    expect(causeOf(rejection)).toHaveProperty("message", PG_QUERY_READ_TIMEOUT_MESSAGE);
    expect(pool.totalCount).toBe(1);
    const nextPid = await settleWithin(
      handle.db.transaction((tx) => backendPid(tx)),
      "the next transaction",
    );
    expect(nextPid).toBe(firstPid);
    await closeWithinLimit(handle);
  });
});
