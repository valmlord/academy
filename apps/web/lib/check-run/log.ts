import { dbErrorConstraint } from "../db-error";
// Both client modules are server-only and load node:http; only their types may come in, and the
// inline `import { type ... }` form would keep a runtime import of them under verbatimModuleSyntax.
import type { StreamFault } from "../workspace/check-run-client";
import type { CaptureFault } from "../workspace/transcript-client";
import type { MentorFailureReason } from "./mentor-end";
import type { UnfinishableReason } from "./stale-finish";

// What the check run writers, the run driver, the run deadline and the transcript capture may
// print, closed by construction. A failing statement's error carries its params in the message
// (Drizzle's "Failed query: ... params: ...") and the row in the pg cause's detail, which can hold
// the grader's stdout, the attempt id, the user id or the lock hash. So no record field holds text
// taken from an error: every field is a closed string union, a boolean, an id or a number (a count,
// an HTTP status or an amount in millionths of a dollar), and an error reaches a record only as the
// class and constraint classifyFailure picks.

const LOG_FAILURE_CLASSES = [
  "unique-violation",
  "foreign-key-violation",
  "check-violation",
  "serialization-failure",
  "lock-timeout",
  "raised-by-trigger",
  "connection-failure",
  "pool-timeout",
  "query-timeout",
  "other",
] as const;
export type LogFailureClass = (typeof LOG_FAILURE_CLASSES)[number];

// The constraints the check run writers decide on (start.ts, result.ts) and those the writers of an
// ordinary quiz can hit (lib/quiz/record.ts); "none" when the error names none.
const LOG_CONSTRAINTS = [
  "attempts_one_running_idx",
  "attempts_pkey",
  "check_results_pkey",
  "quiz_open_attempts_check_id_check",
  "quiz_open_attempts_lesson_progress_fk",
  "quiz_open_attempts_pkey",
  "quiz_open_attempts_quiz_hash_check",
  "other",
  "none",
] as const;
export type LogConstraint = (typeof LOG_CONSTRAINTS)[number];

// The client exports StreamFault only as a type, and the formatter needs a runtime set. `satisfies`
// refuses a name the client lacks and UnlistedStreamFault a fault this list lacks, so a fault added
// to the client fails to compile here until the formatter can print it.
const STREAM_FAULTS = [
  "unconfigured",
  "network",
  "stream-cut",
  "stream-error",
  "malformed-line",
  "oversize-line",
  "inactivity",
] as const satisfies readonly StreamFault[];
type RequireNever<T extends never> = T;
type UnlistedStreamFault = RequireNever<Exclude<StreamFault, (typeof STREAM_FAULTS)[number]>>;

// The capture client's faults; `satisfies` and UnlistedCaptureFault keep this list and CaptureFault
// in step, as for STREAM_FAULTS.
const CAPTURE_FAULTS = [
  "unconfigured",
  "network",
  "timeout",
  "invalid-answer",
] as const satisfies readonly CaptureFault[];
type UnlistedCaptureFault = RequireNever<Exclude<CaptureFault, (typeof CAPTURE_FAULTS)[number]>>;

// stale-finish.ts exports UnfinishableReason only as a type, and the formatter needs a runtime set;
// `satisfies` and UnlistedUnfinishableReason keep the two in step, as for STREAM_FAULTS.
const UNFINISHABLE_REASONS = [
  "no-included-checks",
  "unknown-stored-kind",
] as const satisfies readonly UnfinishableReason[];
type UnlistedUnfinishableReason = RequireNever<
  Exclude<UnfinishableReason, (typeof UNFINISHABLE_REASONS)[number]>
>;

// mentor-end.ts's reasons, kept in step with MentorFailureReason as for STREAM_FAULTS. A type
// import only, so the formatter loads no zod.
const MENTOR_FAILURE_REASONS = [
  "budget-exceeded",
  "api-error",
  "no-verdict",
] as const satisfies readonly MentorFailureReason[];
type UnlistedMentorFailureReason = RequireNever<
  Exclude<MentorFailureReason, (typeof MENTOR_FAILURE_REASONS)[number]>
>;

export interface ClassifiedFailure {
  readonly failure: LogFailureClass;
  readonly constraint: LogConstraint;
}

interface LessonIds {
  readonly courseId: string;
  readonly lessonId: string;
}

interface CheckIds extends LessonIds {
  readonly checkId: string;
}

