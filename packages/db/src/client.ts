import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertPostgresUrl } from "./connection-string.js";
import { PoolClientDiscardedError, TransactionConnectionLostError } from "./errors.js";

export type Database = NodePgDatabase;

export interface CreateDbOptions {
  /** Called when an idle pooled connection fails (e.g. the server restarted); the pool replaces it. */
  onPoolError?: (error: Error) => void;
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
 * rejection is the callback's own error.
 */
export function createDb(connectionString: string, options: CreateDbOptions = {}): DbHandle {
  assertPostgresUrl(connectionString);
  const pool = new pg.Pool({ connectionString });
  pool.on("error", options.onPoolError ?? logIdlePoolError);
  logCheckedOutClientErrors(pool);
  const db = drizzle(pool);
  db.transaction = releasingTransaction(pool);
  return { db, close: () => pool.end() };
}

/**
 * drizzle-orm 0.45.4 runs `begin` before the `try` whose `finally` releases the client, so a rejected
 * begin keeps the client checked out forever; after `max` such failures every checkout waits. The
 * upstream fix for the begin leak ships only in the 1.0 release candidates; the begin-leak handling
 * can go with that upgrade, the lost-connection handling below is not part of that fix.
 * A client goes back to the pool only when its transaction began and it is idle afterwards: a failed
 * begin can leave a dead client that still reports idle, and a failed rollback leaves a live one
 * inside the transaction. A rejection reaches the caller as is (pg-pool's from the checkout,
 * drizzle's after it) unless the client emitted an `error` event while this call held it and the
 * rejection is not the callback's own error. pg emits that event, and refuses every later query on
 * the client, when the socket closes or fails or the server sends an error outside a query;
 * drizzle's rollback on that client then rejects with no code and replaces the original error, so
 * the call rejects with TransactionConnectionLostError (08006) over drizzle's error instead. A
 * callback error that drizzle rethrows means its rollback succeeded, so it is passed on as is.
 */
function releasingTransaction(pool: pg.Pool): Database["transaction"] {
  return async (run, config) => {
    const client = await pool.connect();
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
      const isLostConnectionError = hasLostConnection && !callbackRejections.includes(error);
      throw isLostConnectionError ? new TransactionConnectionLostError(error) : error;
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
  // This listener logs the first `error` event a client emits while checked out, and it keeps an
  // event that no other listener handles from ending a plain Node process: pool.query and
  // db.transaction each add their own listener for only part of the checkout. `connect` fires once
  // per new client, before its first checkout, so the client carries this listener for its
  // whole life.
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
