import { attempts, checkResults, type Database } from "@academy/db";
import { and, eq, sql } from "drizzle-orm";
import { type DbTransaction, includedChecks, StoredFactError } from "../progress/facts";
import { applyLessonOutcome, type OutcomeTarget } from "../progress/outcome-writer";
import {
  aggregateAttemptStatus,
  classifyResult,
  type GraderEnd,
  type IncludedCheck,
  type PlatformStopReason,
} from "../progress/rules";
import type { CheckKind } from "../progress/shipped-kinds";
import { toAttemptEnd } from "./finish";
import { START_LOCK_TIMEOUT_MS } from "./lock";
import type { AttemptEnd, CommittedResult } from "./registry";

// Finishes a running attempt without waiting for its grader results, in one READ COMMITTED
// transaction per attempt: a row for every rowless included check, the aggregate status,
// applyLessonOutcome last. The startup sweep and the run deadline share it and differ only in how
// they label a rowless check.

/**
 * The holders this transaction can wait on (a result commit, a finish, the startup recompute,
 * another stale finish) are short DB-only transactions, the same kind the start's bound is for.
 */
export const STALE_FINISH_LOCK_TIMEOUT_MS = START_LOCK_TIMEOUT_MS;

/** A CheckRun satisfies it structurally. */
export type StaleAttemptTarget = OutcomeTarget & { readonly attemptId: string };

/** The ends a stale finish gives an included check that has no row. */
export type RowlessEnd =
  | Extract<GraderEnd, { end: "no-result" }>
  | { end: "platform-stop"; reason: Extract<PlatformStopReason, "web-restart" | "run-deadline"> };

export type RowlessLabeller = (checkId: string) => RowlessEnd;

/** No call of the running code can finish the attempt. */
export type UnfinishableReason = "no-included-checks" | "unknown-stored-kind";

export type StaleFinishDecision =
  | { kind: "finished"; end: AttemptEnd; inserted: readonly CommittedResult[] }
  | { kind: "already-finished"; end: AttemptEnd }
  | { kind: "attempt-gone" }
  | { kind: "unfinishable"; reason: UnfinishableReason };

/** Unreachable: the insert either wrote the check's row or skipped one that was committed. */
class StaleRowMissingError extends Error {
  constructor(
    readonly attemptId: string,
    readonly checkId: string,
  ) {
    super(`attempt ${attemptId} has no row for check ${checkId} after its stale finish insert`);
    this.name = "StaleRowMissingError";
  }
}

/**
 * The UPDATE of the locked running attempt returned no row, as a BEFORE trigger returning NULL
 * makes it.
 */
class StaleUpdateSkippedError extends Error {
  constructor(readonly attemptId: string) {
    super(`the stale finish update of attempt ${attemptId} returned no row`);
    this.name = "StaleUpdateSkippedError";
  }
}

type IncludedSet =
  | { kind: "included"; checks: readonly [IncludedCheck, ...IncludedCheck[]] }
  | { kind: "unfinishable"; reason: UnfinishableReason };

/**
 * The stored arrays are the included set (ADR-0007 rule 5), so the sweep needs no CheckRun. No
 * included check, or a stored kind this code does not know: no call of this code can finish the
 * attempt, so the caller gets a decision it can tell from a failure; a hand change of the row, or a
 * web image that knows the kind, clears it.
 */
function narrowIncluded(
  attemptId: string,
  ids: readonly string[],
  kinds: readonly string[],
): IncludedSet {
  let checks: IncludedCheck[];
  try {
    checks = includedChecks(attemptId, ids, kinds);
  } catch (error: unknown) {
    if (error instanceof StoredFactError)
      return { kind: "unfinishable", reason: "unknown-stored-kind" };
    throw error;
  }
  const [first, ...rest] = checks;
  if (first === undefined) return { kind: "unfinishable", reason: "no-included-checks" };
  return { kind: "included", checks: [first, ...rest] };
}

async function readNotRunning(tx: DbTransaction, attemptId: string): Promise<StaleFinishDecision> {
  const [stored] = await tx
    .select({ status: attempts.status, finishedAt: attempts.finishedAt })
    .from(attempts)
    .where(eq(attempts.id, attemptId));
  if (stored === undefined) return { kind: "attempt-gone" };
  return { kind: "already-finished", end: toAttemptEnd(attemptId, stored) };
}

