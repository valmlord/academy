import { randomUUID } from "node:crypto";
import type { Lesson, QuizFile } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRunLockKey, START_LOCK_TIMEOUT_MS } from "@/lib/check-run/lock";
import type { CourseLookup } from "@/lib/course/courses";
import { readAttemptHistory } from "@/lib/progress/check-state";
import { readLessonStarted } from "@/lib/progress/lesson-started";
import type { OutcomeTarget } from "@/lib/progress/outcome-writer";
import { createQuestionCheck, type QuestionCheckResult } from "@/lib/quiz/check-question";
import type { OrdinaryQuizViewData } from "@/lib/quiz/ordinary-view-data";
import { createQuizRead, type LessonQuizData } from "@/lib/quiz/read";
import { createQuizRestart, type QuizRestartResult } from "@/lib/quiz/restart";
import type { SessionData } from "@/lib/session-reader";
import type { ReadSession } from "@/lib/workspace/environment";
import { commandCheck, quizCheck } from "@/test/progress-facts";
import { quizOf } from "@/test/quiz-fixtures";
import { type Holder, holdLock, LOWER_BOUND_MARGIN_MS } from "./check-run-helpers";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  finishedAttempt,
  type SeededLesson,
  seedProgress,
  seedUser,
} from "./progress-seed";

// The check of one question and the restart of an ordinary quiz over a migrated database, one fresh
// database per test.

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER = "user_q";
const OTHER_USER = "user_other";
const QUIZ_CHECK_ID = "quiz";
// passScore 0.6 of three questions needs two right.
const QUIZ: QuizFile = quizOf([{ correct: ["a"] }, { correct: ["b"] }, { correct: ["c"] }]);
const RIGHT = [["a"], ["b"], ["c"]];
const WRONG = [["b"], ["c"], ["a"]];
const EXAM: QuizFile = quizOf(Array.from({ length: 13 }, () => ({ correct: ["a"] })));

const quiz = { ...quizCheck(QUIZ_CHECK_ID, { limit: 3 }), passScore: 0.6 };
const MIXED: Lesson = readyLesson("mixed", [commandCheck("a"), quiz]);
const QUIZ_ONLY: Lesson = readyLesson("quiz-only", [quiz]);
const EXAM_LESSON: Lesson = readyLesson("exam", [quiz]);
const COURSE_TREE = tree([MIXED, QUIZ_ONLY, EXAM_LESSON]);
// tree() puts lesson n of the list in 00-module/0n-lesson.
const EXAM_DIR = "00-module/03-lesson";
// Shorter than the lock_timeout of the waiting requests, so a missing waiter fails here first.
const LOCK_WAITERS_LIMIT_MS = 1_500;

function key(lessonId: string, userId = USER): SeededLesson {
  return { userId, courseId: COURSE_ID, lessonId };
}

function target(lesson: Lesson): OutcomeTarget {
  return { userId: USER, courseId: COURSE_ID, lesson };
}

function sessionOf(userId: string): ReadSession {
  const session: SessionData = {
    user: { id: userId, email: `${userId}@example.com`, name: "Learner" },
    session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
  };
  return async () => session;
}

interface Harness {
  lines: string[];
  /** The quiz file the actions read; a test replaces it to change the course. */
  setQuiz: (changed: QuizFile) => void;
  check: (
    lessonId: string,
    attemptId: string,
    questionNumber: number,
    optionIds: string[],
    userId?: string,
  ) => Promise<QuestionCheckResult>;
  restart: (lessonId: string, attemptId: string) => Promise<QuizRestartResult>;
  read: (lessonId: string) => Promise<LessonQuizData>;
  deps: Parameters<typeof createQuestionCheck>[0];
}

