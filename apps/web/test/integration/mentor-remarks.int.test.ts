import type { Database } from "@academy/db";
import type { Lesson } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it } from "vitest";
import type { ListedCourseRead } from "@/lib/course/courses";
import { MENTOR_REMARKS_SHOWN, readMentorRemarks } from "@/lib/progress/mentor-remarks";
import { commandCheck, rubricCheck } from "@/test/progress-facts";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  insertAttempt,
  insertResult,
  type ResultSeed,
  type SeededLesson,
  seedProgress,
} from "./progress-seed";

// #741 design 7.4: the row part of the mentor remarks filter, its order and its cap, against Postgres. The tree part
// (which lessons qualify) is unit-tested in lib/progress/mentor-remarks.test.ts.

const RUBRIC_LESSON_ID = "rubric-lesson";
const OTHER_LESSON_ID = "theory-lesson";
const RUBRIC_CHECK_ID = "review";
const BASE_TIME = Date.UTC(2025, 2, 14, 9, 0, 0);
const MINUTE_MS = 60_000;

const rubricLesson: Lesson = {
  ...readyLesson(RUBRIC_LESSON_ID, [rubricCheck(RUBRIC_CHECK_ID), commandCheck("run")]),
  workspace: { image: "academy-workspace:dev", starter: "starter" },
};
// Visible, with no practice step: its attempts are outside the qualifying set.
const otherLesson = readyLesson(OTHER_LESSON_ID, []);
const COURSES: ListedCourseRead[] = [{ kind: "course", tree: tree([rubricLesson, otherLesson]) }];

const USER_A: SeededLesson = { userId: "user_a", courseId: COURSE_ID, lessonId: RUBRIC_LESSON_ID };
const USER_B: SeededLesson = { userId: "user_b", courseId: COURSE_ID, lessonId: RUBRIC_LESSON_ID };
const USER_A_OTHER: SeededLesson = { ...USER_A, lessonId: OTHER_LESSON_ID };

// ECMAScript WhiteSpace and LineTerminator, the set of #741 design 4.2.
const WHITESPACE = [
  "\u0009",
  "\u000a",
  "\u000b",
  "\u000c",
  "\u000d",
  "\u0020",
  "\u00a0",
  "\u1680",
  ..."\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a",
  "\u2028",
  "\u2029",
  "\u202f",
  "\u205f",
  "\u3000",
  "\ufeff",
];

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

function minutesAfterBase(minutes: number): Date {
  return new Date(BASE_TIME + minutes * MINUTE_MS);
}

function rubricResult(
  seed: Omit<ResultSeed, "checkId" | "checkKind"> & { checkId?: string },
): ResultSeed {
  return { checkId: RUBRIC_CHECK_ID, checkKind: "rubric", ...seed };
}

/** An attempt of `status` started `minutes` after BASE_TIME, holding exactly `results`. */
async function attemptWith(
  db: Database,
  key: SeededLesson,
  minutes: number,
  results: ResultSeed[],
  status: "running" | "passed" | "failed" | "error" = "failed",
): Promise<string> {
  const id = await insertAttempt(db, key, {
    status,
    included: results.map((result) => ({
      checkId: result.checkId,
      checkKind: result.checkKind ?? "command",
    })),
    startedAt: minutesAfterBase(minutes),
  });
  for (const result of results) await insertResult(db, id, result);
  return id;
}

async function seededDatabase(): Promise<Database> {
  database = await testDatabase();
  const { db } = database;
  await seedProgress(db, USER_A);
  await seedProgress(db, USER_A_OTHER);
  await seedProgress(db, USER_B);
  return db;
}

