import { type CheckResultStatus, checkResults, type Database } from "@academy/db";
import { applyLessonOutcome } from "../progress/outcome-writer";
import { classifyResult, type GraderEnd } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { type ClassifiedFailure, classifyFailure } from "./log";
import { normaliseGraderMessage } from "./message";
import type { CommittedResult } from "./registry";
import type { CheckRun, StartDeps } from "./start";

// Commits one check's result in its own READ COMMITTED transaction, with applyLessonOutcome last, and
// tells the registry only after that transaction resolved. The transaction and its catch live in
// tryCommit, which returns a closed value: no error object reaches the code that logs or calls the
// registry, and the registry calls sit outside every catch by construction.

/**
 * An end whose stored result is already decided (kind-ends.ts): the writer stores its fields as
 * they are and does not run classifyResult on it. Only this end sets `score`, `cost_usd` and
 * `is_budget_exhausted`.
 */
export interface GradedEnd {
  end: "graded";
  status: CheckResultStatus;
  message: string | null;
  rawError: string | null;
  score: number | null;
  /** numeric(12,6) as a decimal string, as pg returns the column. */
  costUsd: string | null;
  /** True only for a hidden-task budget stop, with status `failed` (the column's check constraint). */
  isBudgetExhausted: boolean;
}

/**
 * `stdout` lives only on `exit`: the message of an exit result is its normalised stdout. A graded
 * end carries its own message; no other end has one.
 */
export type CheckEnd =
  | Exclude<GraderEnd, { end: "exit" }>
  | { end: "exit"; exitCode: number; stdout: string }
  | GradedEnd;

export type ResultOutcome =
  | { kind: "committed"; result: CommittedResult }
  | { kind: "discarded" }
  | { kind: "lost" };

/**
 * The check id is not one of the run's included checks: a caller bug. On this path the lookup failed,
 * so `checkId` is the caller's argument and has not passed the lesson's slug check. A caller must not
 * print this error, its message or its `checkId`; it may test `instanceof` and log a closed record.
 */
export class UnknownRunCheckError extends Error {
  constructor(readonly checkId: string) {
    super(`check ${checkId} is not included in this run`);
    this.name = "UnknownRunCheckError";
  }
}

/** An INSERT ... RETURNING of one row that returned none: the driver and the database disagree. */
class ResultNotReturnedError extends Error {
  constructor(readonly checkId: string) {
    super(`the result insert for check ${checkId} returned no row`);
    this.name = "ResultNotReturnedError";
  }
}

/**
 * The columns the writer sets besides the attempt id and the graded columns; it never sets
 * created_at or details.
 */
type ResultRow = Omit<CommittedResult, "finishedAt">;

/**
 * Written to the row only, never into CommittedResult, so the registry, the stream and the browser
 * views never carry a score or the budget flag (ADR-0009 as amended by #101); the stored read
 * carries the flag.
 */
interface GradedColumns {
  score: number | null;
  costUsd: string | null;
  isBudgetExhausted: boolean;
}

const NOT_GRADED: GradedColumns = { score: null, costUsd: null, isBudgetExhausted: false };

type TryResult =
  | { kind: "committed"; finishedAt: Date }
  | { kind: "duplicate" }
  | { kind: "failed"; failure: ClassifiedFailure };

async function tryCommit(
  db: Database,
  run: CheckRun,
  row: ResultRow,
  graded: GradedColumns,
  shippedKinds: ReadonlySet<CheckKind>,
): Promise<TryResult> {
  try {
    const finishedAt = await db.transaction(
      async (tx) => {
        const [inserted] = await tx
          .insert(checkResults)
          .values({ attemptId: run.attemptId, ...row, ...graded })
          .returning({ createdAt: checkResults.createdAt });
        if (inserted === undefined) throw new ResultNotReturnedError(row.checkId);
        await applyLessonOutcome(tx, run, shippedKinds);
        return inserted.createdAt;
      },
      { isolationLevel: "read committed" },
    );
    return { kind: "committed", finishedAt };
  } catch (error: unknown) {
    const failure = classifyFailure(error);
    // The check's row is already stored, by another writer or, on the retry, by this call's first
    // try whose COMMIT applied although the try rejected. The stored row stands, so nothing is
    // retried.
    if (failure.failure === "unique-violation" && failure.constraint === "check_results_pkey") {
      return { kind: "duplicate" };
    }
    return { kind: "failed", failure };
  }
}

/**
 * Commits the result of one included check. A first try that fails, its COMMIT included, is retried
 * once with a NULL message and the same status: the message is the only field a retry can drop, and a
 * message the database refuses is one of the failures. A row that is already stored is discarded on
 * either try, with no retry. `committed` is the only outcome that streams an event. A listener that
 * throws or rejects in `recordResult` is removed and logged as listener-failed; the call still returns
 * its outcome.
 */
export async function commitCheckResult(
  db: Database,
  run: CheckRun,
  checkId: string,
  end: CheckEnd,
  deps: StartDeps,
): Promise<ResultOutcome> {
  // Every later use takes the run's entry, so a logged id comes from the parsed lesson.
  const included = run.includedChecks.find((check) => check.checkId === checkId);
  if (included === undefined) throw new UnknownRunCheckError(checkId);
  const shippedKinds = deps.shippedKinds ?? SHIPPED_CHECK_KINDS;
  const ids = { checkId: included.checkId, checkKind: included.checkKind };
  let row: ResultRow;
  let graded = NOT_GRADED;
  if (end.end === "graded") {
    const { status, message, rawError, score, costUsd, isBudgetExhausted } = end;
    row = { ...ids, status, isFormatError: false, message, rawError };
    graded = { score, costUsd, isBudgetExhausted };
  } else {
    row = {
      ...ids,
      ...classifyResult(end),
      message: end.end === "exit" ? normaliseGraderMessage(end.stdout) : null,
    };
  }

  let tried = await tryCommit(db, run, row, graded, shippedKinds);
  if (tried.kind === "failed") {
    deps.log({
      event: "result-retry",
      courseId: run.courseId,
      lessonId: run.lesson.id,
      checkId: included.checkId,
      ...tried.failure,
    });
    row = { ...row, message: null };
    tried = await tryCommit(db, run, row, graded, shippedKinds);
  }

  switch (tried.kind) {
    case "committed": {
      const result: CommittedResult = { ...row, finishedAt: tried.finishedAt };
      deps.registry.recordResult(run.attemptId, result);
      return { kind: "committed", result };
    }
    case "duplicate":
      deps.registry.releaseCheck(run.attemptId, included.checkId);
      deps.log({
        event: "result-discarded",
        courseId: run.courseId,
        lessonId: run.lesson.id,
        checkId: included.checkId,
      });
      return { kind: "discarded" };
    case "failed":
      // The check stays running and started in the registry, and the attempt stays running.
      deps.log({
        event: "result-lost",
        courseId: run.courseId,
        lessonId: run.lesson.id,
        checkId: included.checkId,
        ...tried.failure,
      });
      return { kind: "lost" };
  }
}
