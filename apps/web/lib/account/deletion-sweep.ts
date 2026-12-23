import { createDb, type Database } from "@academy/db";
import { describeDbError } from "../db-error";
import {
  dropAccountDeletion,
  dropAccountDeletionsOfExistingUsers,
  selectAccountDeletionsOfDeletedUsers,
} from "./deletion-record";

// The deletion of a user whose rows are gone is finished by this sweep: the record is dropped only after the files
// were removed again at least `settleMs` after the deletion started (ADR-0013 residual 7 as amended by #78).
export const DELETION_SWEEP_INTERVAL_MS = 5 * 60_000;
// A running beforeDelete makes at most (lessons + 1) workspace calls of REMOVE_TIMEOUT_MS (120 s) each: 72 x 120 s =
// 2 h 24 min with the 71 lessons of today's content. A record of a user who still exists and is older than a day
// belongs to no running deletion while the content has fewer than 719 lessons (86 400 s / 120 s - 1);
// deletion-sweep.test.ts fails when the content outgrows that.
export const EXISTING_USER_RECORD_MAX_AGE_MS = 24 * 60 * 60_000;
// Added to the longest bound web sets on a capture try or a PUT W (120 s each). It covers createDb's 20 s statement
// bound twice: the record's write can commit up to 20 s after its started_at, and a read that began before that
// commit can answer "not started" up to 20 s after it, before the try's own timer starts.
export const DELETION_SETTLE_MARGIN_MS = 60_000;

/** The age a deleted user's record must reach before the sweep's removal can be the last one (AC3). */
export function deletionSettleMs(bounds: {
  captureTimeoutMs: number;
  ensureTimeoutMs: number;
}): number {
  return Math.max(bounds.captureTimeoutMs, bounds.ensureTimeoutMs) + DELETION_SETTLE_MARGIN_MS;
}

export interface DeletionSweepDeps {
  databaseUrl: string;
  removeAll: (userId: string) => Promise<boolean>;
  settleMs: number;
  logError: (line: string) => void;
  logInfo: (line: string) => void;
}

export type SweepPassDeps = Omit<DeletionSweepDeps, "databaseUrl">;

export interface SweepTimers {
  set(fn: () => void, ms: number): void;
}

// Unreferenced, so a pending pass never keeps the process alive at shutdown.
const UNREFERENCED_TIMERS: SweepTimers = {
  set: (fn, ms) => {
    setTimeout(fn, ms).unref();
  },
};

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;

function logSweepFailed(deps: SweepPassDeps, error: unknown): void {
  deps.logError(`web: account deletion sweep failed: ${describeDbError(error)}`);
}

/** False when the statement failed, which is logged. */
async function dropRecordsOfExistingUsers(
  db: Database,
  deps: SweepPassDeps,
  minAgeMs: number,
): Promise<boolean> {
  let dropped: number;
  try {
    dropped = await dropAccountDeletionsOfExistingUsers(db, minAgeMs);
  } catch (error: unknown) {
    logSweepFailed(deps, error);
    return false;
  }
  if (dropped > 0) {
    deps.logInfo(
      `web: account deletion sweep: dropped ${dropped} record(s) of accounts that still exist`,
    );
  }
  return true;
}

/** One pass; never rejects. */
export async function sweepAccountDeletions(
  db: Database,
  deps: SweepPassDeps,
  existingUserMinAgeMs: number,
): Promise<void> {
  if (!(await dropRecordsOfExistingUsers(db, deps, existingUserMinAgeMs))) return;
  let removedCount = 0;
  let keptCount = 0;
  try {
    const userIds = await selectAccountDeletionsOfDeletedUsers(db, deps.settleMs);
    for (const userId of userIds) {
      if (!(await deps.removeAll(userId))) {
        keptCount += 1;
        continue;
      }
      try {
        await dropAccountDeletion(db, userId);
        removedCount += 1;
      } catch (error: unknown) {
        // The files are gone; the record stays for the next pass, which removes them again.
        logSweepFailed(deps, error);
      }
    }
  } catch (error: unknown) {
    logSweepFailed(deps, error);
  }
  if (removedCount > 0) {
    deps.logInfo(
      `web: account deletion sweep: removed the files of ${removedCount} deleted account(s)`,
    );
  }
  if (keptCount > 0) {
    deps.logError(
      `web: account deletion sweep: files of ${keptCount} deleted account(s) left, tried again at the next pass`,
    );
  }
}

/** Arms one pass `delayMs` from now; the next is armed only once that pass settled, so passes never overlap. */
function armPass(db: Database, deps: SweepPassDeps, timers: SweepTimers, delayMs: number): void {
  timers.set(() => {
    void sweepAccountDeletions(db, deps, EXISTING_USER_RECORD_MAX_AGE_MS).then(() =>
      armPass(db, deps, timers, DELETION_SWEEP_INTERVAL_MS),
    );
  }, delayMs);
}

/** Awaits only the drop of existing users' records; the passes run detached on unref'd timers. */
export async function startAccountDeletionSweep(
  deps: DeletionSweepDeps,
  timers: SweepTimers = UNREFERENCED_TIMERS,
): Promise<void> {
  const { databaseUrl, ...passDeps } = deps;
  // Kept for the process: pg-pool closes idle clients between passes.
  const { db } = createDb(databaseUrl, {
    onPoolError: (error) => {
      deps.logError(`web: idle database connection failed (${describeDbError(error)})`);
    },
  });
  // Web does not listen yet, so no deletion runs in this process and every existing user's record is a leftover.
  await dropRecordsOfExistingUsers(db, passDeps, 0);
  armPass(db, passDeps, timers, 0);
  deps.logInfo(
    `web: account deletion sweep armed: settle ${deps.settleMs / MS_PER_SECOND} s, a pass now and ${DELETION_SWEEP_INTERVAL_MS / MS_PER_MINUTE} min after each pass ends`,
  );
}