function harness(db: TestDatabase): Harness {
  const lines: string[] = [];
  let current = QUIZ;
  const deps = {
    getCourseById: async (courseId: unknown): Promise<CourseLookup> =>
      courseId === COURSE_ID ? { kind: "course", tree: COURSE_TREE } : { kind: "not-found" },
    getQuizFile: async (lessonDir: string) => (lessonDir === EXAM_DIR ? EXAM : current),
    db: () => db.db,
    log: (line: string) => {
      lines.push(line);
    },
  };
  const checkQuestion = createQuestionCheck(deps);
  const restartQuiz = createQuizRestart(deps);
  const readQuiz = createQuizRead(deps);
  return {
    lines,
    deps,
    setQuiz: (changed) => {
      current = changed;
    },
    check: (lessonId, attemptId, questionNumber, optionIds, userId = USER) =>
      checkQuestion(sessionOf(userId), COURSE_ID, lessonId, {
        attemptId,
        questionId: `q${questionNumber}`,
        optionIds,
      }),
    restart: (lessonId, attemptId) =>
      restartQuiz(sessionOf(USER), COURSE_ID, lessonId, { attemptId }),
    read: async (lessonId) => {
      const result = await readQuiz(sessionOf(USER), COURSE_ID, lessonId);
      if (result.kind !== "view") throw new Error(`the quiz of ${lessonId} was not read`);
      return result.quiz;
    },
  };
}

async function fresh(): Promise<{ db: TestDatabase; h: Harness }> {
  database = await testDatabase();
  await seedUser(database.db, USER);
  return { db: database, h: harness(database) };
}

function viewOf(result: QuestionCheckResult | QuizRestartResult): OrdinaryQuizViewData {
  if (!("view" in result)) throw new Error(`expected a quiz view, got ${result.kind}`);
  return result.view;
}

/** Checks the questions in order from the first and returns the last answer. */
async function answerAll(
  h: Harness,
  lessonId: string,
  attemptId: string,
  answers: string[][],
): Promise<QuestionCheckResult> {
  let last: QuestionCheckResult = { kind: "failed" };
  for (const [index, optionIds] of answers.entries()) {
    last = await h.check(lessonId, attemptId, index + 1, optionIds);
    expect(last.kind).toBe("answered");
  }
  return last;
}

const EVERY_ROW = `SELECT
  (SELECT json_agg(t ORDER BY t.id) FROM attempts t) AS attempts,
  (SELECT json_agg(t ORDER BY t.attempt_id) FROM check_results t) AS results,
  (SELECT json_agg(t) FROM check_closures t) AS closures,
  (SELECT json_agg(t) FROM quiz_open_attempts t) AS open,
  (SELECT json_agg(t) FROM enrollments t) AS enrollments,
  (SELECT json_agg(t ORDER BY t.lesson_id) FROM lesson_progress t) AS progress`;
const OPEN_ROWS = "SELECT attempt_id, answers FROM quiz_open_attempts";
const QUIZ_ATTEMPTS = `SELECT a.id, a.status, r.status AS result_status, r.score, r.details
  FROM attempts a JOIN check_results r ON r.attempt_id = a.id
  WHERE r.check_kind = 'quiz' ORDER BY a.started_at`;

async function statusOf(db: TestDatabase, lessonId: string): Promise<unknown> {
  const rows = await db.rows("SELECT lesson_id, status FROM lesson_progress");
  return rows.find((row) => row.lesson_id === lessonId)?.status;
}

/** Holds the lesson lock the actions take, until `release()`. */
async function holdLessonLock(db: TestDatabase, lessonId: string): Promise<Holder> {
  const [lockClass, hash] = checkRunLockKey(key(lessonId));
  return holdLock(db, [`SELECT pg_advisory_xact_lock(${lockClass}, ${hash})`]);
}

const LOCK_WAITERS = `SELECT count(*)::int AS waiters FROM pg_stat_activity
  WHERE datname = current_database() AND wait_event_type = 'Lock'`;

async function waitForLockWaiters(db: TestDatabase, count: number): Promise<void> {
  await vi.waitFor(async () => expect(await db.rows(LOCK_WAITERS)).toEqual([{ waiters: count }]), {
    timeout: LOCK_WAITERS_LIMIT_MS,
    interval: 20,
  });
}

interface Overlap<First, Second> {
  first: First;
  second: Second;
  /** Whether the second waited for the first, not for the table the test holds. */
  hasQueued: boolean;
}

/**
 * Runs both with the open attempts readable but not writable until both wait. Without the lesson lock both
 * would decide on the same stored state and then write one after the other.
 */
async function overlapping<First, Second>(
  db: TestDatabase,
  first: () => Promise<First>,
  second: () => Promise<Second>,
): Promise<Overlap<First, Second>> {
  const holder = await holdLock(db, ["LOCK TABLE quiz_open_attempts IN SHARE MODE"]);
  try {
    const firstCall = first();
    await waitForLockWaiters(db, 1);
    const secondCall = second();
    await waitForLockWaiters(db, 2);
    const [row] = await db.rows(
      `SELECT count(*)::int AS waiters FROM pg_stat_activity
       WHERE ${holder.pid} = ANY (pg_blocking_pids(pid))`,
    );
    await holder.release();
    return { first: await firstCall, second: await secondCall, hasQueued: row?.waiters === 1 };
  } finally {
    await holder.release();
  }
}

