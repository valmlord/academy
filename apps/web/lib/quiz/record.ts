import { attempts, checkResults } from "@academy/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { type QuizCountsView, quizCountsKey } from "../progress/attempt-history";
import type { DbTransaction, LessonKey } from "../progress/facts";
import type { QuizWrite } from "./decide";
import type { QuizRecord } from "./view-data";

// The stored form of an answered quiz send: one finished attempt whose only included check is the quiz,
// and one check_results row for it (ADR-0007 as amended by #36, item 2). `message` stays NULL: it reaches
// the browser as the result's details (lib/progress/check-state.ts), and a quiz has no grader message.

/** check_results.details of a quiz row; untrusted on read like any stored JSON. */
export const QuizRecordDetails = z.strictObject({
  attemptNumber: z.int().min(1),
  answers: z.record(z.string(), z.array(z.string())),
  correctCount: z.int().min(0),
  questionCount: z.int().min(1),
});

/** An INSERT ... RETURNING of one row that returned none: the driver and the database disagree. */
export class QuizAttemptNotReturnedError extends Error {
  constructor(
    readonly courseId: string,
    readonly lessonId: string,
  ) {
    super(`the quiz attempt insert for ${courseId}/${lessonId} returned no row`);
    this.name = "QuizAttemptNotReturnedError";
  }
}

/**
 * The details of the learner's newest quiz row for this check, or null. Details that do not parse count as
 * no record: the send then decides from the failed count alone, which still refuses a stale number.
 */
export async function readNewestQuizRecord(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
): Promise<QuizRecord | null> {
  const [row] = await tx
    .select({ details: checkResults.details })
    .from(checkResults)
    .innerJoin(attempts, eq(attempts.id, checkResults.attemptId))
    .where(
      and(
        eq(attempts.userId, key.userId),
        eq(attempts.courseId, key.courseId),
        eq(attempts.lessonId, key.lessonId),
        eq(checkResults.checkId, checkId),
        eq(checkResults.checkKind, "quiz"),
      ),
    )
    .orderBy(desc(attempts.startedAt), desc(checkResults.createdAt))
    .limit(1);
  if (row === undefined) return null;
  const parsed = QuizRecordDetails.safeParse(row.details);
  return parsed.success ? parsed.data : null;
}

/**
 * C and Q of every quiz result of the learner's lesson, keyed by quizCountsKey; the attempt history's
 * quiz line. Details that do not parse give no counts, as readNewestQuizRecord treats them as no record.
 * Only the two counts are copied, never the answers.
 */
export async function readQuizCounts(
  tx: DbTransaction,
  key: LessonKey,
): Promise<ReadonlyMap<string, QuizCountsView>> {
  const rows = await tx
    .select({
      attemptId: checkResults.attemptId,
      checkId: checkResults.checkId,
      details: checkResults.details,
    })
    .from(checkResults)
    .innerJoin(attempts, eq(attempts.id, checkResults.attemptId))
    .where(
      and(
        eq(attempts.userId, key.userId),
        eq(attempts.courseId, key.courseId),
        eq(attempts.lessonId, key.lessonId),
        eq(checkResults.checkKind, "quiz"),
      ),
    );
  const counts = new Map<string, QuizCountsView>();
  for (const row of rows) {
    const parsed = QuizRecordDetails.safeParse(row.details);
    if (!parsed.success) continue;
    counts.set(quizCountsKey(row.attemptId, row.checkId), {
      correctCount: parsed.data.correctCount,
      questionCount: parsed.data.questionCount,
    });
  }
  return counts;
}

/** Writes the attempt, already finished, and its one result. Runs in the caller's transaction. */
export async function insertQuizRecord(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
  write: QuizWrite,
): Promise<void> {
  const [attempt] = await tx
    .insert(attempts)
    .values({
      ...key,
      status: write.status,
      finishedAt: sql`now()`,
      includedCheckIds: [checkId],
      includedCheckKinds: ["quiz"],
    })
    .returning({ id: attempts.id });
  if (attempt === undefined) throw new QuizAttemptNotReturnedError(key.courseId, key.lessonId);
  await tx.insert(checkResults).values({
    attemptId: attempt.id,
    checkId,
    checkKind: "quiz",
    status: write.status,
    score: write.score,
    details: write.details,
    message: null,
  });
}
