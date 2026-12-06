import { attempts } from "@academy/db";
import { afterEach, describe, expect, it } from "vitest";
import { STALE_FINISH_LOCK_TIMEOUT_MS } from "@/lib/check-run/stale-finish";
import type { EveryCourse } from "@/lib/course/courses";
import { CourseReadError, CourseRootReadError } from "@/lib/course/errors";
import type { CourseTree } from "@/lib/course/read";
import { sweepStaleAttemptsOnStartup } from "@/lib/progress/stale-sweep";
import { commandCheck } from "@/test/progress-facts";
import {
  holdLock,
  LOCK_BOUND_UPPER_MS,
  LOWER_BOUND_MARGIN_MS,
  waitUntilBlockedBy,
} from "./check-run-helpers";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  insertAttempt,
  insertResult,
  type SeededLesson,
  seedProgress,
} from "./progress-seed";

// I-sw: the startup sweep of stale running attempts over course trees built in the test, one fresh
// database per test. Every test asserts the sweep's lines exactly, the summary by a pattern for its
// elapsed time, so an attempt or user id in a line fails it.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER = "user_a";
const BASE_TIME = Date.UTC(2026, 11, 1, 9, 0, 0);
const MINUTE_MS = 60_000;

interface Logs {
  info: string[];
  errors: string[];
}

function key(lessonId: string, courseId = COURSE_ID): SeededLesson {
  return { userId: USER, courseId, lessonId };
}

function startedAt(minutes: number): Date {
  return new Date(BASE_TIME + minutes * MINUTE_MS);
}

function readable(course: CourseTree): EveryCourse {
  return { kind: "courses", courses: [{ kind: "course", tree: course }] };
}

/** A visible lesson of COURSE_ID for every id, each with the checks `a` and `b`. */
function lessons(...lessonIds: string[]): EveryCourse {
  return readable(
    tree(lessonIds.map((id) => readyLesson(id, [commandCheck("a"), commandCheck("b")]))),
  );
}

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

async function sweep(db: TestDatabase, every: EveryCourse): Promise<Logs> {
  const logs: Logs = { info: [], errors: [] };
  await sweepStaleAttemptsOnStartup({
    databaseUrl: db.url,
    readCourses: async () => every,
    logInfo: (line) => logs.info.push(line),
    logError: (line) => logs.errors.push(line),
  });
  return logs;
}

/** The summary line with these counts and any elapsed time. */
function summary(counts: string): RegExp {
  return new RegExp(`^web: stale attempts swept: ${counts} in \\d+ ms$`);
}

/** A progress row and a running attempt of the lesson including `a` and `b`. */
async function runningAttempt(
  db: TestDatabase,
  lesson: SeededLesson,
  minutes?: number,
): Promise<string> {
  await seedProgress(db.db, lesson);
  return insertAttempt(db.db, lesson, {
    status: "running",
    included: [
      { checkId: "a", checkKind: "command" },
      { checkId: "b", checkKind: "command" },
    ],
    ...(minutes === undefined ? {} : { startedAt: startedAt(minutes) }),
  });
}

const ATTEMPTS = `SELECT course_id, lesson_id, status, finished_at IS NOT NULL AS has_end
  FROM attempts ORDER BY course_id, lesson_id`;
const ENDS = `SELECT lesson_id, status, finished_at IS NOT NULL AS has_end FROM attempts
  ORDER BY lesson_id`;
const RESULTS = `SELECT a.lesson_id, r.check_id, r.status, r.raw_error, r.created_at
  FROM check_results r JOIN attempts a ON a.id = r.attempt_id ORDER BY a.lesson_id, r.check_id`;