describe("checkQuizQuestion", () => {
  it("stores the first checked question under the sent id and starts the lesson, with no record", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();

    const result = await h.check("quiz-only", attemptId, 1, ["b"]);

    expect(result).toMatchObject({
      kind: "answered",
      verdict: { questionId: "q1", optionIds: ["b"], isCorrect: false },
      view: { attemptId, hasPassed: false, result: null },
    });
    expect(await db.rows(OPEN_ROWS)).toEqual([{ attempt_id: attemptId, answers: { q1: ["b"] } }]);
    expect(await db.rows("SELECT id FROM attempts")).toEqual([]);
    expect(await statusOf(db, "quiz-only")).toBe("in-progress");
    expect(h.lines).toEqual([]);
  });

  it("turns the last checked question into one attempt with the sent id and deletes the open row", async () => {
    const { db, h } = await fresh();
    await seedProgress(db.db, key("mixed"));
    await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "passed" }]);
    const attemptId = randomUUID();

    const result = await answerAll(h, "mixed", attemptId, [["a"], ["c"], ["c"]]);

    const answers = { q1: ["a"], q2: ["c"], q3: ["c"] };
    expect(result).toMatchObject({
      verdict: { questionId: "q3", isCorrect: true, explanation: "Explanation 3" },
      view: { hasPassed: true, checked: [], result: { isPassed: true, correctCount: 2, answers } },
    });
    expect(await db.rows(QUIZ_ATTEMPTS)).toEqual([
      {
        id: attemptId,
        status: "passed",
        result_status: "passed",
        score: 2 / 3,
        details: { attemptNumber: 1, answers, correctCount: 2, questionCount: 3 },
      },
    ]);
    expect(await db.rows(OPEN_ROWS)).toEqual([]);
    expect(await statusOf(db, "mixed")).toBe("completed");
  });

  it("answers a retry of the last check with the same verdict and result and writes nothing", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    const first = await answerAll(h, "quiz-only", attemptId, WRONG);
    const before = await db.rows(EVERY_ROW);

    const again = await h.check("quiz-only", attemptId, 3, ["a"]);

    // With no attempt open, every view carries a fresh id.
    const { attemptId: _first, ...firstView } = viewOf(first);
    const { attemptId: _again, ...againView } = viewOf(again);
    expect(again).toMatchObject({ kind: "answered", verdict: { isCorrect: false } });
    expect(againView).toEqual(firstView);
    expect(await db.rows(EVERY_ROW)).toEqual(before);
  });

  it("records a failed retake after a pass and leaves the lesson completed", async () => {
    const { db, h } = await fresh();
    await answerAll(h, "quiz-only", randomUUID(), RIGHT);

    const result = await answerAll(h, "quiz-only", randomUUID(), WRONG);

    expect(viewOf(result)).toMatchObject({ hasPassed: true, result: { isPassed: false } });
    expect(viewOf(result).result).not.toHaveProperty("review");
    const records = await db.rows(QUIZ_ATTEMPTS);
    expect(records.map((row) => row.status)).toEqual(["passed", "failed"]);
    expect(records[1]?.details).toMatchObject({ attemptNumber: 2 });
    expect(await statusOf(db, "quiz-only")).toBe("completed");
  });

  it("keeps the quiz open and the lesson in progress after four failed attempts", async () => {
    const { db, h } = await fresh();
    for (let count = 0; count < 4; count += 1) {
      await answerAll(h, "quiz-only", randomUUID(), WRONG);
    }

    const result = await h.check("quiz-only", randomUUID(), 1, ["a"]);

    expect(result.kind).toBe("answered");
    expect(await db.rows("SELECT check_id FROM check_closures")).toEqual([]);
    expect(await statusOf(db, "quiz-only")).toBe("in-progress");
  });

  it("starts the changed quiz at question 1 and refuses the old question as quiz-changed", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["a"]);
    h.setQuiz(quizOf([{ correct: ["b"] }, { correct: ["b"] }, { correct: ["c"] }]));

    const refused = await h.check("quiz-only", attemptId, 2, ["b"]);
    const restarted = await h.check("quiz-only", attemptId, 1, ["b"]);

    expect(refused).toMatchObject({
      kind: "refused",
      reason: "quiz-changed",
      view: { attemptId, checked: [], result: null },
    });
    expect(restarted).toMatchObject({ kind: "answered", verdict: { isCorrect: true } });
    expect(await db.rows(OPEN_ROWS)).toEqual([{ attempt_id: attemptId, answers: { q1: ["b"] } }]);
  });

  it.each([
    { earlier: "passed", answers: RIGHT },
    { earlier: "failed", answers: WRONG },
  ])(
    "shows question 1 of a quiz changed during a retake after a $earlier attempt, in the refusal and on a page load",
    async ({ answers }) => {
      const { h } = await fresh();
      await answerAll(h, "quiz-only", randomUUID(), answers);
      const attemptId = randomUUID();
      await h.check("quiz-only", attemptId, 1, ["a"]);
      h.setQuiz(quizOf([{ correct: ["b"] }, { correct: ["b"] }, { correct: ["c"] }]));

      const refused = await h.check("quiz-only", attemptId, 2, ["b"]);
      const loaded = await h.read("quiz-only");

      expect(refused).toMatchObject({ kind: "refused", reason: "quiz-changed" });
      expect(viewOf(refused)).toMatchObject({ attemptId, checked: [], result: null });
      expect(loaded).toMatchObject({ mode: "ordinary", view: { checked: [], result: null } });
    },
  );

  it("counts unreadable stored answers as none and logs only the failure class", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["b"]);
    await db.rows(`UPDATE quiz_open_attempts SET answers = '{"q1": "SECRET-ANSWER"}'`);

    const result = await h.check("quiz-only", attemptId, 1, ["a"]);

    expect(result).toMatchObject({ kind: "answered", verdict: { isCorrect: true } });
    expect(h.lines).toEqual(["web: quiz open answers unreadable failure=other constraint=none"]);
  });

  it("answers failed for an id that is another learner's attempt, which stays unchanged and unseen", async () => {
    const { db, h } = await fresh();
    await seedUser(db.db, OTHER_USER);
    const foreignId = randomUUID();
    for (const [index, optionIds] of RIGHT.entries()) {
      await h.check("quiz-only", foreignId, index + 1, optionIds, OTHER_USER);
    }
    const foreign = await db.rows(QUIZ_ATTEMPTS);

    const first = await h.check("quiz-only", foreignId, 1, ["b"]);
    const second = await h.check("quiz-only", foreignId, 2, ["a"]);
    const last = await h.check("quiz-only", foreignId, 3, ["c"]);

    expect(viewOf(first)).toMatchObject({ hasPassed: false, result: null });
    expect(viewOf(second).checked.map((checked) => checked.isCorrect)).toEqual([false, false]);
    expect(last).toEqual({ kind: "failed" });
    expect(h.lines).toEqual([
      "web: quiz question check failed failure=unique-violation constraint=attempts_pkey",
    ]);
    expect(await db.rows(QUIZ_ATTEMPTS)).toEqual(foreign);
    expect(await db.rows(OPEN_ROWS)).toEqual([
      { attempt_id: foreignId, answers: { q1: ["b"], q2: ["a"] } },
    ]);
  });

  it.each<[string, unknown]>([
    ["no body", undefined],
    ["an attempt id that is no uuid", { attemptId: "1", questionId: "q1", optionIds: ["a"] }],
    ["no options", { attemptId: randomUUID(), questionId: "q1", optionIds: [] }],
    [
      "an extra field",
      { attemptId: randomUUID(), questionId: "q1", optionIds: ["a"], isCorrect: true },
    ],
  ])("answers invalid for %s and writes nothing", async (_label, body) => {
    const { db, h } = await fresh();
    const before = await db.rows(EVERY_ROW);

    const result = await createQuestionCheck(h.deps)(sessionOf(USER), COURSE_ID, "quiz-only", body);

    expect(result).toEqual({ kind: "invalid" });
    expect(await db.rows(EVERY_ROW)).toEqual(before);
  });

  it("answers unauthenticated without a session and writes nothing", async () => {
    const { db, h } = await fresh();
    const before = await db.rows(EVERY_ROW);
    const attemptId = randomUUID();

    const checked = await createQuestionCheck(h.deps)(async () => null, COURSE_ID, "quiz-only", {
      attemptId,
      questionId: "q1",
      optionIds: ["a"],
    });
    const restarted = await createQuizRestart(h.deps)(async () => null, COURSE_ID, "quiz-only", {
      attemptId,
    });

    expect([checked, restarted]).toEqual([
      { kind: "unauthenticated" },
      { kind: "unauthenticated" },
    ]);
    expect(await db.rows(EVERY_ROW)).toEqual(before);
  });

  it("answers invalid for an exam, check and restart, and leaves every table unchanged", async () => {
    const { db, h } = await fresh();
    await seedProgress(db.db, key("exam"));
    const before = await db.rows(EVERY_ROW);

    const checked = await h.check("exam", randomUUID(), 1, ["a"]);
    const restarted = await h.restart("exam", randomUUID());

    expect([checked, restarted]).toEqual([{ kind: "invalid" }, { kind: "invalid" }]);
    expect(await db.rows(EVERY_ROW)).toEqual(before);
  });

  it("answers failed after the lock timeout while the lesson lock is held, writing nothing", async () => {
    const { db, h } = await fresh();
    const before = await db.rows(EVERY_ROW);
    const holder = await holdLessonLock(db, "quiz-only");
    try {
      const calledAt = performance.now();

      const checked = await h.check("quiz-only", randomUUID(), 1, ["a"]);
      const elapsedMs = performance.now() - calledAt;
      const restarted = await h.restart("quiz-only", randomUUID());

      expect(elapsedMs).toBeGreaterThanOrEqual(START_LOCK_TIMEOUT_MS - LOWER_BOUND_MARGIN_MS);
      expect([checked, restarted]).toEqual([{ kind: "failed" }, { kind: "failed" }]);
      expect(h.lines).toEqual([
        "web: quiz question check failed failure=lock-timeout constraint=none",
        "web: quiz restart failed failure=lock-timeout constraint=none",
      ]);
      expect(await db.rows(EVERY_ROW)).toEqual(before);
    } finally {
      await holder.release();
    }
  });
});

