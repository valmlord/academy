import { createDb } from "@academy/db";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import type { EveryCourse } from "@/lib/course/courses";
import { CourseReadError, CourseRootReadError } from "@/lib/course/errors";
import type { CourseTree } from "@/lib/course/read";
import { type OutcomeTarget, recomputeLessonOutcome } from "@/lib/progress/outcome-writer";
import { recomputeOutcomesOnStartup } from "@/lib/progress/recompute";
import type { CheckKind } from "@/lib/progress/shipped-kinds";
import { commandCheck, hiddenTaskCheck, quizCheck, SHIPPED_BEFORE_39 } from "@/test/progress-facts";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  failures,
  finishedAttempt,
  type SeededLesson,
  seedProgress,
} from "./progress-seed";

// I-recompute (#101 design 6.5): the startup recompute over course trees built in the test.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER = "user_a";
// A lock held longer than this bound means the recompute waited for it instead of timing out.
const LOCKED_CALL_BOUND_MS = 10_000;

function key(lessonId: string, userId = USER): SeededLesson {
  return { userId, courseId: COURSE_ID, lessonId };
}

interface Logs {
  info: string[];
  errors: string[];
}

async function recompute(
  db: TestDatabase,
  course: CourseTree | EveryCourse,
  shippedKinds?: ReadonlySet<CheckKind>,
): Promise<Logs> {
  const every: EveryCourse =
    "kind" in course ? course : { kind: "courses", courses: [{ kind: "course", tree: course }] };
  const logs: Logs = { info: [], errors: [] };
  await recomputeOutcomesOnStartup({
    databaseUrl: db.url,
    readCourses: async () => every,
    logInfo: (line) => logs.info.push(line),
    logError: (line) => logs.errors.push(line),
    shippedKinds,
  });
  return logs;
}

const PROGRESS = `SELECT lesson_id, status, updated_at::text AS updated_at,
  completed_at::text AS completed_at FROM lesson_progress ORDER BY lesson_id`;
const PROGRESS_BY_COURSE = `SELECT course_id, lesson_id, status, updated_at::text AS updated_at,
  completed_at::text AS completed_at FROM lesson_progress ORDER BY course_id, lesson_id`;
const CLOSURES = `SELECT lesson_id, check_id, check_kind, attempt_limit, failed_count,
  closed_at::text AS closed_at FROM check_closures ORDER BY lesson_id, check_id, check_kind`;

async function statusOf(db: TestDatabase, lessonId: string): Promise<unknown> {
  return (await db.rows(PROGRESS)).find((row) => row.lesson_id === lessonId)?.status;
}

// Injected instead of the real set, which counts quiz since #36, so the quiz checks of (f) and (g)
// stay uncounted and their lessons keep no counted check; the real set is guarded by
// shipped-kinds.test.ts and by I-rq1, I-rq2.
const COMMAND_ONLY: ReadonlySet<CheckKind> = new Set<CheckKind>(["command"]);

type ProgressRow = Record<string, unknown> | undefined;

interface DoneAndFailedRows {
  done: ProgressRow;
  failed: ProgressRow;
}

async function doneAndFailedRows(db: TestDatabase): Promise<DoneAndFailedRows> {
  const rows = await db.rows(PROGRESS);
  return {
    done: rows.find((row) => row.lesson_id === "done"),
    failed: rows.find((row) => row.lesson_id === "failed"),
  };
}

/**
 * Brings lesson `done` to completed and lesson `failed` to not-passed through the writer under
 * their original command checks, then runs the startup recompute over `changed` and returns its logs.
 */
async function recomputeAfterLosingCountedChecks(
  db: TestDatabase,
  changed: CourseTree,
): Promise<{ before: DoneAndFailedRows; after: DoneAndFailedRows; logs: Logs }> {
  await seedProgress(db.db, key("done"));
  await finishedAttempt(db.db, key("done"), [{ checkId: "a", status: "passed" }]);
  await recomputeLessonOutcome(
    db.db,
    { userId: USER, courseId: COURSE_ID, lesson: readyLesson("done", [commandCheck("a")]) },
    COMMAND_ONLY,
  );
  await seedProgress(db.db, key("failed"));
  await failures(db.db, key("failed"), 2, "b");
  await recomputeLessonOutcome(
    db.db,
    {
      userId: USER,
      courseId: COURSE_ID,
      lesson: readyLesson("failed", [commandCheck("b", { limit: 2 })]),
    },
    COMMAND_ONLY,
  );
  const before = await doneAndFailedRows(db);

  const logs = await recompute(db, changed, COMMAND_ONLY);

  return { before, after: await doneAndFailedRows(db), logs };
}

