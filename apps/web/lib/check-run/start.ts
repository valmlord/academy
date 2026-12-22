import { attempts, type Database } from "@academy/db";
import type { Lesson } from "@academy/lesson-schema/schema";
import { and, eq } from "drizzle-orm";
import { isPracticeLockedBy, readStoredStatus } from "../progress/check-state";
import { type DbTransaction, type LessonKey, loadLessonFacts } from "../progress/facts";
import { insertLessonStarted } from "../progress/lesson-started";
import type { OutcomeTarget } from "../progress/outcome-writer";
import {
  type AttemptFact,
  composeRun,
  evaluateLesson,
  type IncludedCheck,
  isRunAttempt,
  type LessonEvaluation,
} from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { lockCheckRunLesson } from "./lock";
import { type CheckRunLog, classifyFailure } from "./log";
import type { CheckRunRegistry } from "./registry";

/** The handle later calls of one run take; `lesson` is the one parsed at the start. */
export interface CheckRun {
  attemptId: string;
  userId: string;
  courseId: string;
  lesson: Lesson;
  includedChecks: readonly IncludedCheck[];
  startedAt: Date;
  /**
   * The latest `started_at` among the lesson's earlier runs, whatever their status, read under the
   * lesson lock: the `since` of the run's transcript capture. A quiz send's record is not a run and is
   * skipped, so a quiz answered between two runs does not shrink the window. Null for the first run.
   */
  previousStartedAt: Date | null;
}

export type StartOutcome =
  | { kind: "started"; run: CheckRun }
  | { kind: "check-running"; runningAttemptId: string }
  | { kind: "refused"; reason: StartRefusalReason }
  | { kind: "start-failed"; reason?: StartFailureReason };

export type StartRefusalReason = "no-check-in-next-run" | "practice-locked";

export type StartFailureReason = "environment-maintenance";

export type AttemptPlan =
  | { kind: "insert"; includedCheckIds: string[]; includedCheckKinds: CheckKind[] }
  | { kind: "refused"; reason: "no-check-in-next-run" };

export interface StartDeps {
  registry: CheckRunRegistry;
  log: CheckRunLog;
  shippedKinds?: ReadonlySet<CheckKind>;
}

export interface MaintenanceView {
  /**
   * Whether a restart or reset of the lesson is in progress in this process
   * (lib/workspace/maintenance.ts).
   */
  isSet(key: LessonKey): boolean;
}

export type StartCheckRunDeps = StartDeps & { maintenance: MaintenanceView };

/** The lesson schema refuses duplicate check ids at parse; the writer refuses them again. */
export class DuplicateIncludedCheckError extends Error {
  constructor(readonly checkId: string) {
    super(`check ${checkId} is included in the run more than once`);
    this.name = "DuplicateIncludedCheckError";
  }
}

/** An INSERT ... RETURNING of one row that returned none: the driver and the database disagree. */
class AttemptNotReturnedError extends Error {
  constructor(
    readonly courseId: string,
    readonly lessonId: string,
  ) {
    super(`the attempt insert for ${courseId}/${lessonId} returned no row`);
    this.name = "AttemptNotReturnedError";
  }
}

/**
 * The start of the newest earlier run, the `since` of the next run's transcript capture. The attempts come
 * in started_at order, as loadLessonFacts reads them. A quiz send's record is skipped: it is not a run, and
 * taking its start would leave the terminal input typed before it out of the next run's transcript.
 */
export function previousRunStartedAt(attempts: readonly AttemptFact[]): Date | null {
  return attempts.findLast(isRunAttempt)?.startedAt ?? null;
}

/** The included set of the next run in composeRun's order, or its refusal. */
export function planAttempt(evaluation: LessonEvaluation): AttemptPlan {
  const plan = composeRun(evaluation);
  if (plan.kind === "refused") return plan;
  const seen = new Set<string>();
  for (const { checkId } of plan.includedChecks) {
    if (seen.has(checkId)) throw new DuplicateIncludedCheckError(checkId);
    seen.add(checkId);
  }
  return {
    kind: "insert",
    includedCheckIds: plan.includedChecks.map((check) => check.checkId),
    includedCheckKinds: plan.includedChecks.map((check) => check.checkKind),
  };
}

type StartDecision =
  | { kind: "inserted"; run: CheckRun }
  | { kind: "check-running"; runningAttemptId: string }
  | { kind: "refused"; reason: StartRefusalReason }
  | { kind: "running-attempt-gone" }
  | { kind: "maintenance" };

function lessonKey(target: OutcomeTarget): LessonKey {
  return { userId: target.userId, courseId: target.courseId, lessonId: target.lesson.id };
}

