import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertPostgresUrl } from "./connection-string.js";
import {
  InvalidTimeoutError,
  PoolClientDiscardedError,
  PoolClientTimeoutError,
  PoolConnectTimeoutError,
  QueryTimeoutError,
  StatementConnectionLostError,
  TransactionConnectionLostError,
} from "./errors.js";

export type Database = NodePgDatabase;

export interface CreateDbOptions {
  /** Called when an idle pooled connection fails (e.g. the server restarted); the pool replaces it. */
  onPoolError?: (error: Error) => void;
  /**
   * How long a pool call waits for a client, and a new connection may take to open, in ms: 1 to
   * MAX_TIMEOUT_MS, CONNECTION_TIMEOUT_MS when left out. Tests pass a shorter one.
   */
  connectionTimeoutMs?: number;
  /**
   * How long the server lets a transaction wait for its next statement before it ends the session,
   * in ms: 1 to MAX_TIMEOUT_MS, IDLE_IN_TRANSACTION_TIMEOUT_MS when left out. Tests pass their own.
   */
  idleInTransactionTimeoutMs?: number;
  /**
   * How long pg waits for a statement's answer, from when the statement is issued, in ms: 1 to
   * MAX_TIMEOUT_MS, QUERY_TIMEOUT_MS when left out. A statement outside db.transaction with no
   * answer by then rejects with drizzle's error over QueryTimeoutError, and its client is removed
   * from the pool; createDb's doc says what a db.transaction does. Tests pass a shorter one.
   */
  queryTimeoutMs?: number;
}

/**
 * pg-pool's `connectionTimeoutMillis` for every pool createDb makes; left unset, pg-pool waits for
 * a client and for a new connection with no bound. 5 s leaves room for a holder's 2 s lock_timeout
 * wait (the lesson lock, the stale sweep, recompute) and is far above the 7-24 ms a connection to a
 * local Postgres 17.6 took to open (measured for #393); a wait that reaches it points at work that
 * keeps every client (a stalled transaction can, because the server ends it only after
 * IDLE_IN_TRANSACTION_TIMEOUT_MS, which is longer) or at a database that does not answer.
 */
const CONNECTION_TIMEOUT_MS = 5_000;

/**
 * Postgres's `idle_in_transaction_session_timeout` for every session createDb opens; the server's
 * own default is no bound. A transaction whose client stops between two statements otherwise keeps
 * its row locks for as long as its connection lasts (#376). 10 s: web's transactions run only
 * synchronous code between two statements, web's integration tests hold one idle for about 3 s on
 * purpose, and the run deadline tries again after 30 s, when such a holder is gone. A statement
 * that runs or waits for a lock is not idle, so this does not end it.
 */
const IDLE_IN_TRANSACTION_TIMEOUT_MS = 10_000;

/**
 * pg's `query_timeout` for every pool createDb makes, in ms; pg's own default is no bound. pg
 * starts it for each statement when the statement is issued, so a statement outside a transaction
 * whose answer has not come back within it rejects, and pg-pool removes its client: a statement on
 * a half-open connection no longer keeps its client checked out (#454). In a db.transaction
 * drizzle's rollback waits behind the statement that gave up and gets its own bound, so the
 * transaction rejects up to twice this after that statement was issued. Its client is kept only
 * when pg reports it outside a transaction as the call settles and its connection has not failed:
 * that statement ended and the rollback succeeded within the second bound, or that statement was
 * the COMMIT and it ended within the second bound, when the rollback may still be running and the
 * next call on that client waits behind it. Otherwise the client is discarded. 20 s: a statement
 * that waits for a row lock behind one createDb transaction that stalls gets the lock when the
 * server ends that holder after IDLE_IN_TRANSACTION_TIMEOUT_MS; the other 10 s are margin, the
 * longest wait web's integration tests hold on purpose is 5 s, and it stays above the 2 s
 * lock_timeout of the lesson lock, the stale finish and the recompute, which would otherwise log
 * query-timeout instead of lock-timeout. A wait behind two such holders in a row is cut. pg tells
 * the server nothing: the server may still run the statement and apply an autocommit write after
 * the rejection, and the session of a removed client stays open outside the pool, in a lock queue
 * until the lock comes, on a half-open connection until the server's TCP gives up.
 */
