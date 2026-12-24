import { attempts, checkResults, quizOpenAttempts } from "@academy/db";
import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { type QuizCountsView, quizCountsKey } from "../progress/attempt-history";
import type { DbTransaction, LessonKey } from "../progress/facts";
import type { QuizWrite } from "./decide";
import type { QuizAnswers } from "./grade";
import type { OpenQuizAttempt, StoredQuizRecord } from "./ordinary-view-data";

// The stored forms of a quiz. A finished attempt, an exam's send or the last question of an ordinary
// quiz: one finished attempts row whose only included check is the quiz, and one check_results row for
// it (ADR-0007 as amended by #36, item 2, and #782). The open attempt of an ordinary quiz: one
// quiz_open_attempts row, deleted when it finishes. `message` stays NULL: it reaches the browser as the
// result's details (lib/progress/check-state.ts), and a quiz has no grader message.

const StoredAnswers = z.record(z.string(), z.array(z.string()));

/** check_results.details of a quiz row; untrusted on read like any stored JSON. */
export const QuizRecordDetails = z.strictObject({
  attemptNumber: z.int().min(1),
  answers: StoredAnswers,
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

async function readQuizRecord(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
  attemptId: string | null,
): Promise<StoredQuizRecord | null> {
  const [row] = await tx
    .select({ details: checkResults.details, status: checkResults.status })
    .from(checkResults)
    .innerJoin(attempts, eq(attempts.id, checkResults.attemptId))
    .where(
      and(
        eq(attempts.userId, key.userId),
        eq(attempts.courseId, key.courseId),
        eq(attempts.lessonId, key.lessonId),
        eq(checkResults.checkId, checkId),
        eq(checkResults.checkKind, "quiz"),
        ...(attemptId === null ? [] : [eq(attempts.id, attemptId)]),
      ),
    )
    .orderBy(desc(attempts.startedAt), desc(checkResults.createdAt))
    .limit(1);
  if (row === undefined) return null;
  const parsed = QuizRecordDetails.safeParse(row.details);
  return parsed.success ? { ...parsed.data, isPassed: row.status === "passed" } : null;
}

/**
 * The learner's newest quiz row for this check, or null. Details that do not parse count as no record: an
 * exam's send then decides from the failed count alone, which still refuses a stale number.
 */
export async function readNewestQuizRecord(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
): Promise<StoredQuizRecord | null> {
  return readQuizRecord(tx, key, checkId, null);
}

/** The learner's finished attempt of this quiz with the id, or null: another learner's id finds nothing. */
export async function readFinishedQuizRecord(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
  attemptId: string,
): Promise<StoredQuizRecord | null> {
  return readQuizRecord(tx, key, checkId, attemptId);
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

/**
 * Writes the attempt, already finished, and its one result. Runs in the caller's transaction. `attemptId`
 * is the open attempt's id; without it the database picks one. started_at stays the time of the finish: the
 * history numbers records by it, and an earlier date would renumber runs already shown.
 */
export async function insertQuizRecord(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
  write: QuizWrite,
  attemptId?: string,
): Promise<void> {
  const [attempt] = await tx
    .insert(attempts)
    .values({
      ...key,
      ...(attemptId === undefined ? {} : { id: attemptId }),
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

/** The open attempt's row, or null; `answers` is null when the stored JSON does not parse. */
export type StoredOpenAttempt = Omit<OpenQuizAttempt, "answers"> & { answers: QuizAnswers | null };

function openAttemptOf(key: LessonKey, checkId: string): SQL | undefined {
  return and(
    eq(quizOpenAttempts.userId, key.userId),
    eq(quizOpenAttempts.courseId, key.courseId),
    eq(quizOpenAttempts.lessonId, key.lessonId),
    eq(quizOpenAttempts.checkId, checkId),
  );
}

export async function readOpenQuizAttempt(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
): Promise<StoredOpenAttempt | null> {
  const [row] = await tx.select().from(quizOpenAttempts).where(openAttemptOf(key, checkId));
  if (row === undefined) return null;
  const answers = StoredAnswers.safeParse(row.answers);
  return {
    attemptId: row.attemptId,
    quizHash: row.quizHash,
    answers: answers.success ? answers.data : null,
  };
}

/** The first checked question. No upsert: a row that appeared without the lesson lock must fail the write. */
export async function insertOpenQuizAttempt(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
  open: OpenQuizAttempt,
): Promise<void> {
  await tx.insert(quizOpenAttempts).values({ ...key, checkId, ...open });
}

export async function updateOpenQuizAttempt(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
  open: OpenQuizAttempt,
): Promise<void> {
  await tx.update(quizOpenAttempts).set(open).where(openAttemptOf(key, checkId));
}

export async function deleteOpenQuizAttempt(
  tx: DbTransaction,
  key: LessonKey,
  checkId: string,
): Promise<void> {
  await tx.delete(quizOpenAttempts).where(openAttemptOf(key, checkId));
}