// One member per event: Extract over a member whose event is a union of two gives never, and
// ExactLogRecord would then refuse nothing for that event.
export type CheckRunLogRecord =
  | ({ readonly event: "start-failed" } & LessonIds & ClassifiedFailure)
  | ({ readonly event: "result-discarded" } & CheckIds)
  | ({ readonly event: "result-retry" } & CheckIds & ClassifiedFailure)
  | ({ readonly event: "result-lost" } & CheckIds & ClassifiedFailure)
  | ({ readonly event: "finish-rows-missing"; readonly missingCount: number } & LessonIds)
  | ({ readonly event: "finish-failed" } & LessonIds & ClassifiedFailure)
  | ({ readonly event: "listener-failed" } & ClassifiedFailure)
  | ({ readonly event: "deadline-attempt-gone" } & LessonIds)
  | ({
      readonly event: "deadline-attempt-unfinishable";
      readonly reason: UnfinishableReason;
    } & LessonIds)
  | ({ readonly event: "deadline-failed" } & LessonIds & ClassifiedFailure)
  | ({ readonly event: "deadline-given-up" } & LessonIds)
  | ({ readonly event: "deadline-waiting" } & LessonIds)
  | ({
      readonly event: "service-fault";
      readonly fault: StreamFault;
      readonly hasStarted: boolean;
    } & CheckIds)
  | ({ readonly event: "service-refused"; readonly httpStatus: number } & CheckIds)
  | ({ readonly event: "driver-failed" } & LessonIds & ClassifiedFailure)
  | ({ readonly event: "capture-fault"; readonly fault: CaptureFault } & LessonIds)
  | ({ readonly event: "capture-refused"; readonly httpStatus: number } & LessonIds)
  | ({ readonly event: "capture-store-failed" } & LessonIds & ClassifiedFailure)
  | ({ readonly event: "capture-skipped-deletion" } & LessonIds)
  | ({ readonly event: "capture-deletion-read-failed" } & LessonIds & ClassifiedFailure)
  | ({
      readonly event: "mentor-failed";
      readonly reason: MentorFailureReason;
      /** Left out when the CLI reported no cost. */
      readonly costMicroUsd?: number;
    } & CheckIds);

export type CheckRunLogEvent = CheckRunLogRecord["event"];

type RecordOf<E extends CheckRunLogEvent> = Extract<CheckRunLogRecord, { readonly event: E }>;

// A record object built before the call gets no excess property check, so every key its event's
// member does not declare is typed `never` here, when the record's type is inferred from its
// literal. A record typed as the whole CheckRunLogRecord union passes; only the formatter bounds it.
type ExactLogRecord<R extends CheckRunLogRecord> = R & {
  readonly [K in Exclude<keyof R, keyof RecordOf<R["event"]>>]: never;
};

export type CheckRunLog = <R extends CheckRunLogRecord>(record: ExactLogRecord<R>) => void;

const FAILURE_BY_CODE: ReadonlyMap<string, LogFailureClass> = new Map([
  ["23505", "unique-violation"],
  ["23503", "foreign-key-violation"],
  ["23514", "check-violation"],
  ["40001", "serialization-failure"],
  ["55P03", "lock-timeout"],
  ["P0001", "raised-by-trigger"],
  // The database is unreachable or refuses the session. ENOTFOUND: the host name is gone, as when a
  // stopped compose container takes its DNS name with it; EAI_AGAIN: the resolver does not answer.
  // 57P01: the server ended the session (fast shutdown, pg_terminate_backend); 57P03: it refuses
  // sessions while it starts, stops or recovers; 53300: no connection slot is left. Left out: 57014
  // and the rest of classes 53 and 58 fail one statement on a live connection; 57P02 is sent only as a
  // warning notice; 57P05 and 25P03 end an idle session, so pg reports them as a client error event
  // while no query is active; a statement sent before web read the 25P03 gets that code itself, and
  // its transaction still rejects with 08006 once the callback settles. A client error event while
  // a db.transaction holds the client (such as 25P03, from createDb's idle-in-transaction timeout,
  // or pg's code-less one for a closed socket) can make @academy/db reject with
  // TransactionConnectionLostError; a statement outside a transaction gets
  // StatementConnectionLostError under Drizzle's error only when its socket closes or fails. The
  // class 08 rule below maps their 08006, and the 08001 of PoolConnectTimeoutError, a new
  // connection that did not open within the pool's connection timeout.
  ["ECONNREFUSED", "connection-failure"],
  ["ECONNRESET", "connection-failure"],
  ["ETIMEDOUT", "connection-failure"],
  ["ENOTFOUND", "connection-failure"],
  ["EAI_AGAIN", "connection-failure"],
  ["57P01", "connection-failure"],
  ["57P03", "connection-failure"],
  ["53300", "connection-failure"],
  // @academy/db's PoolClientTimeoutError: a call the pool queued had no connected client when the
  // pool's connection timeout ran out. Every client staying busy gives it, and so does a database
  // that does not answer when the call was handed a new connection that had not opened. Neither
  // connection-failure nor a class naming the holders is true of both; classifyFailure's doc says
  // what to check first.
  ["POOL_CLIENT_TIMEOUT", "pool-timeout"],
  // @academy/db's QueryTimeoutError: no answer to a statement within the pool's query timeout
  // (20 s, createDb's default, which web keeps). A connection that died without a word and a
  // statement that waited too long for a lock both give it, so it is not connection-failure.
  ["QUERY_TIMEOUT", "query-timeout"],
]);

