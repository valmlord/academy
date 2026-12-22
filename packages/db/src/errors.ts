/**
 * Error types of @academy/db. No message or cause built here ever contains a connection string or
 * any part of its userinfo (ADR-0007, rule 4.11), and the option errors never serialize caller data.
 */

/** Thrown before any I/O when a connection string is not a postgres:// or postgresql:// URL. */
export class InvalidConnectionStringError extends Error {
  constructor() {
    // Fixed text and no cause: the input may carry a password, and a URL parse error may hold it too.
    super("connection string must be a postgres:// or postgresql:// URL");
    this.name = "InvalidConnectionStringError";
  }
}

export class InvalidLockTimeoutError extends Error {
  constructor(value: unknown, maximum: number) {
    // typeof never throws and never echoes caller data; JSON.stringify throws for a BigInt.
    const received = typeof value === "number" ? String(value) : `a value of type ${typeof value}`;
    super(`lockTimeoutMs must be an integer from 1 to ${maximum}, got ${received}`);
    this.name = "InvalidLockTimeoutError";
  }
}

export class InvalidTimeoutError extends Error {
  constructor(optionName: string, value: unknown, maximum: number) {
    // typeof never throws and never echoes caller data; JSON.stringify throws for a BigInt.
    const received = typeof value === "number" ? String(value) : `a value of type ${typeof value}`;
    super(`${optionName} must be an integer from 1 to ${maximum}, got ${received}`);
    this.name = "InvalidTimeoutError";
  }
}

export class InvalidMigrationsFolderError extends Error {
  constructor(value: unknown) {
    // A folder path is not a secret, so a string value is shown as is.
    const received = typeof value === "string" ? value : `a value of type ${typeof value}`;
    super(`migrationsFolder must be an absolute path, got ${received}`);
    this.name = "InvalidMigrationsFolderError";
  }
}

/** Thrown at schema load when a vocabulary value could inject SQL into a CHECK constraint. */
export class InvalidVocabularyValueError extends Error {
  readonly value: string;
  readonly constraint: string;

  constructor(value: string, constraint: string, pattern: RegExp) {
    super(
      `vocabulary value ${JSON.stringify(value)} in constraint ${constraint} must match ${pattern.source}`,
    );
    this.name = "InvalidVocabularyValueError";
    this.value = value;
    this.constraint = constraint;
  }
}

/** Which part of migrateDatabase failed: the network/session, the advisory lock, or the SQL. */
export type MigrationStage = "connect" | "lock" | "apply";

export class MigrationError extends Error {
  readonly stage: MigrationStage;

  constructor(stage: MigrationStage, message: string, cause: unknown) {
    super(message, { cause });
    this.name = "MigrationError";
    this.stage = stage;
  }
}

/**
 * Handed to pg-pool's `release(err)` so it ends a pool client instead of keeping it. It never reaches
 * a caller or a log: the caller gets the transaction's result or rejection, never this error.
 */
export class PoolClientDiscardedError extends Error {
  constructor() {
    super("pool client discarded: its transaction did not begin or did not end idle");
    this.name = "PoolClientDiscardedError";
  }
}

// SQLSTATE 08006 connection_failure (PostgreSQL Appendix A, class 08 connection exception).
const CONNECTION_FAILURE_SQLSTATE = "08006";

/**
 * The rejection of `db.transaction` when its pool client emitted an `error` event while the
 * transaction held it and drizzle's rejection is not the callback's own error (that one is passed
 * on as is). 08006 is set by this package, not sent by the server (for most of these losses pg has
 * no code); the cause is drizzle's rejection, passed on unchanged.
 */
export class TransactionConnectionLostError extends Error {
  readonly code = CONNECTION_FAILURE_SQLSTATE;
  constructor(cause: unknown) {
    super("database connection lost during a transaction", { cause });
    this.name = "TransactionConnectionLostError";
  }
}

