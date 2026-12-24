import { checkClosures } from "@academy/db";
import { afterEach, describe, expect, it } from "vitest";
import { readCheckMarks } from "@/lib/progress/check-marks";
import type { CheckKind } from "@/lib/progress/shipped-kinds";
import { type TestDatabase, testDatabase } from "./db";
import { finishedAttempt, type SeededLesson, seedProgress } from "./progress-seed";

// #781: the module dialog's per-user read returns the session user's passed and closed checks only, once each,
// grouped by course and lesson.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

async function closeCheck(
  db: TestDatabase["db"],
  key: SeededLesson,
  checkId: string,
  checkKind: CheckKind,
): Promise<void> {
  await db
    .insert(checkClosures)
    .values({ ...key, checkId, checkKind, attemptLimit: 3, failedCount: 3 });
}

describe("readCheckMarks", () => {
  it("returns the user's passed and closed checks over every course, once each, and none failed or another user's", async () => {
    database = await testDatabase();
    const { db } = database;
    const first = { userId: "user_a", courseId: "course-1", lessonId: "l1" };
    const second = { userId: "user_a", courseId: "course-2", lessonId: "l1" };
    const other = { userId: "user_b", courseId: "course-1", lessonId: "l1" };
    for (const key of [first, second, other]) await seedProgress(db, key);
    await finishedAttempt(db, first, [
      { checkId: "tests", status: "passed" },
      { checkId: "failing", status: "failed" },
    ]);
    await finishedAttempt(db, first, [{ checkId: "tests", status: "passed" }]);
    await closeCheck(db, first, "review", "rubric");
    await finishedAttempt(db, second, [{ checkId: "quiz", checkKind: "quiz", status: "passed" }]);
    await finishedAttempt(db, other, [{ checkId: "other-passed", status: "passed" }]);
    await closeCheck(db, other, "other-closed", "command");

    const marks = await readCheckMarks(db, "user_a");

    expect([...marks.keys()].sort()).toEqual(["course-1", "course-2"]);
    const firstLesson = marks.get("course-1")?.get("l1");
    expect(firstLesson).toHaveLength(2);
    expect(firstLesson).toEqual(
      expect.arrayContaining([
        { checkId: "tests", checkKind: "command", mark: "passed" },
        { checkId: "review", checkKind: "rubric", mark: "closed" },
      ]),
    );
    expect(marks.get("course-2")).toEqual(
      new Map([["l1", [{ checkId: "quiz", checkKind: "quiz", mark: "passed" }]]]),
    );
  });

  it("returns an empty map for an unknown user", async () => {
    database = await testDatabase();
    const key = { userId: "user_a", courseId: "course-1", lessonId: "l1" };
    await seedProgress(database.db, key);
    await finishedAttempt(database.db, key, [{ checkId: "tests", status: "passed" }]);

    expect(await readCheckMarks(database.db, "user_unknown")).toEqual(new Map());
  });
});