describe("I-recompute recomputeOutcomesOnStartup", () => {
  it("(a) updates a not-passed row whose closed check was removed from the lesson", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("l1"));
    await finishedAttempt(db.db, key("l1"), [{ checkId: "a", status: "passed" }]);
    await failures(db.db, key("l1"), 2, "b");
    await recomputeLessonOutcome(db.db, {
      userId: USER,
      courseId: COURSE_ID,
      lesson: readyLesson("l1", [commandCheck("a"), commandCheck("b", { limit: 2 })]),
    });
    const before = await statusOf(db, "l1");

    await recompute(db, tree([readyLesson("l1", [commandCheck("a")])]));

    expect(before).toBe("not-passed");
    expect(await statusOf(db, "l1")).toBe("completed");
  });

  it("(b) persists the closure of a completed lesson's later check at a lowered limit and keeps it after the limit is raised", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("l1"), "completed");
    await failures(db.db, key("l1"), 5, "late");
    const withLimit = (limit: number): CourseTree =>
      tree([readyLesson("l1", [commandCheck("late", { limit })])]);

    await recompute(db, withLimit(5));
    const closures = await db.rows(CLOSURES);
    await recompute(db, withLimit(10));

    expect(closures).toEqual([
      expect.objectContaining({
        lesson_id: "l1",
        check_id: "late",
        check_kind: "command",
        attempt_limit: 5,
      }),
    ]);
    expect(await db.rows(CLOSURES)).toEqual(closures);
    expect(await statusOf(db, "l1")).toBe("completed");
  });

  it("(c) leaves rows of invisible lessons and of other courses untouched", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("draft"));
    await seedProgress(db.db, key("gone"));
    await seedProgress(db.db, { userId: USER, courseId: "other-course", lessonId: "l1" });
    for (const lessonId of ["draft", "gone"]) {
      await finishedAttempt(db.db, key(lessonId), [{ checkId: "a", status: "passed" }]);
    }
    const before = await db.rows(PROGRESS);

    const logs = await recompute(
      db,
      tree([readyLesson("draft", [commandCheck("a")], "draft"), readyLesson("l1", [])]),
    );

    expect(await db.rows(PROGRESS)).toEqual(before);
    expect(logs.info).toEqual([expect.stringContaining("3 rows, 0 changed, 3 skipped, 0 failed")]);
  });

  it("(d) logs the summary line with the failed count and the elapsed time", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("l1"));
    await seedProgress(db.db, key("l2"));
    await finishedAttempt(db.db, key("l1"), [{ checkId: "a", status: "passed" }]);

    const logs = await recompute(
      db,
      tree([readyLesson("l1", [commandCheck("a")]), readyLesson("l2", [commandCheck("a")])]),
    );

    expect(logs.errors).toEqual([]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      /^web: lesson outcomes recomputed: 2 rows, 1 changed, 0 skipped, 0 failed in \d+ ms$/,
    );
  });

  it("(e) skips a row whose lock another process holds, within the bound, and updates the other row", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("l1"));
    await seedProgress(db.db, key("l2"));
    for (const lessonId of ["l1", "l2"]) {
      await finishedAttempt(db.db, key(lessonId), [{ checkId: "a", status: "passed" }]);
    }
    // Longer than the release timer, so the server never ends the hold first.
    const holder = createDb(db.url, { idleInTransactionTimeoutMs: 2 * LOCKED_CALL_BOUND_MS });
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let signalLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const holding = holder.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM lesson_progress WHERE lesson_id = 'l1' FOR NO KEY UPDATE`);
      signalLocked();
      await released;
    });
    // Released only after the bound, so a recompute that waits for the lock cannot finish inside it.
    const releaseTimer = setTimeout(release, LOCKED_CALL_BOUND_MS + 1_000);
    try {
      await locked;
      const startedAt = performance.now();

      const logs = await recompute(
        db,
        tree([readyLesson("l1", [commandCheck("a")]), readyLesson("l2", [commandCheck("a")])]),
      );
      const elapsedMs = performance.now() - startedAt;

      expect(elapsedMs).toBeLessThan(LOCKED_CALL_BOUND_MS);
      expect(logs.errors).toEqual([
        `web: lesson outcome recompute failed for ${COURSE_ID}/l1: Error (55P03)`,
      ]);
      expect(logs.info[0]).toContain("2 rows, 1 changed, 0 skipped, 1 failed");
      release();
      await holding;
      expect(await statusOf(db, "l1")).toBe("in-progress");
      expect(await statusOf(db, "l2")).toBe("completed");
    } finally {
      clearTimeout(releaseTimer);
      release();
      await holding;
      await holder.close();
    }
  }, 30_000);

  it("(f) keeps a completed row completed with its first completed_at and moves a not-passed row to in-progress when every counted check is removed from the lesson", async () => {
    database = await testDatabase();
    const changed = tree([
      readyLesson("done", [quizCheck("q", { limit: 3 })]),
      readyLesson("failed", [quizCheck("q", { limit: 3 })]),
    ]);

    const { before, after, logs } = await recomputeAfterLosingCountedChecks(database, changed);

    expect(before.done?.status).toBe("completed");
    expect(before.done?.completed_at).toEqual(expect.any(String));
    expect(before.failed?.status).toBe("not-passed");
    expect(logs.errors).toEqual([]);
    expect(after.done?.status).toBe("completed");
    expect(after.done?.completed_at).toBe(before.done?.completed_at);
    expect(after.failed?.status).toBe("in-progress");
  });

  it("(g) keeps a completed row completed with its first completed_at and moves a not-passed row to in-progress when the lesson's only check changes to an unshipped kind", async () => {
    database = await testDatabase();
    const changed = tree([
      readyLesson("done", [quizCheck("a", { limit: 2 })]),
      readyLesson("failed", [quizCheck("b", { limit: 2 })]),
    ]);

    const { before, after, logs } = await recomputeAfterLosingCountedChecks(database, changed);

    expect(before.done?.status).toBe("completed");
    expect(before.done?.completed_at).toEqual(expect.any(String));
    expect(before.failed?.status).toBe("not-passed");
    expect(logs.errors).toEqual([]);
    expect(after.done?.status).toBe("completed");
    expect(after.done?.completed_at).toBe(before.done?.completed_at);
    expect(after.failed?.status).toBe("in-progress");
  });

  it("logs the root failure and writes nothing when the course root fails", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("l1"));
    await finishedAttempt(db.db, key("l1"), [{ checkId: "a", status: "passed" }]);
    const before = await db.rows(PROGRESS);

    const logs = await recompute(db, {
      kind: "root-failure",
      error: new CourseRootReadError(".", "missing"),
    });

    expect(logs).toEqual({
      info: [],
      errors: ["web: lesson outcome recompute skipped: root: .: missing"],
    });
    expect(await db.rows(PROGRESS)).toEqual(before);
  });

  it("recomputes a readable course while a failing and an unlisted course keep their rows", async () => {
    database = await testDatabase();
    const db = database;
    const readable = { userId: USER, courseId: "fixture-course", lessonId: "l1" };
    const failing = { userId: USER, courseId: "broken-course", lessonId: "l1" };
    const unlisted = { userId: USER, courseId: "gone-course", lessonId: "l1" };
    for (const lesson of [readable, failing, unlisted]) {
      await seedProgress(db.db, lesson);
      await finishedAttempt(db.db, lesson, [{ checkId: "a", status: "passed" }]);
    }
    const untouched = async (): Promise<unknown> =>
      (await db.rows(PROGRESS_BY_COURSE)).filter((row) => row.course_id !== readable.courseId);
    const before = await untouched();

    const logs = await recompute(db, {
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
        { kind: "course", tree: tree([readyLesson("l1", [commandCheck("a")])], "fixture-course") },
      ],
    });

    expect(await untouched()).toEqual(before);
    expect(
      (await db.rows(PROGRESS_BY_COURSE)).find((row) => row.course_id === readable.courseId)
        ?.status,
    ).toBe("completed");
    expect(logs.errors).toEqual([
      "web: lesson outcome recompute skipped: course broken-course: broken-course/course.yaml: id is not the directory name",
      "web: lesson outcome recompute skipped: course gone-course: no course directory, rows: 1",
    ]);
    expect(logs.info).toHaveLength(1);
    expect(logs.info[0]).toMatch(
      /^web: lesson outcomes recomputed: 3 rows, 1 changed, 2 skipped, 0 failed in \d+ ms$/,
    );
  });
});

describe("first start with the quiz counted (#36 design 5.5)", () => {
  // The shipped set before #36, under which the stored statuses below were written.
  const BEFORE_36: ReadonlySet<CheckKind> = new Set<CheckKind>(["command", "bug-hunt", "rubric"]);
  const DONE = readyLesson("done", [commandCheck("a"), quizCheck("q", { limit: 3 })]);
  const FAILED = readyLesson("failed", [
    commandCheck("b", { limit: 2 }),
    quizCheck("q", { limit: 3 }),
  ]);

  function target(lesson: OutcomeTarget["lesson"]): OutcomeTarget {
    return { userId: USER, courseId: COURSE_ID, lesson };
  }

  it("I-rq1 keeps a lesson completed before #36 completed with its completed_at although its quiz is untouched", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("done"));
    await finishedAttempt(db.db, key("done"), [{ checkId: "a", status: "passed" }]);
    await recomputeLessonOutcome(db.db, target(DONE), BEFORE_36);
    const before = (await db.rows(PROGRESS)).find((row) => row.lesson_id === "done");

    const logs = await recompute(db, tree([DONE, FAILED]));

    const after = (await db.rows(PROGRESS)).find((row) => row.lesson_id === "done");
    expect(before?.status).toBe("completed");
    expect(logs.errors).toEqual([]);
    expect(after?.status).toBe("completed");
    expect(after?.completed_at).toBe(before?.completed_at);
  });

  it("I-rq2 moves a lesson not passed before #36 to in progress when its quiz is untouched", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("failed"));
    await failures(db.db, key("failed"), 2, "b");
    await recomputeLessonOutcome(db.db, target(FAILED), BEFORE_36);
    const before = await statusOf(db, "failed");

    const logs = await recompute(db, tree([DONE, FAILED]));

    expect(before).toBe("not-passed");
    expect(logs.errors).toEqual([]);
    expect(await statusOf(db, "failed")).toBe("in-progress");
  });
});

describe("first start with hidden-task counted (#39)", () => {
  const DONE = readyLesson("done", [commandCheck("a"), hiddenTaskCheck("h", 2, { limit: 3 })]);
  const FAILED = readyLesson("failed", [
    commandCheck("b", { limit: 2 }),
    hiddenTaskCheck("h", 2, { limit: 3 }),
  ]);

  function target(lesson: OutcomeTarget["lesson"]): OutcomeTarget {
    return { userId: USER, courseId: COURSE_ID, lesson };
  }

  it("I-rh1 keeps a lesson completed before #39 completed with its completed_at although its hidden task is untouched", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("done"));
    await finishedAttempt(db.db, key("done"), [{ checkId: "a", status: "passed" }]);
    await recomputeLessonOutcome(db.db, target(DONE), SHIPPED_BEFORE_39);
    const before = (await db.rows(PROGRESS)).find((row) => row.lesson_id === "done");

    const logs = await recompute(db, tree([DONE, FAILED]));

    const after = (await db.rows(PROGRESS)).find((row) => row.lesson_id === "done");
    expect(before?.status).toBe("completed");
    expect(logs.errors).toEqual([]);
    expect(after?.status).toBe("completed");
    expect(after?.completed_at).toBe(before?.completed_at);
  });

  it("I-rh2 moves a lesson not passed before #39 to in progress when its hidden task is untouched", async () => {
    database = await testDatabase();
    const db = database;
    await seedProgress(db.db, key("failed"));
    await failures(db.db, key("failed"), 2, "b");
    await recomputeLessonOutcome(db.db, target(FAILED), SHIPPED_BEFORE_39);
    const before = await statusOf(db, "failed");

    const logs = await recompute(db, tree([DONE, FAILED]));

    expect(before).toBe("not-passed");
    expect(logs.errors).toEqual([]);
    expect(await statusOf(db, "failed")).toBe("in-progress");
  });
});