/**
 * The rejection of pool.query for a statement outside db.transaction when that rejection is the
 * error its pool client emitted as an `error` event: the client became unusable under the
 * statement because its socket closed or failed (a crash restart, an immediate shutdown, a killed
 * backend, a network loss the kernel reports to the socket). A connection that goes silent with no
 * word from the kernel gives no such event; its statement gives up after the pool's query timeout,
 * with QueryTimeoutError in the rejection's chain, instead. An error the server sends while the
 * statement runs, 57P01 included, goes to the statement instead and is not wrapped. drizzle wraps
 * this error in DrizzleQueryError, so the 08006 sits one level down the cause chain. 08006 is set
 * by this package, not sent by the server (for a closed socket pg's error has no code); the cause
 * is the emitted error, passed on unchanged.
 */
export class StatementConnectionLostError extends Error {
  readonly code = CONNECTION_FAILURE_SQLSTATE;
  constructor(cause: Error) {
    super("database connection lost during a statement", { cause });
    this.name = "StatementConnectionLostError";
  }
}

// Not a SQLSTATE: pg-pool's queue timer ends the wait, not the server, and the wait can be on busy
// clients or on a connection that did not open, so no class 08 code fits. Upper case and
// underscores, the shape web's error-code check accepts (apps/web/lib/db-error.ts).
const POOL_CLIENT_TIMEOUT_CODE = "POOL_CLIENT_TIMEOUT";

/**
 * A call that pg-pool 3.14.0 put in its queue and that had no connected client when the pool's
 * `connectionTimeoutMs` ran out. pg-pool queues a call when all `max` clients exist or one of them
 * is idle (index.js:200), then hands a queued call an idle client or, when none is left and the
 * pool has room, a new connection; the call's queue timer, armed before that connection's own with
 * the same delay, fires first. So this error comes both from every client staying busy for the
 * whole wait and from a database that does not answer, when the call was handed a new connection
 * that had not opened. The cause is pg-pool's code-less rejection, passed on unchanged.
 */
export class PoolClientTimeoutError extends Error {
  readonly code = POOL_CLIENT_TIMEOUT_CODE;
  constructor(timeoutMs: number, cause: Error) {
    super(`waited ${timeoutMs} ms for a pool client and got none`, { cause });
    this.name = "PoolClientTimeoutError";
  }
}

// SQLSTATE 08001 sqlclient_unable_to_establish_sqlconnection (PostgreSQL Appendix A, class 08).
const UNABLE_TO_CONNECT_SQLSTATE = "08001";

/**
 * A new pool connection that did not open within the pool's `connectionTimeoutMs`, so pg-pool
 * destroyed its socket. 08001 is set by this package, not sent by the server; the cause is
 * pg-pool's code-less rejection, passed on unchanged.
 */
export class PoolConnectTimeoutError extends Error {
  readonly code = UNABLE_TO_CONNECT_SQLSTATE;
  constructor(timeoutMs: number, cause: Error) {
    super(`a new database connection did not open within ${timeoutMs} ms`, { cause });
    this.name = "PoolConnectTimeoutError";
  }
}

// Not a SQLSTATE: pg's own timer ends the wait, and the server may still run the statement or may
// never have seen it, so neither class 08 nor 57014 is true of every case. Upper case and
// underscores, the shape web's error-code check accepts (apps/web/lib/db-error.ts).
const QUERY_TIMEOUT_CODE = "QUERY_TIMEOUT";

/**
 * A statement that pg 8.23.1 gave up on because no answer came back within the pool's
 * `queryTimeoutMs` (pg's `query_timeout`, which pg starts when the statement is issued), outside
 * db.transaction; or a db.transaction whose begin gave up, whose rollback, queued behind a
 * statement that gave up, gave up too, or whose commit gave up. pg tells the server nothing, so the
 * statement may have run, may still run, or may never have arrived; an autocommit write can apply
 * after this rejection. On a statement outside db.transaction the cause is pg's code-less error
 * and drizzle wraps this one in DrizzleQueryError; on db.transaction the cause is drizzle's
 * rejection of the begin, the commit or the rollback; after a commit that gave up, the commit may
 * have applied.
 */
export class QueryTimeoutError extends Error {
  readonly code = QUERY_TIMEOUT_CODE;
  constructor(timeoutMs: number, cause: unknown) {
    super(`no answer to a statement within ${timeoutMs} ms`, { cause });
    this.name = "QueryTimeoutError";
  }
}
