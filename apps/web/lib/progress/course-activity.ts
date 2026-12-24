import { attempts, type Database, lessonProgress } from "@academy/db";
import { eq, max } from "drizzle-orm";
import { describeDbError } from "../db-error";

// What the dashboard orders its cards by (#810): one statement for every course, so both halves see one snapshot.
// A row of a course that is no longer listed is still here; the reader looks up only the listed ones.

/** Newest learner activity by course id; a course without activity has no entry. */
export type CourseActivity = ReadonlyMap<string, Date>;

export async function readCourseActivity(db: Database, userId: string): Promise<CourseActivity> {
  // drizzle's max() decodes with the column's own decoder; a raw sql max would answer a string typed as a Date.
  const rows = await db
    .select({ courseId: attempts.courseId, startedAt: max(attempts.startedAt) })
    .from(attempts)
    .where(eq(attempts.userId, userId))
    .groupBy(attempts.courseId)
    .unionAll(
      db
        .select({ courseId: lessonProgress.courseId, startedAt: max(lessonProgress.startedAt) })
        .from(lessonProgress)
        .where(eq(lessonProgress.userId, userId))
        .groupBy(lessonProgress.courseId),
    );
  const activity = new Map<string, Date>();
  for (const { courseId, startedAt } of rows) {
    // max() is typed nullable, though a group over a NOT NULL column never yields null.
    if (startedAt === null) continue;
    const known = activity.get(courseId);
    if (known === undefined || startedAt > known) activity.set(courseId, startedAt);
  }
  return activity;
}

/**
 * Never throws: a failed read is logged as `web: course activity read failed: <describeDbError>` and answers an empty
 * map, because the dashboard treats an unknown activity like none.
 */
export async function settleCourseActivityRead(
  read: () => Promise<CourseActivity>,
  log: (line: string) => void,
): Promise<CourseActivity> {
  try {
    return await read();
  } catch (error: unknown) {
    // Name, code and constraint only: a Drizzle message carries the query parameters (ADR-0008 item 11).
    log(`web: course activity read failed: ${describeDbError(error)}`);
    return new Map();
  }
}
