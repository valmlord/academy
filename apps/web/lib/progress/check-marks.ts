import { attempts, checkClosures, checkResults, type Database } from "@academy/db";
import { and, eq, sql } from "drizzle-orm";
import { describeDbError } from "../db-error";
import type { CheckKind } from "./shipped-kinds";

// The module dialog's one read of a user's passed and closed checks (#781), for every course in one statement, so
// both halves see one snapshot. The rows are what the outcome writer stored: a check that no longer exists or changed
// its kind is still here, and the reader matches rows against the course tree.

export interface CheckMark {
  checkId: string;
  checkKind: CheckKind;
  mark: "passed" | "closed";
}

/** One user's marks by course id, then lesson id; a check with both rows has both marks. */
export type CheckMarks = ReadonlyMap<string, ReadonlyMap<string, readonly CheckMark[]>>;
export type CheckMarksRead = { kind: "read"; marks: CheckMarks } | { kind: "failed" };

export async function readCheckMarks(db: Database, userId: string): Promise<CheckMarks> {
  const rows = await db
    .select({
      courseId: attempts.courseId,
      lessonId: attempts.lessonId,
      checkId: checkResults.checkId,
      checkKind: checkResults.checkKind,
      mark: sql<CheckMark["mark"]>`'passed'`,
    })
    .from(attempts)
    .innerJoin(checkResults, eq(checkResults.attemptId, attempts.id))
    .where(and(eq(attempts.userId, userId), eq(checkResults.status, "passed")))
    // UNION, not UNION ALL: a check passed in several attempts is one row.
    .union(
      db
        .select({
          courseId: checkClosures.courseId,
          lessonId: checkClosures.lessonId,
          checkId: checkClosures.checkId,
          checkKind: checkClosures.checkKind,
          mark: sql<CheckMark["mark"]>`'closed'`,
        })
        .from(checkClosures)
        .where(eq(checkClosures.userId, userId)),
    );
  const marks = new Map<string, Map<string, CheckMark[]>>();
  for (const { courseId, lessonId, ...mark } of rows) {
    const lessons = marks.get(courseId) ?? new Map<string, CheckMark[]>();
    lessons.set(lessonId, [...(lessons.get(lessonId) ?? []), mark]);
    marks.set(courseId, lessons);
  }
  return marks;
}

/**
 * Never throws: a failed read is logged as `web: check marks read failed: <describeDbError>` and returned as
 * failed.
 */
export async function settleCheckMarksRead(
  read: () => Promise<CheckMarks>,
  log: (line: string) => void,
): Promise<CheckMarksRead> {
  try {
    return { kind: "read", marks: await read() };
  } catch (error: unknown) {
    // Name, code and constraint only: a Drizzle message carries the query parameters (ADR-0008 item 11).
    log(`web: check marks read failed: ${describeDbError(error)}`);
    return { kind: "failed" };
  }
}
