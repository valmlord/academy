// drizzle-orm 0.45.4 wraps every failed query in a DrizzleQueryError (pg-core/session.js) whose
// message is `Failed query: <sql>\nparams: <values>`. Its stack repeats that message, and it keeps
// `query`, `params` and the driver's error as `cause`. Line 1 holds the SQL with `$n` placeholders,
// never a value, for a query built with drizzle's operators. A query that inlines a value
// (`sql.raw`) puts it on line 1, and this type does not cover that.
import { firstLineOf } from "./request-error";

/** A SQLSTATE (08001) or a Node code (ECONNREFUSED): the rule of packages/db's errorCodeOf. */
const ERROR_CODE = /^[A-Z0-9_]{1,32}$/;

/**
 * The `code` of the caught error's cause when it has the shape of a code, otherwise "none". The
 * cause's message is never printed, because a pg server message can quote a value.
 */
function causeCodeOf(error: unknown): string {
  if (typeof error !== "object" || error === null || !("cause" in error)) return "none";
  const { cause } = error;
  if (typeof cause !== "object" || cause === null || !("code" in cause)) return "none";
  return typeof cause.code === "string" && ERROR_CODE.test(cause.code) ? cause.code : "none";
}

/**
 * A failed Drizzle query named by what it did, with line 1 of the caught error and the code of its
 * cause. It keeps no `cause` and copies no property of the caught error, because the caught error
 * carries the query's params after line 1 and in `params`, and its cause's message can quote one.
 */
export class QueryFailedError extends Error {
  constructor(what: string, error: unknown) {
    super(`${what} threw: ${firstLineOf(error)} (cause code: ${causeCodeOf(error)})`);
    this.name = "QueryFailedError";
  }
}