describe("two requests at once", () => {
  it("gives two identical first checks one stored answer and equal replies", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    const send = (): Promise<QuestionCheckResult> => h.check("quiz-only", attemptId, 1, ["a"]);

    const { first, second } = await overlapping(db, send, send);

    expect(first.kind).toBe("answered");
    expect(second).toEqual(first);
    expect(await db.rows(OPEN_ROWS)).toEqual([{ attempt_id: attemptId, answers: { q1: ["a"] } }]);
  });

  it("finishes the attempt once for two identical last checks", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await answerAll(h, "quiz-only", attemptId, RIGHT.slice(0, 2));
    const send = (): Promise<QuestionCheckResult> => h.check("quiz-only", attemptId, 3, ["c"]);

    const { first, second } = await overlapping(db, send, send);

    expect([first.kind, second.kind]).toEqual(["answered", "answered"]);
    expect(await db.rows("SELECT id FROM attempts")).toEqual([{ id: attemptId }]);
  });

  it("stores the first of two different answers and refuses the second as another tab's", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["a"]);

    const { first, second } = await overlapping(
      db,
      () => h.check("quiz-only", attemptId, 2, ["a"]),
      () => h.check("quiz-only", attemptId, 2, ["b"]),
    );

    expect(first.kind).toBe("answered");
    expect(second).toMatchObject({ kind: "refused", reason: "other-tab" });
    expect(await db.rows(OPEN_ROWS)).toEqual([
      { attempt_id: attemptId, answers: { q1: ["a"], q2: ["a"] } },
    ]);
  });

  it("empties the attempt when a restart waits for a check", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["a"]);

    const { first, second, hasQueued } = await overlapping(
      db,
      () => h.check("quiz-only", attemptId, 2, ["b"]),
      () => h.restart("quiz-only", attemptId),
    );

    const newId = viewOf(second).attemptId;
    expect(first.kind).toBe("answered");
    expect(second).toMatchObject({ kind: "restarted", view: { checked: [] } });
    expect(newId).not.toBe(attemptId);
    expect(await db.rows(OPEN_ROWS)).toEqual([{ attempt_id: newId, answers: {} }]);
    // Written in this order, the rows come out the same without the lesson lock; the wait shows it.
    expect(hasQueued).toBe(true);
  });

  it("refuses a check that waited for a restart, and the attempt stays empty", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["a"]);

    const { first, second } = await overlapping(
      db,
      () => h.restart("quiz-only", attemptId),
      () => h.check("quiz-only", attemptId, 2, ["b"]),
    );

    const newId = viewOf(first).attemptId;
    expect(second).toMatchObject({
      kind: "refused",
      reason: "other-tab",
      view: { attemptId: newId, checked: [] },
    });
    expect(await db.rows(OPEN_ROWS)).toEqual([{ attempt_id: newId, answers: {} }]);
  });
});