describe("readMentorRemarks", () => {
  it("keeps rubric results with a message, passed or failed, of a removed check too, and drops every other row", async () => {
    const db = await seededDatabase();
    const passed = await attemptWith(db, USER_A, 1, [
      rubricResult({ status: "passed", message: "Good." }),
    ]);
    const failed = await attemptWith(db, USER_A, 2, [
      rubricResult({ status: "failed", message: "Weak." }),
    ]);
    const removedCheck = await attemptWith(db, USER_A, 3, [
      rubricResult({ checkId: "gone-rubric", status: "failed", message: "Gone check." }),
    ]);
    await attemptWith(db, USER_A, 4, [rubricResult({ status: "error", message: "Error text." })]);
    await attemptWith(db, USER_A, 5, [
      rubricResult({ status: "timeout", message: "Timeout text." }),
    ]);
    await attemptWith(
      db,
      USER_A,
      6,
      [rubricResult({ status: "passed", message: "Running text." })],
      "running",
    );
    await attemptWith(db, USER_A, 7, [
      { checkId: "run", checkKind: "command", status: "failed", message: "Command text." },
    ]);
    await attemptWith(db, USER_A, 8, [rubricResult({ status: "failed", message: null })]);
    await attemptWith(db, USER_A_OTHER, 9, [
      rubricResult({ status: "failed", message: "Other lesson." }),
    ]);
    await attemptWith(db, USER_B, 10, [rubricResult({ status: "failed", message: "User B." })]);

    const remarks = await readMentorRemarks(db, "user_a", COURSES);

    expect(remarks.map((remark) => remark.attemptId)).toEqual([removedCheck, failed, passed]);
  });

  it("orders equal start times by attempt id, and one attempt's results by check id in code point order", async () => {
    const db = await seededDatabase();
    const newest = await attemptWith(db, USER_A, 2, [
      rubricResult({ checkId: "ab", status: "failed", message: "check ab" }),
      rubricResult({ checkId: "a-z", status: "failed", message: "check a-z" }),
    ]);
    const tiedFirst = await attemptWith(db, USER_A, 1, [
      rubricResult({ status: "passed", message: "tie" }),
    ]);
    const tiedSecond = await attemptWith(db, USER_A, 1, [
      rubricResult({ status: "passed", message: "tie" }),
    ]);
    // Postgres orders uuids bytewise, which is the order of their lowercase hex strings.
    const tied = [tiedFirst, tiedSecond].sort((left, right) => (left < right ? -1 : 1));

    const remarks = await readMentorRemarks(db, "user_a", COURSES);

    expect(remarks.map((remark) => [remark.attemptId, remark.excerpt])).toEqual([
      [newest, "check a-z"],
      [newest, "check ab"],
      [tied[0], "tie"],
      [tied[1], "tie"],
    ]);
  });

  it("caps the list at the five newest qualifying remarks after the filter, whatever newer rows it drops", async () => {
    const db = await seededDatabase();
    const qualifying: string[] = [];
    for (let minutes = 1; minutes <= MENTOR_REMARKS_SHOWN + 1; minutes += 1) {
      qualifying.push(
        await attemptWith(db, USER_A, minutes, [
          rubricResult({ status: "failed", message: `remark ${minutes}` }),
        ]),
      );
    }
    await attemptWith(db, USER_A, 20, [rubricResult({ status: "error", message: "Error text." })]);
    await attemptWith(db, USER_A, 21, [
      { checkId: "run", checkKind: "command", status: "failed", message: "Command text." },
    ]);
    await attemptWith(db, USER_B, 22, [rubricResult({ status: "failed", message: "User B." })]);
    await attemptWith(
      db,
      USER_A,
      23,
      [rubricResult({ status: "passed", message: "Running text." })],
      "running",
    );

    const remarks = await readMentorRemarks(db, "user_a", COURSES);

    expect(remarks.map((remark) => remark.attemptId)).toEqual(qualifying.slice(1).reverse());
  });

  it("resolves no remark without a query when no lesson qualifies", async () => {
    // A stand-in whose one member, select, throws: the read must not reach the database at all. A plain object
    // holds none of Database's other members, so it is cast to the type readMentorRemarks takes.
    const unreachable = {
      select: () => {
        throw new Error("the read queried the database with no qualifying lesson");
      },
    } as unknown as Database;
    const noPractice: ListedCourseRead[] = [{ kind: "course", tree: tree([otherLesson]) }];

    await expect(readMentorRemarks(unreachable, "user_a", noPractice)).resolves.toEqual([]);
  });

  it("drops a message of whitespace only, character by character, and keeps one with any other character", async () => {
    const db = await seededDatabase();
    const kept = await attemptWith(db, USER_A, 1, [
      rubricResult({ checkId: "keep-1", status: "failed", message: "\u00a0x" }),
      rubricResult({ checkId: "keep-2", status: "failed", message: "\u0085" }),
      rubricResult({ checkId: "keep-3", status: "failed", message: "\u200b" }),
    ]);
    // Newer than the kept results, so a whitespace message the SQL let through would take one of the five rows.
    const whitespaceMessages = WHITESPACE.flatMap((character) => [character, character.repeat(3)]);
    await attemptWith(
      db,
      USER_A,
      2,
      whitespaceMessages.map((message, index) =>
        rubricResult({ checkId: `whitespace-${index}`, status: "failed", message }),
      ),
    );

    const remarks = await readMentorRemarks(db, "user_a", COURSES);

    expect(remarks.map((remark) => [remark.attemptId, remark.excerpt])).toEqual([
      [kept, "x"],
      [kept, "\u0085"],
      [kept, "\u200b"],
    ]);
  });
});
