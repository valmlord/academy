import { attempts, type Database } from "@academy/db";
import { and, eq } from "drizzle-orm";
import { lockCheckRunLesson } from "../check-run/lock";
import type { LessonKey } from "../progress/facts";

// The mark keeps a check start out while a restart or reset of the same lesson is between its
// decision and its last service answer (ADR-0007 R34-18 as amended by #377). Memory only, for the one
// web process ADR-0007 assumes: a web restart loses it (the residual the amendment records).

export interface CheckRunningRefusal {
  kind: "check-running";
  runningAttemptId: string;
}

export type MaintenanceDecision = CheckRunningRefusal | { kind: "proceed"; release: () => void };

// U+0000, as in the lesson lock's key (lock.ts): no text id holds it, so ("ab", "c") and ("a", "bc")
// are different keys.
const KEY_SEPARATOR = "\u0000";

function markerKey(key: LessonKey): string {
  return [key.userId, key.courseId, key.lessonId].join(KEY_SEPARATOR);
}

/** A count per lesson, so overlapping restarts and resets keep it marked until the last released. */
export class MaintenanceMarkers {
  readonly #counts = new Map<string, number>();

  /** Marks the lesson; the returned release unmarks it once, and a second call does nothing. */
  begin(key: LessonKey): () => void {
    const name = markerKey(key);
    this.#counts.set(name, (this.#counts.get(name) ?? 0) + 1);
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      const count = (this.#counts.get(name) ?? 0) - 1;
      if (count > 0) {
        this.#counts.set(name, count);
      } else {
        this.#counts.delete(name);
      }
    };
  }

  isSet(key: LessonKey): boolean {
    return this.#counts.has(markerKey(key));
  }
}

// On globalThis for the reason process-registry.ts gives: route bundles, server action bundles and the
// custom server may hold separate module instances in one process, and the start must see the
// instance the restart or reset marked.
const MARKERS_SLOT = Symbol.for("academy.web.environment-maintenance");

// globalThis declares no slot for this symbol; the assertion adds exactly that one, optional.
const slots = globalThis as typeof globalThis & { [MARKERS_SLOT]?: MaintenanceMarkers };

/** The process's one set of marks, created on first use. */
export function getMaintenanceMarkers(): MaintenanceMarkers {
  slots[MARKERS_SLOT] ??= new MaintenanceMarkers();
  return slots[MARKERS_SLOT];
}

/**
 * The R34-18 guard of a restart or reset: under the lesson lock, refuses while an attempt of the
 * lesson is running, else marks the lesson before the transaction commits, so a start granted the
 * lock after that COMMIT sees the mark. Rejects on any database failure with nothing marked.
 */
export async function decideMaintenance(
  db: Pick<Database, "transaction">,
  markers: MaintenanceMarkers,
  key: LessonKey,
): Promise<MaintenanceDecision> {
  let release: (() => void) | undefined;
  try {
    return await db.transaction(
      async (tx): Promise<MaintenanceDecision> => {
        await lockCheckRunLesson(tx, key);
        const [running] = await tx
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
        if (running !== undefined) return { kind: "check-running", runningAttemptId: running.id };
        release = markers.begin(key);
        return { kind: "proceed", release };
      },
      { isolationLevel: "read committed" },
    );
  } catch (error: unknown) {
    // Only a COMMIT that failed or whose answer was lost can reject after the mark, and the lesson
    // must not stay marked for it.
    release?.();
    throw error;
  }
}