const QUERY_TIMEOUT_MS = 20_000;

// Node runs a longer setTimeout delay after 1 ms (TimeoutOverflowWarning), and pg-pool arms both
// of its timers with setTimeout, and pg its query timer. It is also the largest value of a Postgres
// integer setting.
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Returns the value if it is a safe integer from 1 to MAX_TIMEOUT_MS. 0 would mean no bound:
 * pg-pool and pg's query timer read it so, and pg leaves a 0 out of what it sends to the server.
 */
export function validateTimeoutMs(
  optionName: "connectionTimeoutMs" | "idleInTransactionTimeoutMs" | "queryTimeoutMs",
  value: unknown,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_TIMEOUT_MS
  ) {
    throw new InvalidTimeoutError(optionName, value, MAX_TIMEOUT_MS);
  }
  return value;
}

// Passed as one object, so the two numbers cannot be swapped at a call site.
interface Timeouts {
  connectionTimeoutMs: number;
  queryTimeoutMs: number;
}

export interface DbHandle {
  db: Database;
  close(): Promise<void>;
}

/**
 * Wraps a pg Pool in Drizzle. Reads no env: the caller decides where the URL comes from. A Pool
 * `error` listener is always registered, because an unhandled `error` event crashes Node when the
 * server terminates an idle connection. `db.transaction` checks out its own client and discards it
 * when the transaction did not begin or did not end idle, and, when it rejects after its client
 * emitted an `error` event while held, rejects with TransactionConnectionLostError unless the
 * rejection is the callback's own error. A statement outside db.transaction goes through the pool's
 * `query`, which rejects with StatementConnectionLostError (08006) when its rejection is the error
 * the statement's client emitted as an `error` event. A transaction or statement on `db` that has
 * no connected client after `connectionTimeoutMs` rejects: with PoolConnectTimeoutError (08001)
 * when pg-pool opened a new connection for it at once and that connection did not open, with
 * PoolClientTimeoutError when pg-pool queued it, which its doc shows can also mean a database that
 * does not answer. A statement outside db.transaction whose answer has not come back
 * `queryTimeoutMs` after it was issued rejects with drizzle's error over QueryTimeoutError, and
 * pg-pool removes its client. Inside db.transaction such a statement rejects with drizzle's error
 * over pg's code-less timeout error; the rollback waits behind it and gets the same bound, so the
 * call rejects with QueryTimeoutError up to twice that after the statement was issued and its
 * client is discarded. When the statement ends and the rollback succeeds within that second bound,
 * or a COMMIT ends within it, and the connection does not fail, the client is reused, and the call
 * rejects with the callback's own error, or for a COMMIT with QueryTimeoutError; after a COMMIT the
 * rollback may still be running, and the next call on that client waits behind it. The server is
 * not told, so it may still run the statement. The server ends the session of a transaction that
 * waits `idleInTransactionTimeoutMs` for its next statement and frees its locks; the call rejects
 * as for any lost connection once the client has learned of the loss and the callback has settled;
 * on a connection that went silent the client never learns of it, and the transaction rejects with
 * QueryTimeoutError instead. An `idle_in_transaction_session_timeout` parameter in the URL wins
 * over the option. So does a `query_timeout` parameter. Every other rejection is passed on as is.
 */
export function createDb(connectionString: string, options: CreateDbOptions = {}): DbHandle {
  assertPostgresUrl(connectionString);
  const timeoutMs =
    options.connectionTimeoutMs === undefined
      ? CONNECTION_TIMEOUT_MS
      : validateTimeoutMs("connectionTimeoutMs", options.connectionTimeoutMs);
  const idleInTransactionTimeoutMs =
    options.idleInTransactionTimeoutMs === undefined
      ? IDLE_IN_TRANSACTION_TIMEOUT_MS
      : validateTimeoutMs("idleInTransactionTimeoutMs", options.idleInTransactionTimeoutMs);
  const queryTimeoutMs =
    options.queryTimeoutMs === undefined
      ? QUERY_TIMEOUT_MS
      : validateTimeoutMs("queryTimeoutMs", options.queryTimeoutMs);
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: timeoutMs,
    idle_in_transaction_session_timeout: idleInTransactionTimeoutMs,
    query_timeout: queryTimeoutMs,
  });
  pool.on("error", options.onPoolError ?? logIdlePoolError);
  logCheckedOutClientErrors(pool);
  const timeouts = { connectionTimeoutMs: timeoutMs, queryTimeoutMs };
  wrapStatementRejections(pool, timeouts);
  const db = drizzle(pool);
  db.transaction = releasingTransaction(pool, timeouts);
  return { db, close: () => pool.end() };
}

