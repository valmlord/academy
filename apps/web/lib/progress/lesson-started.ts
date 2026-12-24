import { type Database, enrollments, lessonProgress } from "@academy/db";
import { sql } from "drizzle-orm";
import type { DbTransaction } from "./facts";

// The durable "lesson started" flag (#32 design 3.4, ADR-0007 item 5 as amended): the
// lesson_progress row itself. insertLessonStarted creates it, with its enrollment, for four
// callers: recordLessonStarted on the learner's first terminal input (or a later one after a failed
// write, STARTED_RETRY_MS in machine.ts), the check run start (lib/check-run/start.ts), the quiz
// send (lib/quiz/send.ts) and the check of one quiz question (lib/quiz/check-question.ts), each of
// the last three inside its own transaction, before its attempt. The inserts do nothing on conflict,
// so a completed lesson stays completed. readLessonStarted is what the lesson environment reads as
// "started before" (ADR-0007 item 5 as amended by #150 and #782), narrower than the row: a quiz send
// or a checked question writes the row without any environment start.

export interface StartedLesson {
  userId: string;
  courseId: string;
  lessonId: string;
}

export async function recordLessonStarted(db: Database, lesson: StartedLesson): Promise<void> {
  await db.transaction((tx) => insertLessonStarted(tx, lesson));
}

/** Runs both inserts on the executor it is given and opens no transaction of its own. */
export async function insertLessonStarted(
  executor: Database | DbTransaction,
  lesson: StartedLesson,
): Promise<void> {
  await executor
    .insert(enrollments)
    .values({ userId: lesson.userId, courseId: lesson.courseId })
    .onConflictDoNothing();
  await executor
    .insert(lessonProgress)
    .values({
      userId: lesson.userId,
      courseId: lesson.courseId,
      lessonId: lesson.lessonId,
      status: "in-progress",
    })
    .onConflictDoNothing();
}

/**
 * The lesson environment's "started before" (F10 note): an attempt of the lesson that included a
 * check other than the quiz exists, or the user's row exists, no attempt of the lesson included the
 * quiz and no quiz attempt of it is open. Both are written only from inside a running environment (a
 * check run, or the first terminal input on a lesson with no quiz activity), while a quiz send or a
 * checked question writes the row before any start; a lesson whose environment ran only for terminal
 * input before its quiz therefore reads false, a missing note rather than a false one.
 */
export async function readLessonStarted(db: Database, lesson: StartedLesson): Promise<boolean> {
  const { rows } = await db.execute<{ is_started: boolean }>(sql`
    WITH lesson_attempts AS (
      SELECT included_check_kinds FROM attempts
      WHERE user_id = ${lesson.userId} AND course_id = ${lesson.courseId}
        AND lesson_id = ${lesson.lessonId}
    )
    SELECT EXISTS (
      SELECT 1 FROM lesson_attempts WHERE EXISTS (
        SELECT 1 FROM unnest(included_check_kinds) AS kind WHERE kind <> 'quiz'
      )
    ) OR (
      EXISTS (
        SELECT 1 FROM lesson_progress
        WHERE user_id = ${lesson.userId} AND course_id = ${lesson.courseId}
          AND lesson_id = ${lesson.lessonId}
      )
      AND NOT EXISTS (SELECT 1 FROM lesson_attempts WHERE 'quiz' = ANY (included_check_kinds))
      AND NOT EXISTS (
        SELECT 1 FROM quiz_open_attempts
        WHERE user_id = ${lesson.userId} AND course_id = ${lesson.courseId}
          AND lesson_id = ${lesson.lessonId}
      )
    ) AS is_started
  `);
  return rows[0]?.is_started === true;
}
