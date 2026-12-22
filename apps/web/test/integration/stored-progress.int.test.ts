import { afterEach, describe, expect, it } from "vitest";
import { readStoredProgress } from "@/lib/progress/stored-progress";
import { type TestDatabase, testDatabase } from "./db";
import { seedProgress } from "./progress-seed";

// #35 design 4: the dashboard's per-user read returns the session user's rows only, grouped by course.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

describe("readStoredProgress", () => {
  it("returns exactly the user's rows grouped by course, and none of another user's", async () => {
    database = await testDatabase();
    const { db } = database;
    await seedProgress(
      db,
      { userId: "user_a", courseId: "course-1", lessonId: "l1" },
      "in-progress",
    );
    await seedProgress(db, { userId: "user_a", courseId: "course-1", lessonId: "l2" }, "completed");
    await seedProgress(
      db,
      { userId: "user_a", courseId: "course-2", lessonId: "l1" },
      "not-passed",
    );
    await seedProgress(db, { userId: "user_b", courseId: "course-1", lessonId: "l3" }, "completed");

    const progress = await readStoredProgress(db, "user_a");

    expect(progress).toEqual(
      new Map([
        [
          "course-1",
          new Map([
            ["l1", "in-progress"],
            ["l2", "completed"],
          ]),
        ],
        ["course-2", new Map([["l1", "not-passed"]])],
      ]),
    );
  });

  it("returns an empty map for an unknown user", async () => {
    database = await testDatabase();
    await seedProgress(database.db, { userId: "user_a", courseId: "course-1", lessonId: "l1" });

    expect(await readStoredProgress(database.db, "user_unknown")).toEqual(new Map());
  });
});