// SQLSTATE class 08: connection exceptions.
const CONNECTION_SQLSTATE = /^08[0-9A-Z]{3}$/;

function failureClassOf(code: string): LogFailureClass {
  if (CONNECTION_SQLSTATE.test(code)) return "connection-failure";
  return FAILURE_BY_CODE.get(code) ?? "other";
}

function constraintOf(constraint: string | undefined): LogConstraint {
  if (constraint === undefined) return "none";
  return LOG_CONSTRAINTS.find((listed) => listed === constraint) ?? "other";
}

/**
 * Reads only the code and constraint of the cause chain; the output is one of the closed values.
 *
 * What an operator reads during a database outage: work that starts after the database went away
 * logs connection-failure when its connect, its begin or a statement outside a transaction fails
 * with a connection code (class 08, or a connection-failure entry of FAILURE_BY_CODE); a wait for
 * a pool client that times out may log pool-timeout instead, as the paragraph below says. A
 * db.transaction whose connection is lost while it runs logs connection-failure too:
 * @academy/db rejects it with TransactionConnectionLostError, code 08006, when the pool client
 * emitted an `error` event while the transaction held it. pg emits that event when the socket
 * closes or fails or the server sends an error outside a query; a statement that fails on a live
 * connection rejects without it, and the transaction callback's own error is never wrapped, so a
 * writer bug in the callback on a connection that stays alive through the rollback keeps its own
 * code or has none. A statement outside a transaction whose connection is lost while it runs (a
 * crash restart, an immediate shutdown, a killed backend, a lost socket) logs connection-failure
 * the same way: @academy/db puts StatementConnectionLostError, code 08006, under Drizzle's error
 * when the rejection is the error its pool client emitted; a terminate or a fast shutdown rejects
 * it with the server's 57P01. A connection-failure of a transaction the server ended for idling
 * (createDb's idle-in-transaction timeout) may come with no 25P03 in web's log; the db container's
 * log names the timeout.
 *
 * A wait for a connection ends at the pool's connection timeout (createDb's default, 5 s, which
 * web keeps). A call the pool did not queue, whose new connection did not open within it, logs
 * connection-failure, from the 08001 of @academy/db's PoolConnectTimeoutError. A call the pool
 * queued that had no connected client by then logs pool-timeout, from PoolClientTimeoutError:
 * every client stayed busy, or the new connection the pool opened for the call did not open. The
 * pool queues every call while it has an idle client, which it keeps for 10 s after its last use
 * (pg-pool's idle timeout), so a database that stops answering can log pool-timeout and no
 * connection-failure at all. On pool-timeout, check the database first (pg_isready, or a
 * statement from outside this process); if it answers, the clients were held by a stalled
 * transaction (the server ends one after 10 s, createDb's idle-in-transaction timeout, so later
 * than this wait), by statements waiting for its locks, by statements that wait for the query
 * timeout, such as on a connection that died without web noticing, or by more concurrent work than
 * the pool's clients serve within the timeout.
 *
 * A statement with no answer 20 s after it was issued (the pool's query timeout, createDb's
 * default, which web keeps) logs query-timeout; a db.transaction logs it when the rollback queued
 * behind such a statement gives up too, up to 20 s later, or when its COMMIT gave up and then
 * applied. It is a connection that died without web noticing (the db container's log then has
 * nothing at that time for a statement outside a transaction, and the idle-in-transaction timeout's
 * FATAL line for a transaction) or a statement that waited for a lock that long (pg_stat_activity
 * shows it still waiting; an autocommit write can still apply). The pool closes that connection,
 * except after a COMMIT that answered within its rollback's 20 s, but the server keeps the session
 * until the lock comes or its TCP gives up, outside every pool, so after query-timeout records
 * count the sessions in pg_stat_activity: they add up toward the server's max_connections. A
 * statement of the transaction callback that ends after its 20 s, and whose rollback then answers
 * within its own 20 s, rejects with its own error and no code and logs other; a COMMIT that ends
 * after its 20 s but within its rollback's 20 s rejects with QueryTimeoutError although it applied.
 *
 * Logged as other: an error a caller rewraps without its code.
 */
export function classifyFailure(error: unknown): ClassifiedFailure {
  const coded = dbErrorConstraint(error);
  if (coded === undefined) return { failure: "other", constraint: "none" };
  return { failure: failureClassOf(coded.code), constraint: constraintOf(coded.constraint) };
}