describe("restartQuiz", () => {
  it("answers its own retry with the id already stored", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["a"]);
    const first = await h.restart("quiz-only", attemptId);

    const again = await h.restart("quiz-only", attemptId);

    expect(again).toEqual(first);
    expect(await db.rows(OPEN_ROWS)).toHaveLength(1);
  });

  it("keeps the finished attempt and stores nothing after the last check", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await answerAll(h, "quiz-only", attemptId, WRONG);
    const before = await db.rows(EVERY_ROW);

    const result = await h.restart("quiz-only", attemptId);

    expect(result.kind).toBe("restarted");
    expect(viewOf(result).attemptId).not.toBe(attemptId);
    expect(await db.rows(EVERY_ROW)).toEqual(before);
  });

  it("refuses to drop another tab's attempt and shows it", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("quiz-only", attemptId, 1, ["a"]);
    const before = await db.rows(EVERY_ROW);

    const result = await h.restart("quiz-only", randomUUID());

    expect(result).toMatchObject({
      kind: "refused",
      view: { attemptId, checked: [{ questionId: "q1" }] },
    });
    expect(await db.rows(EVERY_ROW)).toEqual(before);
  });
});

describe("the quiz as the page reads it", () => {
  it("shows a fresh id with nothing stored, then the open attempt, then its result", async () => {
    const { h } = await fresh();
    const attemptId = randomUUID();

    const untouched = await h.read("quiz-only");
    await answerAll(h, "quiz-only", attemptId, RIGHT.slice(0, 2));
    const open = await h.read("quiz-only");
    await h.check("quiz-only", attemptId, 3, ["c"]);
    const finished = await h.read("quiz-only");

    expect(untouched).toMatchObject({ mode: "ordinary", view: { checked: [], result: null } });
    expect(open).toMatchObject({
      mode: "ordinary",
      view: { attemptId, checked: [{ questionId: "q1" }, { questionId: "q2" }], result: null },
    });
    expect(finished).toMatchObject({
      mode: "ordinary",
      view: { hasPassed: true, checked: [], result: { isPassed: true, correctCount: 3 } },
    });
  });

  it("shows a quiz above twelve questions as an exam", async () => {
    const { h } = await fresh();

    expect(await h.read("exam")).toMatchObject({ mode: "exam", view: { state: "open" } });
  });
});