/**
 * drizzle-orm 0.45.4 runs `begin` before the `try` whose `finally` releases the client, so a rejected
 * begin keeps the client checked out forever; after `max` such failures every checkout waits. The
 * upstream fix for the begin leak ships only in the 1.0 release candidates; the begin-leak handling
 * can go with that upgrade, the lost-connection and timeout handling below is not part of that fix.
 * A client goes back to the pool only when its transaction began and it is idle afterwards: a
 * failed begin can leave a dead client that still reports idle, and a failed rollback can leave a
 * live one inside the transaction. A checkout that one of pg-pool's two timeouts rejects becomes
 * PoolClientTimeoutError or PoolConnectTimeoutError (withTimeoutCode). Any other rejection reaches
 * the caller as is (pg-pool's from the checkout, drizzle's after it) unless the client emitted an
 * `error` event while this call held it and the rejection is not the callback's own error. pg emits
 * that event, and refuses every later query on the client, when the socket closes or fails or the
 * server sends an error outside a query; drizzle's rollback on that client then rejects with no
 * code and replaces the original error, so the call rejects with TransactionConnectionLostError
 * (08006) over drizzle's error instead. A callback error that drizzle rethrows means its rollback
 * succeeded, so it is passed on as is. A rejection that is not the callback's own error and is
 * drizzle's error over pg's query timeout, of the begin, the commit or the rollback, becomes
 * QueryTimeoutError; after the commit's, the transaction may have committed. "Idle" above is pg's
 * transaction status: after a commit that answered within its rollback's bound the client is idle
 * while that rollback may still be running, and the next call on the client waits behind it.
 */
function releasingTransaction(pool: pg.Pool, timeouts: Timeouts): Database["transaction"] {
  return async (run, config) => {
    const client = await pool.connect().catch((error: unknown) => {
      throw withTimeoutCode(error, timeouts.connectionTimeoutMs);
    });
    let hasBegun = false;
    let hasLostConnection = false;
    const callbackRejections: unknown[] = [];
    const markConnectionLost = (): void => {
      hasLostConnection = true;
    };
    try {
      // Added per call and removed before the release, so the flag belongs to this call only; a
      // listener left behind would add one to the client's listeners per transaction.
      client.on("error", markConnectionLost);
      // drizzle(pool) and drizzle(client) get no drizzle options today (logger, schema, casing); an
      // option given to the first must be given here too, because this instance builds the queries.
      return await drizzle(client).transaction(async (tx) => {
        // drizzle calls this only after its begin succeeded, with nothing in between.
        hasBegun = true;
        try {
          return await run(tx);
        } catch (failure: unknown) {
          // Kept so it is never wrapped: drizzle rethrows the callback's own error only after a
          // successful rollback, so the connection was alive through the rollback.
          callbackRejections.push(failure);
          throw failure;
        }
      }, config);
    } catch (error: unknown) {
      const isCallbackError = callbackRejections.includes(error);
      // The lost connection is checked first: a loss the client learned of wins over the query
      // timeout, also when it came after the timer fired.
      if (hasLostConnection && !isCallbackError) {
        throw new TransactionConnectionLostError(error);
      }
      // drizzle wraps every rejection of the begin, the commit and the rollback, so pg's timeout
      // is the cause, never the caught value itself.
      if (!isCallbackError && isQueryReadTimeout(causeOf(error))) {
        throw new QueryTimeoutError(timeouts.queryTimeoutMs, error);
      }
      throw error;
    } finally {
      client.off("error", markConnectionLost);
      const isReusable = hasBegun && client.getTransactionStatus() === "I";
      // pg-pool ends a client released with an error instead of putting it back.
      client.release(isReusable ? undefined : new PoolClientDiscardedError());
    }
  };
}