const WARN_EVENTS: ReadonlySet<CheckRunLogEvent> = new Set<CheckRunLogEvent>([
  "result-discarded",
  "result-retry",
  "finish-rows-missing",
  "deadline-attempt-gone",
  "deadline-waiting",
  "mentor-failed",
  "capture-skipped-deletion",
]);

export function checkRunLogLevel(event: CheckRunLogEvent): "warn" | "error" {
  return WARN_EVENTS.has(event) ? "warn" : "error";
}

// A Record over the union, so a new event fails to compile here until the formatter knows it.
const KNOWN_EVENTS: Readonly<Record<CheckRunLogEvent, true>> = {
  "start-failed": true,
  "result-discarded": true,
  "result-retry": true,
  "result-lost": true,
  "finish-rows-missing": true,
  "finish-failed": true,
  "listener-failed": true,
  "deadline-attempt-gone": true,
  "deadline-attempt-unfinishable": true,
  "deadline-failed": true,
  "deadline-given-up": true,
  "deadline-waiting": true,
  "service-fault": true,
  "service-refused": true,
  "driver-failed": true,
  "capture-fault": true,
  "capture-refused": true,
  "capture-store-failed": true,
  "capture-skipped-deletion": true,
  "capture-deletion-read-failed": true,
  "mentor-failed": true,
};
const FAILURE_CLASS_SET: ReadonlySet<unknown> = new Set<unknown>(LOG_FAILURE_CLASSES);
const CONSTRAINT_SET: ReadonlySet<unknown> = new Set<unknown>(LOG_CONSTRAINTS);
const FAULT_SET: ReadonlySet<unknown> = new Set<unknown>([...STREAM_FAULTS, ...CAPTURE_FAULTS]);
// One `reason` field serves two events, and the formatter checks it against both unions together,
// not against its event's own.
const REASON_SET: ReadonlySet<unknown> = new Set<unknown>([
  ...UNFINISHABLE_REASONS,
  ...MENTOR_FAILURE_REASONS,
]);
// The RFC 9110 status range. Both clients pass `statusCode ?? 0` for an answer with no code, which
// therefore prints "?".
const HTTP_STATUS_MIN = 100;
const HTTP_STATUS_MAX = 599;
// The lesson-schema slug, which course, lesson and check ids satisfy. Error text holds a space, a
// colon or an upper-case letter, so it fails the pattern even when it sits in an id field.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PLACEHOLDER = "?";

const isEvent = (value: unknown): boolean =>
  typeof value === "string" && Object.hasOwn(KNOWN_EVENTS, value);
const isSlug = (value: unknown): boolean => typeof value === "string" && SLUG.test(value);
const isCount = (value: unknown): boolean =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isFailureClass = (value: unknown): boolean => FAILURE_CLASS_SET.has(value);
const isConstraint = (value: unknown): boolean => CONSTRAINT_SET.has(value);
const isFault = (value: unknown): boolean => FAULT_SET.has(value);
const isReason = (value: unknown): boolean => REASON_SET.has(value);
const isBoolean = (value: unknown): boolean => typeof value === "boolean";
const isHttpStatus = (value: unknown): boolean =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= HTTP_STATUS_MIN &&
  value <= HTTP_STATUS_MAX;

const FIELDS = [
  ["courseId", "course", isSlug],
  ["lessonId", "lesson", isSlug],
  ["checkId", "check", isSlug],
  ["missingCount", "missing", isCount],
  ["fault", "fault", isFault],
  ["hasStarted", "started", isBoolean],
  ["httpStatus", "status", isHttpStatus],
  ["failure", "failure", isFailureClass],
  ["constraint", "constraint", isConstraint],
  ["reason", "reason", isReason],
  ["costMicroUsd", "cost-micro-usd", isCount],
] as const;

/**
 * Trusts no type, because a record typed `any` passes the compiler: it reads only the listed own data
 * properties, each once into a local (a getter is never called), and prints a value only when it is
 * in its closed set or shape, "?" otherwise.
 */
export function formatCheckRunLogLine(record: CheckRunLogRecord): string {
  const event: unknown = Object.getOwnPropertyDescriptor(record, "event")?.value;
  let line = `web: check run ${isEvent(event) ? String(event) : PLACEHOLDER}`;
  for (const [field, label, isShown] of FIELDS) {
    const descriptor = Object.getOwnPropertyDescriptor(record, field);
    if (descriptor === undefined) continue;
    const value: unknown = descriptor.value;
    if (field === "constraint" && value === "none") continue;
    line += ` ${label}=${isShown(value) ? String(value) : PLACEHOLDER}`;
  }
  return line;
}
