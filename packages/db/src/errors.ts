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
 * backend, a lost network). An error the server sends while the statement runs, 57P01 included,
 * goes to the statement instead and is not wrapped. drizzle wraps this error in DrizzleQueryError,
 * so the 08006 sits one level down the cause chain. 08006 is set by this package, not sent by the
 * server (for a closed socket pg's error has no code); the cause is the emitted error, passed on
 * unchanged.
 */
export class StatementConnectionLostError extends Error {
  readonly code = CONNECTION_FAILURE_SQLSTATE;
  constructor(cause: Error) {
    super("database connection lost during a statement", { cause });
    this.name = "StatementConnectionLostError";
  }
}