describe("sweepStaleAttemptsOnStartup", () => {
  it("I-sw-1 ends an attempt whose every check failed as failed, with no new row", async () => {
    const db = await fresh();
    const attemptId = await runningAttempt(db, key("l1"));
    await insertResult(db.db, attemptId, { checkId: "a", status: "failed" });
    await insertResult(db.db, attemptId, { checkId: "b", status: "failed" });
    const rowsBefore = await db.rows(RESULTS);

    const logs = await sweep(db, lessons("l1"));

    expect(await db.rows(ATTEMPTS)).toEqual([
      { course_id: COURSE_ID, lesson_id: "l1", status: "failed", has_end: true },
    ]);
    expect(await db.rows(RESULTS)).toEqual(rowsBefore);
    expect(rowsBefore).toHaveLength(2);
    expect(logs.errors).toEqual([]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      summary(
        "1 running, 1 finished, 0 already finished, 0 gone, 0 unfinishable, 0 skipped, 0 failed",
      ),
    );
  });

  it("I-sw-2 gives a rowless check a web-restart error and writes the lesson outcome", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("l1"), "not-passed");
    const attemptId = await insertAttempt(db.db, key("l1"), {
      status: "running",
      included: [
        { checkId: "a", checkKind: "command" },
        { checkId: "b", checkKind: "command" },
      ],
    });
    await insertResult(db.db, attemptId, { checkId: "a", status: "passed" });
    const [rowA] = await db.rows(RESULTS);

    const logs = await sweep(db, lessons("l1"));

    const rows = await db.rows(RESULTS);
    expect(rows[0]).toEqual(rowA);
    expect(rows[1]).toMatchObject({
      check_id: "b",
      status: "error",
      raw_error: "platform-stop: web-restart",
    });
    expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "error" }]);
    // a passed and b open with an uncounted error derive in-progress, which only
    // applyLessonOutcome writes.
    expect(await db.rows("SELECT status FROM lesson_progress")).toEqual([
      { status: "in-progress" },
    ]);
    expect(logs.errors).toEqual([]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      summary(
        "1 running, 1 finished, 0 already finished, 0 gone, 0 unfinishable, 0 skipped, 0 failed",
      ),
    );
  });

  it("I-sw-3 finishes only the attempt of a visible lesson in a readable course", async () => {
    const db = await fresh();
    await runningAttempt(db, key("l1"));
    await runningAttempt(db, key("draft"));
    await runningAttempt(db, key("l1", "broken-course"));
    await runningAttempt(db, key("l1", "gone-course"));
    const every: EveryCourse = {
      kind: "courses",
      courses: [
        {
          kind: "course-failure",
          error: new CourseReadError(
            "broken-course",
            "broken-course/course.yaml",
            "id is not the directory name",
          ),
        },
        {
          kind: "course",
          tree: tree([
            readyLesson("l1", [commandCheck("a"), commandCheck("b")]),
            readyLesson("draft", [commandCheck("a"), commandCheck("b")], "draft"),
          ]),
        },
      ],
    };

    const logs = await sweep(db, every);

    expect(await db.rows(ATTEMPTS)).toEqual([
      { course_id: COURSE_ID, lesson_id: "draft", status: "running", has_end: false },
      { course_id: COURSE_ID, lesson_id: "l1", status: "error", has_end: true },
      { course_id: "broken-course", lesson_id: "l1", status: "running", has_end: false },
      { course_id: "gone-course", lesson_id: "l1", status: "running", has_end: false },
    ]);
    expect((await db.rows(RESULTS)).map((row) => row.lesson_id)).toEqual(["l1", "l1"]);
    expect(logs.errors).toEqual([]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      summary(
        "4 running, 1 finished, 0 already finished, 0 gone, 0 unfinishable, 3 skipped, 0 failed",
      ),
    );
  });

  it("I-sw-4 leaves every attempt alone when the course root fails", async () => {
    const db = await fresh();
    await runningAttempt(db, key("l1"));
    await runningAttempt(db, key("l2"));

    const logs = await sweep(db, {
      kind: "root-failure",
      error: new CourseRootReadError(".", "missing"),
    });

    expect(await db.rows("SELECT status FROM attempts")).toEqual([
      { status: "running" },
      { status: "running" },
    ]);
    expect(await db.rows(RESULTS)).toEqual([]);
    expect(logs.errors).toEqual([]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      summary(
        "2 running, 0 finished, 0 already finished, 0 gone, 0 unfinishable, 2 skipped, 0 failed",
      ),
    );
  });

  it("I-sw-5 keeps an end committed while it waited and skips a deleted attempt", async () => {
    const db = await fresh();
    const finishedId = await runningAttempt(db, key("l1"));
    await insertResult(db.db, finishedId, { checkId: "a", status: "passed" });
    await insertResult(db.db, finishedId, { checkId: "b", status: "passed" });
    await runningAttempt(db, key("l2"));
    // Constant text: the holder finishes l1 at a fixed time and deletes l2, then waits.
    const holder = await holdLock(db, [
      "UPDATE attempts SET status = 'failed', finished_at = '2026-01-01T00:00:00Z' " +
        "WHERE lesson_id = 'l1'",
      "DELETE FROM attempts WHERE lesson_id = 'l2'",
    ]);
    let swept: Promise<Logs> | undefined;
    try {
      swept = sweep(db, lessons("l1", "l2"));
      await waitUntilBlockedBy(db, holder.pid);
      await holder.release();
      const logs = await swept;

      expect(await db.rows("SELECT lesson_id, status, finished_at FROM attempts")).toEqual([
        { lesson_id: "l1", status: "failed", finished_at: "2026-01-01 00:00:00+00" },
      ]);
      expect(logs.errors).toEqual([]);
      expect(logs.info).toHaveLength(1);
      expect(logs.info[0]).toMatch(
        summary(
          "2 running, 0 finished, 1 already finished, 1 gone, 0 unfinishable, 0 skipped, 0 failed",
        ),
      );
    } finally {
      await holder.release();
      await swept?.catch(() => undefined);
    }
  });

  it("I-sw-6 gives up on a held attempt row within the bound, then goes on", async () => {
    const db = await fresh();
    await runningAttempt(db, key("l1"), 0);
    await runningAttempt(db, key("l2"), 1);
    const order = await db.rows("SELECT lesson_id FROM attempts ORDER BY started_at, id");
    expect(order).toEqual([{ lesson_id: "l1" }, { lesson_id: "l2" }]);
    // Constant text: the row lock a finish of l1 would hold.
    const holder = await holdLock(db, [
      "SELECT 1 FROM attempts WHERE lesson_id = 'l1' FOR NO KEY UPDATE",
    ]);
    let swept: Promise<Logs> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timedOut = new Promise<"timed-out">((resolve) => {
        timer = setTimeout(() => resolve("timed-out"), LOCK_BOUND_UPPER_MS);
      });

      const calledAt = performance.now();
      swept = sweep(db, lessons("l1", "l2"));
      const settled = await Promise.race([swept, timedOut]);
      const elapsedMs = performance.now() - calledAt;

      expect(settled).not.toBe("timed-out");
      expect(elapsedMs).toBeGreaterThanOrEqual(
        STALE_FINISH_LOCK_TIMEOUT_MS - LOWER_BOUND_MARGIN_MS,
      );
      const logs = await swept;
      expect(logs.errors).toEqual([
        `web: stale attempt sweep failed for ${COURSE_ID}/l1: Error (55P03)`,
      ]);
      expect(logs.info).toHaveLength(1);
      expect(logs.info[0]).toMatch(
        summary(
          "2 running, 1 finished, 0 already finished, 0 gone, 0 unfinishable, 0 skipped, 1 failed",
        ),
      );
      expect(await db.rows("SELECT lesson_id, status FROM attempts ORDER BY lesson_id")).toEqual([
        { lesson_id: "l1", status: "running" },
        { lesson_id: "l2", status: "error" },
      ]);
      await holder.release();
    } finally {
      clearTimeout(timer);
      // Released before the sweep is awaited, so a sweep that never gave up settles now.
      await holder.release();
      await swept?.catch(() => undefined);
    }
  });

  it("I-sw-7 leaves attempts no call can finish running and names their recovery", async () => {
    const db = await fresh();
    // Stands in for a database a newer image migrated and wrote a check kind into, met by an older
    // image after a rollback. Constant text.
    await db.db.execute("ALTER TABLE attempts DROP CONSTRAINT attempts_included_check_kinds_check");
    await seedProgress(db.db, key("l1"));
    await insertAttempt(db.db, key("l1"), {
      status: "running",
      included: [],
      startedAt: startedAt(0),
    });
    await seedProgress(db.db, key("l2"));
    await db.db.insert(attempts).values({
      ...key("l2"),
      status: "running",
      startedAt: startedAt(1),
      includedCheckIds: ["a"],
      includedCheckKinds: ["retired-kind"],
    });
    await runningAttempt(db, key("l3"), 2);

    const logs = await sweep(db, lessons("l1", "l2", "l3"));

    const cannotFinish = `web: stale attempt sweep cannot finish ${COURSE_ID}`;
    expect(logs.errors).toEqual([
      `${cannotFinish}/l1: no-included-checks; delete or finish the attempt row by hand`,
      `${cannotFinish}/l2: unknown-stored-kind; start a web image that knows its check kinds`,
    ]);
    expect(await db.rows(ENDS)).toEqual([
      { lesson_id: "l1", status: "running", has_end: false },
      { lesson_id: "l2", status: "running", has_end: false },
      { lesson_id: "l3", status: "error", has_end: true },
    ]);
    expect((await db.rows(RESULTS)).map((row) => row.lesson_id)).toEqual(["l3", "l3"]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      summary(
        "3 running, 1 finished, 0 already finished, 0 gone, 2 unfinishable, 0 skipped, 0 failed",
      ),
    );
  });
});
