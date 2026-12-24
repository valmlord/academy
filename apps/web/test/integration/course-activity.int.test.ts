import { lessonProgress } from "@academy/db";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { readCourseActivity } from "@/lib/progress/course-activity";
import { type TestDatabase, testDatabase } from "./db";
import { insertAttempt, type SeededLesson, seedProgress } from "./progress-seed";

// #810: the dashboard's per-user read answers the newest lesson start or attempt start of each course.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const january = (day: number): Date => new Date(Date.UTC(2026, 0, day, 12));

/** A lesson started on one day, its row last updated on `updatedOn`; seedProgress itself stores now(). */
async function startedLesson(
  db: TestDatabase["db"],
  key: SeededLesson,
  startedOn: Date,
  updatedOn: Date = startedOn,
): Promise<void> {
  await seedProgress(db, key);
  await db
    .update(lessonProgress)
    .set({ startedAt: startedOn, updatedAt: updatedOn })
    .where(
      and(
        eq(lessonProgress.userId, key.userId),
        eq(lessonProgress.courseId, key.courseId),
        eq(lessonProgress.lessonId, key.lessonId),
      ),
    );
}

async function startedAttempt(
  db: TestDatabase["db"],
  key: SeededLesson,
  startedAt: Date,
): Promise<void> {
  await insertAttempt(db, key, {
    status: "failed",
    included: [{ checkId: "tests", checkKind: "command" }],
    startedAt,
  });
}

describe("readCourseActivity", () => {
  it("returns the later of the newest lesson start and the newest attempt start per course, without another user's", async () => {
    database = await testDatabase();
    const { db } = database;
    const attemptNewest = { userId: "user_a", courseId: "course-1", lessonId: "l1" };
    const noAttempt = { userId: "user_a", courseId: "course-2", lessonId: "l1" };
    const lessonNewest = { userId: "user_a", courseId: "course-3", lessonId: "l1" };
    const other = { userId: "user_b", courseId: "course-1", lessonId: "l1" };
    await startedLesson(db, attemptNewest, january(1));
    await startedAttempt(db, attemptNewest, january(2));
    await startedAttempt(db, attemptNewest, january(3));
    await startedLesson(db, noAttempt, january(2), january(9));
    await startedLesson(db, lessonNewest, january(1));
    await startedAttempt(db, lessonNewest, january(4));
    await startedLesson(db, { ...lessonNewest, lessonId: "l2" }, january(5));
    await startedLesson(db, other, january(7));
    await startedAttempt(db, other, january(8));

    const activity = await readCourseActivity(db, "user_a");

    expect(activity).toEqual(
      new Map([
        ["course-1", january(3)],
        ["course-2", january(2)],
        ["course-3", january(5)],
      ]),
    );
  });
});
