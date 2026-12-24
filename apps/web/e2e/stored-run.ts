import { attempts, checkResults, enrollments, lessonProgress, users } from "@academy/db";
import { eq } from "drizzle-orm";
import { findLesson } from "../lib/course/view";
import { type RepoLesson, repoCourses } from "./course";
import { withDatabase } from "./fixtures";

// A finished practice run written by SQL (DATABASE_URL), so only on a disposable stack: a test that needs its record
// and not the run itself then needs no workspace.

/** The lesson does not have exactly one run check, or the user or the attempt row is missing. */
class StoredRunSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoredRunSetupError";
  }
}

// In the past, so it is never read as a run going now and is older than any quiz record of the test.
const RUN_STARTED_AGO_MS = 60 * 60_000;
const RUN_FINISHED_AGO_MS = RUN_STARTED_AGO_MS - 30_000;

/**
 * Stores a passed run of the lesson's one run check for the user `email`, with the enrollment and the progress row it
 * hangs under if they are not there yet. The stored lesson status is left as it is.
 */
export async function storePassedRun(email: string, lesson: RepoLesson): Promise<void> {
  const { courseId, id: lessonId } = lesson.view;
  const course = (await repoCourses()).find((candidate) => candidate.id === courseId);
  const found = course === undefined ? undefined : findLesson(course, lessonId);
  const runChecks = (found?.node.lesson.checks ?? []).filter((check) => check.kind !== "quiz");
  const [runCheck] = runChecks;
  if (runChecks.length !== 1 || runCheck === undefined) {
    throw new StoredRunSetupError(
      `lesson ${lessonId} needs exactly one run check, has ${runChecks.length}`,
    );
  }
  const check = { checkId: runCheck.id, checkKind: runCheck.kind };
  await withDatabase((db) =>
    db.transaction(async (tx) => {
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (user === undefined) throw new StoredRunSetupError(`no user has the address ${email}`);
      const now = Date.now();
      const startedAt = new Date(now - RUN_STARTED_AGO_MS);
      await tx.insert(enrollments).values({ userId: user.id, courseId }).onConflictDoNothing();
      await tx
        .insert(lessonProgress)
        .values({ userId: user.id, courseId, lessonId, startedAt })
        .onConflictDoNothing();
      const [attempt] = await tx
        .insert(attempts)
        .values({
          userId: user.id,
          courseId,
          lessonId,
          status: "passed",
          startedAt,
          finishedAt: new Date(now - RUN_FINISHED_AGO_MS),
          includedCheckIds: [check.checkId],
          includedCheckKinds: [check.checkKind],
        })
        .returning({ id: attempts.id });
      if (attempt === undefined) throw new StoredRunSetupError("the passed run was not inserted");
      await tx.insert(checkResults).values({ attemptId: attempt.id, ...check, status: "passed" });
    }),
  );
}
