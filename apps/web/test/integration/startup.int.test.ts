import { afterEach, describe, expect, it } from "vitest";
import type { EveryCourse } from "@/lib/course/courses";
import { runStartupAfterMigrate } from "@/lib/startup-node";
import { commandCheck } from "@/test/progress-facts";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, insertAttempt, insertResult, seedProgress } from "./progress-seed";

// I-st: the startup steps after migrate, on a database the test setup migrated. runStartup's own
// call of runStartupAfterMigrate and its env reads are not covered here.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const KEY = { userId: "user_a", courseId: COURSE_ID, lessonId: "l1" };
const SWEPT =
  "1 running, 1 finished, 0 already finished, 0 gone, 0 unfinishable, 0 skipped, 0 failed";

interface LoggedLine {
  level: "info" | "error";
  line: string;
}

describe("runStartupAfterMigrate", () => {
  it("I-st-1 sweeps stale attempts before the outcome recompute, on one course read", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, KEY);
    const attemptId = await insertAttempt(db.db, KEY, {
      status: "running",
      included: [
        { checkId: "a", checkKind: "command" },
        { checkId: "b", checkKind: "command" },
      ],
    });
    await insertResult(db.db, attemptId, { checkId: "a", status: "passed" });
    const every: EveryCourse = {
      kind: "courses",
      courses: [
        { kind: "course", tree: tree([readyLesson("l1", [commandCheck("a"), commandCheck("b")])]) },
      ],
    };
    let courseReads = 0;
    const logged: LoggedLine[] = [];

    await runStartupAfterMigrate({
      databaseUrl: db.url,
      readCourses: async () => {
        courseReads += 1;
        return every;
      },
      logInfo: (line) => logged.push({ level: "info", line }),
      logError: (line) => logged.push({ level: "error", line }),
    });

    // The order of the two entries is the evidence of the order of the two steps.
    expect(logged).toEqual([
      {
        level: "info",
        line: expect.stringMatching(new RegExp(`^web: stale attempts swept: ${SWEPT} in \\d+ ms$`)),
      },
      {
        level: "info",
        line: expect.stringMatching(
          /^web: lesson outcomes recomputed: 1 rows, 0 changed, 0 skipped, 0 failed in \d+ ms$/,
        ),
      },
    ]);
    expect(
      await db.rows("SELECT status, finished_at IS NOT NULL AS has_end FROM attempts"),
    ).toEqual([{ status: "error", has_end: true }]);
    expect(
      await db.rows("SELECT status, raw_error FROM check_results WHERE check_id = 'b'"),
    ).toEqual([{ status: "error", raw_error: "platform-stop: web-restart" }]);
    expect(courseReads).toBe(1);
  });
});