async function decideInTransaction(
  tx: DbTransaction,
  target: OutcomeTarget,
  shippedKinds: ReadonlySet<CheckKind>,
  maintenance: MaintenanceView,
): Promise<StartDecision> {
  const key = lessonKey(target);
  await lockCheckRunLesson(tx, key);
  // Under the lock, because the restart or reset guard marks the lesson before its COMMIT, so a start
  // granted the lock after that COMMIT sees the mark (#377 design D1).
  if (maintenance.isSet(key)) return { kind: "maintenance" };
  const facts = await loadLessonFacts(tx, key);
  // hasProgressRow only feeds derivedOutcome, which the start does not read.
  const evaluation = evaluateLesson({
    checks: target.lesson.checks,
    shippedKinds,
    hasProgressRow: true,
    ...facts,
  });
  // Under the lock, so the gate sees every quiz send committed before it (ADR-0015 item 3).
  const stored = await readStoredStatus(tx, key);
  if (
    isPracticeLockedBy({
      lesson: target.lesson,
      shippedKinds,
      stored,
      attempts: facts.attempts,
      evaluation,
    })
  ) {
    return { kind: "refused", reason: "practice-locked" };
  }
  // A running attempt answers before the plan: its committed results can close every included check
  // (a limit reached by a counted failure), and the plan would then refuse a run still in progress.
  if (evaluation.runningAttemptId !== null) {
    return { kind: "check-running", runningAttemptId: evaluation.runningAttemptId };
  }
  const plan = planAttempt(evaluation);
  if (plan.kind === "refused") return plan;
  // The lock's lock_timeout is still in force, so it bounds these two inserts too.
  await insertLessonStarted(tx, key);
  const [row] = await tx
    .insert(attempts)
    .values({
      ...key,
      includedCheckIds: plan.includedCheckIds,
      includedCheckKinds: plan.includedCheckKinds,
    })
    .returning({ id: attempts.id, startedAt: attempts.startedAt });
  if (row === undefined) throw new AttemptNotReturnedError(key.courseId, key.lessonId);
  // planAttempt builds both arrays from one list, so they are equally long; flatMap only narrows the
  // index access.
  const includedChecks = plan.includedCheckIds.flatMap((checkId, position) => {
    const checkKind = plan.includedCheckKinds[position];
    return checkKind === undefined ? [] : [{ checkId, checkKind }];
  });
  return {
    kind: "inserted",
    run: {
      attemptId: row.id,
      userId: key.userId,
      courseId: key.courseId,
      lesson: target.lesson,
      includedChecks,
      startedAt: row.startedAt,
      // loadLessonFacts ran before this run's insert.
      previousStartedAt: previousRunStartedAt(facts.attempts),
    },
  };
}

async function readRunningAttemptId(db: Database, key: LessonKey): Promise<string | null> {
  const [row] = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(
      and(
        eq(attempts.userId, key.userId),
        eq(attempts.courseId, key.courseId),
        eq(attempts.lessonId, key.lessonId),
        eq(attempts.status, "running"),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

async function decideStart(
  db: Database,
  target: OutcomeTarget,
  shippedKinds: ReadonlySet<CheckKind>,
  maintenance: MaintenanceView,
): Promise<StartDecision> {
  try {
    return await db.transaction(
      (tx) => decideInTransaction(tx, target, shippedKinds, maintenance),
      { isolationLevel: "read committed" },
    );
  } catch (error: unknown) {
    const { failure, constraint } = classifyFailure(error);
    if (failure !== "unique-violation" || constraint !== "attempts_one_running_idx") throw error;
  }
  // Practically unreachable: only a writer that inserts a running attempt without the lesson lock
  // reaches this unique violation. The read stays out of the catch above and is awaited, so its own
  // rejection reaches startCheckRun's catch like any other failure and no raw error escapes the start.
  const runningAttemptId = await readRunningAttemptId(db, lessonKey(target));
  return runningAttemptId === null
    ? { kind: "running-attempt-gone" }
    : { kind: "check-running", runningAttemptId };
}

/**
 * Starts a run in one READ COMMITTED transaction under the lesson lock. Every failure ends in one
 * start-failed record and the start-failed outcome; the rollback leaves no attempt and no progress
 * row, unless the COMMIT applied although the transaction rejected: the attempt is then `running`
 * with no run driver and no run deadline until the startup sweep of a later web start at which its
 * lesson is visible, or until it is finished by hand (ADR-0007, #454 residual). A lesson under
 * restart or reset answers start-failed with reason environment-maintenance and writes no record.
 * A lesson whose practice is locked (ADR-0015 item 3) is refused with practice-locked and writes
 * nothing.
 */
export async function startCheckRun(
  db: Database,
  target: OutcomeTarget,
  deps: StartCheckRunDeps,
): Promise<StartOutcome> {
  let decision: StartDecision;
  try {
    decision = await decideStart(
      db,
      target,
      deps.shippedKinds ?? SHIPPED_CHECK_KINDS,
      deps.maintenance,
    );
  } catch (error: unknown) {
    deps.log({
      event: "start-failed",
      courseId: target.courseId,
      lessonId: target.lesson.id,
      ...classifyFailure(error),
    });
    return { kind: "start-failed" };
  }
  switch (decision.kind) {
    case "inserted":
      // After the commit and outside the catch above.
      deps.registry.openAttempt(decision.run.attemptId);
      return { kind: "started", run: decision.run };
    case "running-attempt-gone":
      // The conflicting attempt left running before the read: nothing failed, so no record.
      return { kind: "start-failed" };
    case "maintenance":
      // A start that cannot happen (R34-12): nothing failed, so no record.
      return { kind: "start-failed", reason: "environment-maintenance" };
    default:
      return decision;
  }
}
