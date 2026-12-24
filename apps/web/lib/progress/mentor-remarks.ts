import { attempts, type CheckResultStatus, checkResults, type Database } from "@academy/db";
import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { ListedCourseRead } from "../course/courses";
import { isLessonVisible } from "../course/view";
import { describeDbError } from "../db-error";
import { hasStep, lessonSteps } from "../lesson-steps/steps";
import { NOT_ONLY_WHITESPACE_PATTERN, remarkExcerpt } from "./remark-excerpt";
import { countedCheckCount } from "./rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "./shipped-kinds";

// The dashboard's latest mentor remarks (design/flows/progress.md F39, #741): the newest rubric results with a
// message among the session user's finished attempts, on visible lessons with a practice step and a counted check of
// a course read now. The course trees decide which lessons qualify, with the rules the pages already use; the SQL
// applies every other condition, the order and the cap, so at most MENTOR_REMARKS_SHOWN messages leave the database.

/** F39.1 / dashboard AC11: as many rows as F18.3's list of recent attempts shows (A72-1). */
export const MENTOR_REMARKS_SHOWN = 5;

export interface RemarkCourse {
  courseTitle: string;
  /** The qualifying lessons of the course, by lesson id. */
  lessonTitles: ReadonlyMap<string, string>;
}

/** By course id; a course with no qualifying lesson is absent, so the read never builds an empty `IN ()`. */
export type RemarkLessons = ReadonlyMap<string, RemarkCourse>;

/**
 * The lessons whose remarks the dashboard lists: visible (ADR-0009 item 5), with a practice step and at least one
 * counted check, the conditions under which the practice step shows its checks tab. A course whose read failed is
 * skipped: F39 lists remarks of a course of the root read now, and its tree cannot be checked.
 */
export function remarkLessonsOf(
  courses: readonly ListedCourseRead[],
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): RemarkLessons {
  const lessons = new Map<string, RemarkCourse>();
  for (const read of courses) {
    if (read.kind !== "course") continue;
    const { tree } = read;
    const lessonTitles = new Map<string, string>();
    for (const module of tree.modules) {
      for (const node of module.lessons) {
        const { lesson } = node;
        const isQualifying =
          isLessonVisible(module, node) &&
          hasStep(lessonSteps(lesson, shippedKinds), "practice") &&
          countedCheckCount(lesson, shippedKinds) >= 1;
        if (isQualifying) lessonTitles.set(lesson.id, lesson.title);
      }
    }
    if (lessonTitles.size > 0) lessons.set(tree.id, { courseTitle: tree.title, lessonTitles });
  }
  return lessons;
}

/**
 * One row of the section. The first seven fields are the issue's, copied by name (F39 Data); the two titles come
 * from the course tree. Never the score, the cost, the raw error, the details or the full message.
 */
export interface MentorRemarkView {
  attemptId: string;
  courseId: string;
  lessonId: string;
  startedAt: Date;
  status: "passed" | "failed";
  isFormatError: boolean;
  excerpt: string;
  courseTitle: string;
  lessonTitle: string;
}

export type MentorRemarksRead = { kind: "read"; remarks: MentorRemarkView[] } | { kind: "failed" };

export const NO_MENTOR_REMARKS: MentorRemarksRead = { kind: "read", remarks: [] };

/**
 * A row the SQL should have filtered out. Names the attempt and what is out of place, never the message, because
 * the settle logs only the error's name and a caller may log more.
 */
export class RemarkRowOutsideFilterError extends Error {
  constructor(attemptId: string, detail: string) {
    super(`the mentor remark of attempt ${attemptId} is outside the filter: ${detail}`);
    this.name = "RemarkRowOutsideFilterError";
  }
}

/** One row of the read, as the SELECT returns it. */
export interface RemarkRow {
  attemptId: string;
  courseId: string;
  lessonId: string;
  startedAt: Date;
  status: CheckResultStatus;
  isFormatError: boolean;
  message: string | null;
}

export async function readMentorRemarks(
  db: Database,
  userId: string,
  courses: readonly ListedCourseRead[],
): Promise<MentorRemarkView[]> {
  const lessons = remarkLessonsOf(courses);
  if (lessons.size === 0) return [];
  const lessonKeys = [...lessons].map(([courseId, course]) =>
    and(
      eq(attempts.courseId, courseId),
      inArray(attempts.lessonId, [...course.lessonTitles.keys()]),
    ),
  );
  const rows: RemarkRow[] = await db
    .select({
      attemptId: attempts.id,
      courseId: attempts.courseId,
      lessonId: attempts.lessonId,
      startedAt: attempts.startedAt,
      status: checkResults.status,
      isFormatError: checkResults.isFormatError,
      message: checkResults.message,
    })
    .from(attempts)
    .innerJoin(checkResults, eq(checkResults.attemptId, attempts.id))
    .where(
      and(
        eq(attempts.userId, userId),
        ne(attempts.status, "running"),
        eq(checkResults.checkKind, "rubric"),
        inArray(checkResults.status, ["passed", "failed"]),
        // `~` on a NULL message is NULL, so a result with no message drops with no clause of its own.
        sql`${checkResults.message} ~ ${NOT_ONLY_WHITESPACE_PATTERN}`,
        or(...lessonKeys),
      ),
    )
    // Ties: uuid order is bytewise, and COLLATE "C" orders check ids by code point whatever the database's default
    // collation is. F39 names only the keys; ascending is one stable order.
    .orderBy(
      desc(attempts.startedAt),
      asc(attempts.id),
      sql`${checkResults.checkId} collate "C" asc`,
    )
    .limit(MENTOR_REMARKS_SHOWN);
  return rows.map((row) => toMentorRemarkView(row, lessons));
}

export function toMentorRemarkView(row: RemarkRow, lessons: RemarkLessons): MentorRemarkView {
  const { status, message } = row;
  if (status !== "passed" && status !== "failed") {
    throw new RemarkRowOutsideFilterError(row.attemptId, `status ${status}`);
  }
  if (message === null) throw new RemarkRowOutsideFilterError(row.attemptId, "no message");
  const course = lessons.get(row.courseId);
  const lessonTitle = course?.lessonTitles.get(row.lessonId);
  if (course === undefined || lessonTitle === undefined) {
    throw new RemarkRowOutsideFilterError(
      row.attemptId,
      `lesson ${row.courseId}/${row.lessonId} is not a qualifying lesson`,
    );
  }
  return {
    attemptId: row.attemptId,
    courseId: row.courseId,
    lessonId: row.lessonId,
    startedAt: row.startedAt,
    status,
    isFormatError: row.isFormatError,
    excerpt: remarkExcerpt(message),
    courseTitle: course.courseTitle,
    lessonTitle,
  };
}

/**
 * Never throws: a failed read, key build or mapping is logged as `web: mentor remarks read failed:
 * <describeDbError>` and returned as failed.
 */
export async function settleMentorRemarksRead(
  read: () => Promise<MentorRemarkView[]>,
  log: (line: string) => void,
): Promise<MentorRemarksRead> {
  try {
    return { kind: "read", remarks: await read() };
  } catch (error: unknown) {
    // Name, code and constraint only: a Drizzle message carries the query parameters (ADR-0008 item 11), and a
    // remark's message must never reach a log.
    log(`web: mentor remarks read failed: ${describeDbError(error)}`);
    return { kind: "failed" };
  }
}