// A SQLSTATE (57P01) or a Node code (ECONNRESET). A `code` of any other shape is printed as
// "unknown", because any value can claim to be a code and it would otherwise be printed as-is.
const ERROR_CODE = /^[A-Z0-9_]{1,32}$/;

// The code and the message are printed, never the error object or the pool config, which could carry
// the connection string. ADR-0008 item 11 says pool errors log the code only, because Drizzle's
// "Failed query" message carries query parameters; a pool or client `error` event never carries a
// Drizzle message (it is a server FATAL, a socket or TLS error, or pg's "Connection terminated
// unexpectedly"), and when a termination hits a running statement the event has no code, so without
// the message the line would say nothing.
function errorCodeOf(error: Error): string {
  return "code" in error && typeof error.code === "string" && ERROR_CODE.test(error.code)
    ? error.code
    : "unknown";
}

function logIdlePoolError(error: Error): void {
  console.error(`@academy/db: idle pool client error (${errorCodeOf(error)}): ${error.message}`);
}

/**
 * A client `error` listener that logs `@academy/db: <label> error (<code>): <message>` once. No rethrow
 * and no callback: the failure already reaches the caller as the rejected statement or transaction;
 * the listener only keeps the event from being unhandled and leaves one trace line.
 */
export function firstClientErrorLogger(label: string): (error: Error) => void {
  let hasLogged = false;
  return (error) => {
    // One termination emits up to two events on the same client: the server's FATAL, then pg's
    // code-less "Connection terminated unexpectedly" when the socket closes. The client is unusable
    // after the first, so the second adds nothing; pg-pool treats later events the same way on the
    // idle path.
    if (hasLogged) {
      return;
    }
    hasLogged = true;
    console.error(`@academy/db: ${label} error (${errorCodeOf(error)}): ${error.message}`);
  };
}

function logCheckedOutClientErrors(pool: pg.Pool): void {
  const checkedOut = new WeakSet<pg.PoolClient>();
  pool.on("acquire", (client) => checkedOut.add(client));
  pool.on("release", (_error, client) => checkedOut.delete(client));
  // pg-pool removes its own idle `error` listener while a client is checked out (`_acquireClient`).
  // This listener logs the first `error` event a client emits while checked out. `connect` fires
  // once per new client, before its first checkout, so from then on the client carries this
  // listener and the one wrapStatementRejections adds; pool.query and db.transaction each add
  // their own listener for only part of the checkout. From `connect` on, with these listeners, an
  // `error` event, which ends a plain Node process when nothing handles it, is never unhandled.
  pool.on("connect", (client) => {
    const logFirstError = firstClientErrorLogger("checked-out pool client");
    client.on("error", (error) => {
      // An idle client's error is already reported by pg-pool through the pool `error` event
      // (`onPoolError`), so logging it here too would double the line.
      if (checkedOut.has(client)) {
        logFirstError(error);
      }
    });
  });
}

/**
 * pg-pool's `query` rejects with the very object its client emitted as `error` while the statement
 * held the client (its `onError` releases the client with that error and rejects with it); for a
 * crash restart, an immediate shutdown, a killed backend or a closed socket that object is pg's
 * code-less "Connection terminated unexpectedly". pg emits `error`, and marks the client unusable,
 * when the socket closes or fails, or when the server sends an error or a message pg does not
 * expect while no query is active. An error the server sends for a running statement (22012, 23505,
 * or 57P01 from a terminate or a fast shutdown) goes to that statement and is not emitted. So
 * identity with an emitted object tells a client that became unusable under the statement from a
 * statement that failed on a working connection, without reading a message. Such a rejection
 * becomes StatementConnectionLostError (08006) over the emitted error, which drizzle then wraps in
 * DrizzleQueryError like any query error. A rejection from one of pg-pool's two timeouts becomes
 * PoolClientTimeoutError or PoolConnectTimeoutError (withTimeoutCode), which drizzle wraps the
 * same way. A rejection that is pg's query timeout becomes QueryTimeoutError, which drizzle wraps
 * the same way. Every other rejection is passed on as is.
 */
