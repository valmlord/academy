import { type AttemptStatus, attempts, checkResults, type Database } from "@academy/db";
import { and, eq, sql } from "drizzle-orm";
import type { DbTransaction } from "../progress/facts";
import { applyLessonOutcome } from "../progress/outcome-writer";
import { aggregateAttemptStatus, FinishedAttemptWithoutEndError } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { classifyFailure } from "./log";
import type { AttemptEnd } from "./registry";
import type { CheckRun, StartDeps } from "./start";

// Sets a run's attempt final in one READ COMMITTED transaction, with applyLessonOutcome last, and
// sends the end event only after that transaction resolved. The decision is made inside the
// transaction from the rows it reads, so the writer keeps no state between calls.

export type FinishOutcome =
  | { kind: "finished"; end: AttemptEnd }
  | { kind: "already-finished"; end: AttemptEnd }
  | { kind: "rows-missing"; missingCheckIds: string[] }
  | { kind: "finish-failed" };

/** Reached only when the attempt is deleted between the row read and the re-read of its end. */
class AttemptNotFoundError extends Error {
  constructor(readonly attemptId: string) {
    super(`attempt ${attemptId} has no row at its finish`);
    this.name = "AttemptNotFoundError";
  }
}

/** The guarded UPDATE skipped a row that still reads running: no end exists to report. */
class AttemptStillRunningError extends Error {
  constructor(readonly attemptId: string) {
    super(`attempt ${attemptId} matched no running row at its finish but reads running`);
    this.name = "AttemptStillRunningError";
  }
}

/** Unreachable while the start refuses an empty run; the aggregate needs at least one status. */
class EmptyCheckRunError extends Error {
  constructor(readonly attemptId: string) {
    super(`attempt ${attemptId} includes no check to finish`);
    this.name = "EmptyCheckRunError";
  }
}

type FinishDecision =
  | { kind: "finished"; end: AttemptEnd }
  | { kind: "already-finished"; end: AttemptEnd }
  | { kind: "rows-missing"; missingCheckIds: string[] };

interface StoredEnd {
  status: AttemptStatus;
  finishedAt: Date | null;
}

/**
 * Narrows a stored attempt row to its end without an assertion. Called inside the transaction, so a
 * throw rolls it back and ends in finish-failed rather than in an invented end.
 */
export function toAttemptEnd(attemptId: string, row: StoredEnd): AttemptEnd {
  if (row.status === "running") throw new AttemptStillRunningError(attemptId);
  if (row.finishedAt === null) throw new FinishedAttemptWithoutEndError(attemptId);
  return { status: row.status, finishedAt: row.finishedAt };
}

async function readStoredEnd(tx: DbTransaction, attemptId: string): Promise<StoredEnd> {
  const [stored] = await tx
    .select({ status: attempts.status, finishedAt: attempts.finishedAt })
    .from(attempts)
    .where(eq(attempts.id, attemptId));
  if (stored === undefined) throw new AttemptNotFoundError(attemptId);
  return stored;
}

async function decideFinish(
  tx: DbTransaction,
  run: CheckRun,
  shippedKinds: ReadonlySet<CheckKind>,
): Promise<FinishDecision> {
  const rows = await tx
    .select({ checkId: checkResults.checkId, status: checkResults.status })
    .from(checkResults)
    .where(eq(checkResults.attemptId, run.attemptId));
  const statusByCheck = new Map(rows.map((row) => [row.checkId, row.status]));
  // Finishing with a rowless check would make readers count it as a failure even if it never
  // started, and only a started check may count; so the finish waits for every row and inserts none.
  const missingCheckIds = run.includedChecks
    .filter((check) => !statusByCheck.has(check.checkId))
    .map((check) => check.checkId);
  if (missingCheckIds.length > 0) return { kind: "rows-missing", missingCheckIds };

  const statuses = run.includedChecks.flatMap((check) => {
    const status = statusByCheck.get(check.checkId);
    return status === undefined ? [] : [status];
  });
  const [first, ...rest] = statuses;
  if (first === undefined) throw new EmptyCheckRunError(run.attemptId);
  const [updated] = await tx
    .update(attempts)
    .set({ status: aggregateAttemptStatus([first, ...rest]), finishedAt: sql`now()` })
    .where(and(eq(attempts.id, run.attemptId), eq(attempts.status, "running")))
    .returning({ status: attempts.status, finishedAt: attempts.finishedAt });
  // No row updated. The attempt is no longer running when another writer or this writer's own
  // earlier call, whose COMMIT applied although the call rejected, finished it: its stored end
  // stands. If the attempt was deleted or the UPDATE skipped a row that still reads running, the
  // re-read or the guard throws and the transaction rolls back.
  const decision: FinishDecision =
    updated === undefined
      ? {
          kind: "already-finished",
          end: toAttemptEnd(run.attemptId, await readStoredEnd(tx, run.attemptId)),
        }
      : { kind: "finished", end: toAttemptEnd(run.attemptId, updated) };
  await applyLessonOutcome(tx, run, shippedKinds);
  return decision;
}

/**
 * Finishes the run with the aggregate status of its rows. Every failure of the transaction ends in one
 * finish-failed record and the finish-failed outcome, with no event and the registry entry kept; a
 * missing row ends in rows-missing with nothing written. Only finished and already-finished close the
 * entry; a listener that throws or rejects in `closeAttempt` is removed and logged as listener-failed,
 * and the call still returns its outcome.
 */
export async function finishCheckRun(
  db: Database,
  run: CheckRun,
  deps: StartDeps,
): Promise<FinishOutcome> {
  let decision: FinishDecision;
  try {
    decision = await db.transaction(
      (tx) => decideFinish(tx, run, deps.shippedKinds ?? SHIPPED_CHECK_KINDS),
      { isolationLevel: "read committed" },
    );
  } catch (error: unknown) {
    deps.log({
      event: "finish-failed",
      courseId: run.courseId,
      lessonId: run.lesson.id,
      ...classifyFailure(error),
    });
    return { kind: "finish-failed" };
  }
  switch (decision.kind) {
    case "rows-missing":
      deps.log({
        event: "finish-rows-missing",
        courseId: run.courseId,
        lessonId: run.lesson.id,
        missingCount: decision.missingCheckIds.length,
      });
      return decision;
    case "finished":
    case "already-finished":
      // After the commit and outside the catch above.
      deps.registry.closeAttempt(run.attemptId, decision.end);
      return decision;
  }
}
