import { type Database, type LessonProgressStatus, lessonProgress } from "@academy/db";
import { eq } from "drizzle-orm";
import { describeDbError } from "../db-error";

// The dashboard's one read of a user's progress (#35): every lesson_progress row of the user in one SELECT,
// served by the primary key's (user_id, ...) prefix. One statement sees one snapshot, so no transaction.

/** One course's stored statuses of one user, by lesson id; a lesson without a row is not started. */
export type LessonStatuses = ReadonlyMap<string, LessonProgressStatus>;
/** By course id. */
export type StoredProgress = ReadonlyMap<string, LessonStatuses>;
export type ProgressRead = { kind: "read"; progress: StoredProgress } | { kind: "failed" };

export async function readStoredProgress(db: Database, userId: string): Promise<StoredProgress> {
  const rows = await db
    .select({
      courseId: lessonProgress.courseId,
      lessonId: lessonProgress.lessonId,
      status: lessonProgress.status,
    })
    .from(lessonProgress)
    .where(eq(lessonProgress.userId, userId));
  const progress = new Map<string, Map<string, LessonProgressStatus>>();
  for (const row of rows) {
    const statuses = progress.get(row.courseId) ?? new Map<string, LessonProgressStatus>();
    statuses.set(row.lessonId, row.status);
    progress.set(row.courseId, statuses);
  }
  return progress;
}

/**
 * Never throws: a failed read is logged as `web: progress read failed: <describeDbError>` and returned as
 * failed.
 */
export async function settleProgressRead(
  read: () => Promise<StoredProgress>,
  log: (line: string) => void,
): Promise<ProgressRead> {
  try {
    return { kind: "read", progress: await read() };
  } catch (error: unknown) {
    // Name, code and constraint only: a Drizzle message carries the query parameters (ADR-0008 item 11).
    log(`web: progress read failed: ${describeDbError(error)}`);
    return { kind: "failed" };
  }
}