function wrapStatementRejections(pool: pg.Pool, timeouts: Timeouts): void {
  const emittedErrors = new WeakSet<Error>();
  // From a client's pool `connect` on, idle or checked out: pg-pool removes an idle client on its
  // first `error`, so an idle client's error never becomes a statement's rejection and recording it
  // changes nothing; a WeakSet keeps no error alive.
  pool.on("connect", (client) => {
    client.on("error", (error) => {
      emittedErrors.add(error);
    });
  });
  const poolQuery = pool.query;
  const query = (...args: unknown[]): unknown => {
    // Reflect.apply, because `poolQuery.apply` is checked against the last overload only.
    const result: unknown = Reflect.apply(poolQuery, pool, args);
    // pg-pool returns undefined for the callback form, which reports through its callback; that
    // form is returned untouched. drizzle uses only the promise form, built with the global
    // Promise because createDb passes no `Promise` option.
    if (!(result instanceof Promise)) {
      return result;
    }
    return result.catch((error: unknown) => {
      if (error instanceof Error && emittedErrors.has(error)) {
        throw new StatementConnectionLostError(error);
      }
      if (isQueryReadTimeout(error)) {
        throw new QueryTimeoutError(timeouts.queryTimeoutMs, error);
      }
      throw withTimeoutCode(error, timeouts.connectionTimeoutMs);
    });
  };
  // TypeScript cannot check one function against the seven `query` overloads of @types/pg. The
  // wrapper passes every argument to pg-pool's own `query` and returns what it returns, chained
  // only to replace a rejection that is a recorded error or one of pg-pool's two timeouts, so every
  // form behaves as pg-pool's own `query` does (pg-pool has no Submittable branch, so that overload
  // describes pg's Client, not the pool).
  pool.query = query as pg.Pool["query"];
}

// pg-pool 3.14.0's fixed texts for its two timeouts (index.js:224 and :276). Neither rejection has
// a code, so the exact text is matched. A pg-pool upgrade that changes either text turns the tests
// that expect the coded errors red; such a rejection would then be passed on as is, uncoded.
const QUEUE_TIMEOUT_MESSAGE = "timeout exceeded when trying to connect";
const CONNECT_TIMEOUT_MESSAGE = "Connection terminated due to connection timeout";

// pg 8.23.1's fixed text for its query timeout (lib/client.js:707). It has no code, so the exact
// text is matched; a pg upgrade that changes it turns the query timeout tests red, and such a
// rejection would then be passed on uncoded.
const QUERY_READ_TIMEOUT_MESSAGE = "Query read timeout";

// The same "no code" rule as withTimeoutCode's: a server error with this text keeps its SQLSTATE.
function isQueryReadTimeout(value: unknown): value is Error {
  return (
    value instanceof Error && !("code" in value) && value.message === QUERY_READ_TIMEOUT_MESSAGE
  );
}

// One level only: drizzle wraps pg's error once.
function causeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "cause" in error ? error.cause : undefined;
}

/**
 * Replaces pg-pool's two timeout rejections with coded errors over them: the rejection of its queue
 * timer becomes PoolClientTimeoutError, the rejection of its new-connection timer
 * PoolConnectTimeoutError (08001). Every other value is returned as is.
 */
function withTimeoutCode(error: unknown, timeoutMs: number): unknown {
  // pg gives every error the server sends a `code` property (pg-protocol 1.16.1 parser.js:308), so
  // a server error whose text is one of these, such as a RAISE EXCEPTION, is passed on as is.
  if (!(error instanceof Error) || "code" in error) {
    return error;
  }
  if (error.message === QUEUE_TIMEOUT_MESSAGE) {
    return new PoolClientTimeoutError(timeoutMs, error);
  }
  if (error.message === CONNECT_TIMEOUT_MESSAGE) {
    return new PoolConnectTimeoutError(timeoutMs, error);
  }
  return error;
}