describe("other readers of the lesson", () => {
  it("keeps a run's number in the history when a quiz begun before it finishes after it", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await answerAll(h, "mixed", attemptId, RIGHT.slice(0, 2));
    // Stored directly: this is about the numbering, not about who may start a run.
    const run = await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "failed" }]);
    const before = await readAttemptHistory(db.db, target(MIXED));

    await h.check("mixed", attemptId, 3, ["c"]);

    const after = await readAttemptHistory(db.db, target(MIXED));
    expect(before.attempts.map(({ attemptId: id, number }) => [id, number])).toEqual([[run, 1]]);
    expect(after.attempts.map(({ attemptId: id, number }) => [id, number])).toEqual([
      [attemptId, 2],
      [run, 1],
    ]);
  });

  it("does not read a quiz question checked or restarted as an earlier environment start", async () => {
    const { db, h } = await fresh();
    const attemptId = randomUUID();
    await h.check("mixed", attemptId, 1, ["a"]);

    const isStartedOpen = await readLessonStarted(db.db, key("mixed"));
    await h.restart("mixed", attemptId);
    const isStartedRestarted = await readLessonStarted(db.db, key("mixed"));
    await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "failed" }]);
    const isStartedAfterRun = await readLessonStarted(db.db, key("mixed"));

    expect([isStartedOpen, isStartedRestarted, isStartedAfterRun]).toEqual([false, false, true]);
  });
});