async function insertRowless(
  tx: DbTransaction,
  attemptId: string,
  checks: readonly IncludedCheck[],
  label: RowlessLabeller,
): Promise<CommittedResult[]> {
  const rows = checks.map((check) => ({
    checkId: check.checkId,
    checkKind: check.checkKind,
    ...classifyResult(label(check.checkId)),
    message: null,
  }));
  // A row for every included check: DO NOTHING keeps a committed result, and waits for one whose
  // insert is still in flight. The target is the primary key, so no other conflict is swallowed.
  const returned = await tx
    .insert(checkResults)
    .values(rows.map((row) => ({ attemptId, ...row })))
    .onConflictDoNothing({ target: [checkResults.attemptId, checkResults.checkId] })
    .returning({ checkId: checkResults.checkId, createdAt: checkResults.createdAt });
  const createdAtByCheck = new Map(returned.map((row) => [row.checkId, row.createdAt]));
  return rows.flatMap((row) => {
    const finishedAt = createdAtByCheck.get(row.checkId);
    return finishedAt === undefined ? [] : [{ ...row, finishedAt }];
  });
}

async function aggregateStoredRows(
  tx: DbTransaction,
  attemptId: string,
  checks: readonly [IncludedCheck, ...IncludedCheck[]],
): Promise<AttemptEnd> {
  const rows = await tx
    .select({ checkId: checkResults.checkId, status: checkResults.status })
    .from(checkResults)
    .where(eq(checkResults.attemptId, attemptId));
  const statusByCheck = new Map(rows.map((row) => [row.checkId, row.status]));
  const statusOf = (check: IncludedCheck) => {
    const status = statusByCheck.get(check.checkId);
    if (status === undefined) throw new StaleRowMissingError(attemptId, check.checkId);
    return status;
  };
  const [first, ...rest] = checks;
  // No status guard: the row is locked and was read running in this transaction.
  const [updated] = await tx
    .update(attempts)
    .set({
      status: aggregateAttemptStatus([statusOf(first), ...rest.map(statusOf)]),
      finishedAt: sql`now()`,
    })
    .where(eq(attempts.id, attemptId))
    .returning({ status: attempts.status, finishedAt: attempts.finishedAt });
  if (updated === undefined) throw new StaleUpdateSkippedError(attemptId);
  return toAttemptEnd(attemptId, updated);
}

async function decideStaleFinish(
  tx: DbTransaction,
  target: StaleAttemptTarget,
  labelRowless: () => RowlessLabeller,
  shippedKinds: ReadonlySet<CheckKind>,
): Promise<StaleFinishDecision> {
  // First, so it bounds every lock wait below. SET takes no bind parameter; set_config with
  // is_local true is SET LOCAL, in force for every later statement of the transaction.
  await tx.execute(
    sql`SELECT set_config('lock_timeout', ${`${STALE_FINISH_LOCK_TIMEOUT_MS}ms`}, true)`,
  );
  // Under READ COMMITTED a row lock that waited re-checks the WHERE on the committed row version,
  // so a finish or a deletion that committed meanwhile is seen here and nothing is written twice.
  const [locked] = await tx
    .select({
      includedCheckIds: attempts.includedCheckIds,
      includedCheckKinds: attempts.includedCheckKinds,
    })
    .from(attempts)
    .where(and(eq(attempts.id, target.attemptId), eq(attempts.status, "running")))
    .for("no key update");
  // No write and no applyLessonOutcome: rule 7(a) asks for it only where results are inserted or an
  // attempt is set final.
  if (locked === undefined) return readNotRunning(tx, target.attemptId);

  const included = narrowIncluded(
    target.attemptId,
    locked.includedCheckIds,
    locked.includedCheckKinds,
  );
  if (included.kind === "unfinishable") return included;
  const inserted = await insertRowless(tx, target.attemptId, included.checks, labelRowless());
  const end = await aggregateStoredRows(tx, target.attemptId, included.checks);
  await applyLessonOutcome(tx, target, shippedKinds);
  return { kind: "finished", end, inserted };
}

/**
 * Finishes a running attempt with a row for every rowless included check, labelled by
 * `labelRowless()`, which is called once, after the attempt row is locked and read running.
 * Rejects on every failure the decision does not name, after the transaction rolled back. `target`
 * must come from the attempt row (the sweep) or from the start that wrote it (the deadline's
 * CheckRun), never from a request: nothing here checks its user, course or lesson against the
 * locked row (ADR-0007 item 16).
 */
export async function finishStaleAttempt(
  db: Database,
  target: StaleAttemptTarget,
  labelRowless: () => RowlessLabeller,
  shippedKinds: ReadonlySet<CheckKind>,
): Promise<StaleFinishDecision> {
  return db.transaction((tx) => decideStaleFinish(tx, target, labelRowless, shippedKinds), {
    isolationLevel: "read committed",
  });
}
