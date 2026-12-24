import { checkResults, createDb, type Database } from "@academy/db";
import type { Lesson, QuizFile } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lockCheckRunLesson, START_LOCK_TIMEOUT_MS } from "@/lib/check-run/lock";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import { type StartOutcome, startCheckRun } from "@/lib/check-run/start";
import type { CourseLookup } from "@/lib/course/courses";
import { QuizFileReadError } from "@/lib/course/errors";
import { readCheckState, readPracticeLocked } from "@/lib/progress/check-state";
import { type OutcomeTarget, recomputeLessonOutcome } from "@/lib/progress/outcome-writer";
import { createQuizSend, type QuizSendResult } from "@/lib/quiz/send";
import type { QuizViewData } from "@/lib/quiz/view-data";
import type { SessionData } from "@/lib/session-reader";
import type { ReadSession } from "@/lib/workspace/environment";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import { type CollectingLog, collectingLog } from "@/test/log-absence";
import { commandCheck, quizCheck } from "@/test/progress-facts";
import { quizOf } from "@/test/quiz-fixtures";
import { LOWER_BOUND_MARGIN_MS } from "./check-run-helpers";
import { readyLesson, tree } from "./course-tree";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  finishedAttempt,
  insertAttempt,
  type SeededLesson,
  seedProgress,
  seedUser,
} from "./progress-seed";

// I-q (#36 design 5.4): the quiz send over a migrated database, one fresh database per test. I-q1..I-q15
// are the rows of the state grid; I-q16..I-q18 pin the stored record against the rules (design 10.7).

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

const USER = "user_q";
const QUIZ_CHECK_ID = "quiz";
// An exam (more than 12 questions), the only quiz that closes. passScore 0.8 of 14 needs 12 right.
const QUESTION_COUNT = 14;
const HALF_COUNT = 7;
const QUIZ: QuizFile = quizOf(
  Array.from({ length: QUESTION_COUNT }, (_, index) => ({
    correct: [index % 2 === 0 ? "a" : "b"],
  })),
);

/** The key's answers for the first `rightCount` questions; option c, never correct, for the rest. */
function answersWith(rightCount: number): Record<string, string[]> {
  return Object.fromEntries(
    QUIZ.questions.map((question, index) => [
      question.id,
      index < rightCount ? question.correct : ["c"],
    ]),
  );
}

const RIGHT = answersWith(QUESTION_COUNT);
const HALF = answersWith(HALF_COUNT);
const WRONG = answersWith(0);

const MIXED: Lesson = readyLesson("mixed", [
  commandCheck("a"),
  quizCheck(QUIZ_CHECK_ID, { limit: 3 }),
]);
const QUIZ_ONLY: Lesson = readyLesson("quiz-only", [quizCheck(QUIZ_CHECK_ID, { limit: 3 })]);
const NO_QUIZ: Lesson = readyLesson("no-quiz", [commandCheck("a")]);
const UNREADABLE: Lesson = readyLesson("unreadable", [quizCheck(QUIZ_CHECK_ID, { limit: 3 })]);
const COURSE_TREE = tree([MIXED, QUIZ_ONLY, NO_QUIZ, UNREADABLE]);
// tree() puts lesson n of the list in 00-module/0n-lesson.
const UNREADABLE_DIR = "00-module/04-lesson";

const UNREADABLE_LINE = "web: quiz send failed failure=other constraint=none";

function key(lessonId: string, userId = USER): SeededLesson {
  return { userId, courseId: COURSE_ID, lessonId };
}

function target(lesson: Lesson): OutcomeTarget {
  return { userId: USER, courseId: COURSE_ID, lesson };
}

function sessionOf(userId: string): ReadSession {
  const session: SessionData = {
    user: { id: userId, email: `${userId}@example.com`, name: "Learner" },
    session: { expiresAt: new Date("2026-12-31T00:00:00Z") },
  };
  return async () => session;
}

/** The database dependency with every transaction rejecting with `error`; other calls reach it. */
function transactionsFail(db: Database, error: Error): Database {
  return new Proxy(db, {
    get(proxied, property, receiver) {
      if (property !== "transaction") return Reflect.get(proxied, property, receiver);
      return () => Promise.reject(error);
    },
  });
}

interface Harness {
  lines: string[];
  send: (lessonId: string, body: unknown, userId?: string) => Promise<QuizSendResult>;
}

function harness(db: TestDatabase, dbOverride?: Database): Harness {
  const lines: string[] = [];
  const quizSend = createQuizSend({
    getCourseById: async (courseId): Promise<CourseLookup> =>
      courseId === COURSE_ID ? { kind: "course", tree: COURSE_TREE } : { kind: "not-found" },
    getQuizFile: async (lessonDir) => {
      if (lessonDir === UNREADABLE_DIR) throw new QuizFileReadError(lessonDir, "missing");
      return QUIZ;
    },
    db: () => dbOverride ?? db.db,
    log: (line) => lines.push(line),
  });
  return {
    lines,
    send: (lessonId, body, userId = USER) => quizSend(sessionOf(userId), COURSE_ID, lessonId, body),
  };
}

async function fresh(): Promise<TestDatabase> {
  database = await testDatabase();
  return database;
}

const ROW_COUNTS = `SELECT
  (SELECT count(*)::int FROM attempts) AS attempts,
  (SELECT count(*)::int FROM check_results) AS results,
  (SELECT count(*)::int FROM check_closures) AS closures,
  (SELECT count(*)::int FROM enrollments) AS enrollments,
  (SELECT count(*)::int FROM lesson_progress) AS progress`;
const QUIZ_ATTEMPTS = `SELECT status, finished_at = started_at AS is_instant,
  included_check_ids, included_check_kinds FROM attempts ORDER BY started_at`;
const QUIZ_RESULTS = `SELECT check_id, check_kind, status, score, details, message, cost_usd,
  duration_ms FROM check_results ORDER BY created_at`;

async function rowCounts(db: TestDatabase): Promise<Record<string, unknown> | undefined> {
  return (await db.rows(ROW_COUNTS))[0];
}

async function statusOf(db: TestDatabase, lessonId: string): Promise<unknown> {
  const rows = await db.rows("SELECT lesson_id, status FROM lesson_progress");
  return rows.find((row) => row.lesson_id === lessonId)?.status;
}

function viewOf(result: QuizSendResult): QuizViewData {
  if (result.kind !== "answered" && result.kind !== "refused") {
    throw new Error(`expected a quiz view, got ${result.kind}`);
  }
  return result.view;
}

/** Sends `count` failing answers in order, each with the number the server expects next. */
async function failTimes(h: Harness, lessonId: string, count: number): Promise<void> {
  for (let attemptNumber = 1; attemptNumber <= count; attemptNumber += 1) {
    const result = await h.send(lessonId, { attemptNumber, answers: HALF });
    expect(result.kind).toBe("answered");
  }
}

describe("I-q quiz send", () => {
  it("I-q1 stores a failed first send as one instant attempt with one scored result and no message", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);

    const result = await h.send("mixed", { attemptNumber: 1, answers: HALF });

    expect(result).toEqual({
      kind: "answered",
      view: expect.objectContaining({
        state: "open",
        attemptNumber: 2,
        attemptLimit: 3,
        requiredCorrect: 12,
        lastAnswers: HALF,
        lastCorrectCount: HALF_COUNT,
        review: null,
      }),
    });
    expect(await db.rows(QUIZ_ATTEMPTS)).toEqual([
      {
        status: "failed",
        is_instant: true,
        included_check_ids: [QUIZ_CHECK_ID],
        included_check_kinds: ["quiz"],
      },
    ]);
    expect(await db.rows(QUIZ_RESULTS)).toEqual([
      {
        check_id: QUIZ_CHECK_ID,
        check_kind: "quiz",
        status: "failed",
        score: 0.5,
        details: {
          attemptNumber: 1,
          answers: HALF,
          correctCount: HALF_COUNT,
          questionCount: QUESTION_COUNT,
        },
        message: null,
        cost_usd: null,
        duration_ms: null,
      },
    ]);
    expect(await statusOf(db, "mixed")).toBe("in-progress");
    expect(h.lines).toEqual([]);
  });

  it("I-q2 completes the lesson and reveals the review when the quiz passes after a passed command", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "passed" }]);
    const h = harness(db);
    await failTimes(h, "mixed", 1);

    const result = await h.send("mixed", { attemptNumber: 2, answers: RIGHT });

    const view = viewOf(result);
    expect(result.kind).toBe("answered");
    expect(view.state).toBe("passed");
    expect(view.review).toEqual(
      QUIZ.questions.map(({ id, correct, explanation }) => ({
        questionId: id,
        correct,
        explanation,
      })),
    );
    expect(view.review).toHaveLength(QUESTION_COUNT);
    const quizResults = (await db.rows(QUIZ_RESULTS)).filter((row) => row.check_kind === "quiz");
    expect(quizResults.map((row) => [row.status, row.score])).toEqual([
      ["failed", 0.5],
      ["passed", 1],
    ]);
    expect(await statusOf(db, "mixed")).toBe("completed");
  });

  it("I-q3 closes the quiz on the last failed attempt and ends the lesson not passed", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "passed" }]);
    const h = harness(db);
    await failTimes(h, "mixed", 2);

    const result = await h.send("mixed", { attemptNumber: 3, answers: WRONG });

    const view = viewOf(result);
    expect(result.kind).toBe("answered");
    expect(view.state).toBe("closed");
    expect(view.review).not.toBeNull();
    expect(await db.rows("SELECT check_id, check_kind, failed_count FROM check_closures")).toEqual([
      { check_id: QUIZ_CHECK_ID, check_kind: "quiz", failed_count: 3 },
    ]);
    expect(await statusOf(db, "mixed")).toBe("not-passed");
  });

  it("I-q4 refuses a send after the quiz closed and writes nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    await failTimes(h, "mixed", 3);
    const before = await rowCounts(db);

    // 4 is past the body cap and would be invalid; the last number with new answers reaches the decision.
    const result = await h.send("mixed", { attemptNumber: 3, answers: RIGHT });

    expect(result.kind).toBe("refused");
    expect(viewOf(result).state).toBe("closed");
    expect(await rowCounts(db)).toEqual(before);
  });

  it("I-q5 refuses a send after the quiz passed and writes nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    await h.send("mixed", { attemptNumber: 1, answers: RIGHT });
    const before = await rowCounts(db);

    const result = await h.send("mixed", { attemptNumber: 2, answers: WRONG });

    expect(result.kind).toBe("refused");
    expect(viewOf(result).state).toBe("passed");
    expect(await rowCounts(db)).toEqual(before);
  });

  it("I-q6 answers a repeated send with the first result and writes nothing new", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const first = await h.send("mixed", { attemptNumber: 1, answers: HALF });
    const before = await rowCounts(db);

    const again = await h.send("mixed", {
      attemptNumber: 1,
      answers: Object.fromEntries(Object.entries(HALF).reverse()),
    });

    expect(again).toEqual(first);
    expect(await rowCounts(db)).toEqual(before);
  });

  it("I-q7 refuses other answers under a number already answered, as from a second tab, and keeps the last result", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    await h.send("mixed", { attemptNumber: 1, answers: HALF });
    const before = await rowCounts(db);

    const result = await h.send("mixed", { attemptNumber: 1, answers: RIGHT });

    expect(result.kind).toBe("refused");
    expect(viewOf(result)).toMatchObject({
      state: "open",
      attemptNumber: 2,
      lastAnswers: HALF,
      lastCorrectCount: HALF_COUNT,
    });
    expect(await rowCounts(db)).toEqual(before);
  });

  it("I-q8 writes one record for two concurrent identical sends and answers both with it", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const body = { attemptNumber: 1, answers: HALF };

    const [left, right] = await Promise.all([h.send("mixed", body), h.send("mixed", body)]);

    expect(left).toEqual(right);
    expect(left.kind).toBe("answered");
    expect(await db.rows("SELECT status FROM check_results")).toEqual([{ status: "failed" }]);
    expect(await db.rows("SELECT status FROM attempts")).toEqual([{ status: "failed" }]);
  });

  it.each<[string, unknown]>([
    ["no body", undefined],
    ["an extra field", { attemptNumber: 1, answers: RIGHT, isCorrect: true }],
    ["attempt number 0", { attemptNumber: 0, answers: RIGHT }],
    ["an attempt number past the cap", { attemptNumber: 4, answers: RIGHT }],
    ["a fractional attempt number", { attemptNumber: 1.5, answers: RIGHT }],
    ["an option id that is no slug", { attemptNumber: 1, answers: { ...RIGHT, q1: ["A B"] } }],
    ["answers as an array", { attemptNumber: 1, answers: [["a"], ["b"]] }],
  ])("I-q9 answers invalid for a malformed body (%s) and writes nothing", async (_label, body) => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);

    const result = await h.send("quiz-only", body);

    expect(result).toEqual({ kind: "invalid" });
    expect(await rowCounts(db)).toEqual({
      attempts: 0,
      results: 0,
      closures: 0,
      enrollments: 0,
      progress: 0,
    });
  });

  it.each<[string, Record<string, string[]>]>([
    ["an unknown question", { ...RIGHT, q15: ["a"] }],
    ["an unknown option", { ...RIGHT, q1: ["z"] }],
    [
      "a missing answer",
      Object.fromEntries(Object.entries(RIGHT).filter(([questionId]) => questionId !== "q14")),
    ],
    ["two options on a single-choice question", { ...RIGHT, q1: ["a", "b"] }],
    ["an option sent twice", { ...RIGHT, q1: ["a", "a"] }],
  ])(
    "I-q10 answers invalid for %s and writes no row, not even the progress row",
    async (_label, answers) => {
      const db = await fresh();
      await seedUser(db.db, USER);
      const h = harness(db);

      const result = await h.send("quiz-only", { attemptNumber: 1, answers });

      expect(result).toEqual({ kind: "invalid" });
      expect(await rowCounts(db)).toEqual({
        attempts: 0,
        results: 0,
        closures: 0,
        enrollments: 0,
        progress: 0,
      });
    },
  );

  it("I-q11a answers unauthenticated without a session and failed for a user id the service refuses, writing nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, "bad id!");
    const quizSend = createQuizSend({
      getCourseById: async () => ({ kind: "course", tree: COURSE_TREE }),
      getQuizFile: async () => QUIZ,
      db: () => db.db,
      log: () => undefined,
    });
    const body = { attemptNumber: 1, answers: RIGHT };

    const anonymous = await quizSend(async () => null, COURSE_ID, "quiz-only", body);
    const refusedId = await quizSend(sessionOf("bad id!"), COURSE_ID, "quiz-only", body);

    expect(anonymous).toEqual({ kind: "unauthenticated" });
    expect(refusedId).toEqual({ kind: "failed" });
    expect(await rowCounts(db)).toEqual({
      attempts: 0,
      results: 0,
      closures: 0,
      enrollments: 0,
      progress: 0,
    });
  });

  it("I-q11b keeps a completed lesson completed when its quiz then closes", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"), "completed");
    const h = harness(db);

    await failTimes(h, "mixed", 3);

    expect(await statusOf(db, "mixed")).toBe("completed");
    expect(await db.rows("SELECT check_id FROM check_closures")).toEqual([
      { check_id: QUIZ_CHECK_ID },
    ]);
  });

  it("I-q12 answers failed for a lesson with no quiz check and for an unreadable quiz file, writing nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const body = { attemptNumber: 1, answers: RIGHT };

    const noQuiz = await h.send("no-quiz", body);
    const unreadable = await h.send("unreadable", body);
    const unknownLesson = await h.send("gone", body);

    expect([noQuiz, unreadable, unknownLesson]).toEqual([
      { kind: "failed" },
      { kind: "failed" },
      { kind: "failed" },
    ]);
    expect(h.lines).toEqual([UNREADABLE_LINE]);
    expect((await rowCounts(db))?.attempts).toBe(0);
  });

  it("I-q13a answers failed when the transaction fails and logs only the failure class", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const down = new Error(`write for ${USER} failed`, {
      cause: { code: "08006", detail: "Key (id)=(DETAIL-SECRET-Q7)" },
    });
    const h = harness(db, transactionsFail(db.db, down));

    const result = await h.send("mixed", { attemptNumber: 1, answers: RIGHT });

    expect(result).toEqual({ kind: "failed" });
    expect(h.lines).toEqual(["web: quiz send failed failure=connection-failure constraint=none"]);
    expect((await rowCounts(db))?.attempts).toBe(0);
  });

  it("I-q13b answers failed after the lock timeout while the lesson lock is held, writing nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const holder = createDb(db.url);
    let open: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      open = resolve;
    });
    let locked: () => void = () => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holding = holder.db.transaction(async (tx) => {
      await lockCheckRunLesson(tx, key("mixed"));
      locked();
      await released;
    });
    try {
      await isLocked;
      const calledAt = performance.now();

      const result = await h.send("mixed", { attemptNumber: 1, answers: RIGHT });

      expect(result).toEqual({ kind: "failed" });
      expect(performance.now() - calledAt).toBeGreaterThanOrEqual(
        START_LOCK_TIMEOUT_MS - LOWER_BOUND_MARGIN_MS,
      );
      expect(h.lines).toEqual(["web: quiz send failed failure=lock-timeout constraint=none"]);
      expect(await rowCounts(db)).toEqual({
        attempts: 0,
        results: 0,
        closures: 0,
        enrollments: 0,
        progress: 0,
      });
    } finally {
      open();
      await holding.catch(() => undefined);
      await holder.close();
    }
  });

  it("I-q14 creates the enrollment and the progress row on the first send of a quiz-only lesson", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);

    const result = await h.send("quiz-only", { attemptNumber: 1, answers: RIGHT });

    expect(viewOf(result).state).toBe("passed");
    expect(await rowCounts(db)).toEqual({
      attempts: 1,
      results: 1,
      closures: 0,
      enrollments: 1,
      progress: 1,
    });
    expect(await statusOf(db, "quiz-only")).toBe("completed");
  });

  it("I-q15 records a quiz send while a check run is running and leaves the running attempt as it was", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    const running = await insertAttempt(db.db, key("mixed"), {
      status: "running",
      included: [{ checkId: "a", checkKind: "command" }],
    });
    const h = harness(db);

    const result = await h.send("mixed", { attemptNumber: 1, answers: HALF });

    expect(result.kind).toBe("answered");
    expect(
      await db.rows("SELECT id, status, finished_at FROM attempts WHERE status = 'running'"),
    ).toEqual([{ id: running, status: "running", finished_at: null }]);
    expect(await db.rows("SELECT check_id FROM check_results")).toEqual([
      { check_id: QUIZ_CHECK_ID },
    ]);
  });
});

describe("I-q stored quiz records against the rules (design 10.7)", () => {
  async function quizRecord(
    db: TestDatabase,
    status: "passed" | "failed",
    attemptNumber: number,
  ): Promise<string> {
    const id = await insertAttempt(db.db, key("mixed"), {
      status,
      included: [{ checkId: QUIZ_CHECK_ID, checkKind: "quiz" }],
    });
    await db.db.insert(checkResults).values({
      attemptId: id,
      checkId: QUIZ_CHECK_ID,
      checkKind: "quiz",
      status,
      score: status === "passed" ? 1 : 0.5,
      details: {
        attemptNumber,
        answers: HALF,
        correctCount: HALF_COUNT,
        questionCount: QUESTION_COUNT,
      },
    });
    return id;
  }

  it("I-q16 accepts a finished one-check quiz attempt with a scored result under the table constraints", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));

    await quizRecord(db, "failed", 1);

    expect(await db.rows("SELECT status, score FROM check_results")).toEqual([
      { status: "failed", score: 0.5 },
    ]);
  });

  it("I-q17 keeps the last run, not a later quiz record, as the latest finished attempt, and none after quiz records alone", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    await quizRecord(db, "failed", 1);
    const quizOnly = await readCheckState(db.db, target(MIXED));
    const run = await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "failed" }]);
    await quizRecord(db, "failed", 2);

    const view = await readCheckState(db.db, target(MIXED));

    expect(quizOnly.latestFinishedAttempt).toBeNull();
    expect(view.latestFinishedAttempt?.attemptId).toBe(run);
  });

  it("I-q18 ends a lesson not passed when its passed command leaves only a closed quiz", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "passed" }]);
    for (const attemptNumber of [1, 2, 3]) await quizRecord(db, "failed", attemptNumber);

    await recomputeLessonOutcome(db.db, target(MIXED));
    const view = await readCheckState(db.db, target(MIXED));

    expect(view.outcome).toBe("not-passed");
    expect(await statusOf(db, "mixed")).toBe("not-passed");
  });
});

// I-gate (#528): the practice gate of ADR-0015 items 2 and 3 at the run start, through the real
// startCheckRun and the real quiz send over one database. MIXED's practice step comes from its
// command check; NO_QUIZ has no gate.
describe("I-gate practice gate", () => {
  const LOCKED: StartOutcome = { kind: "refused", reason: "practice-locked" };
  const RUN_KINDS = `SELECT included_check_kinds FROM attempts
    WHERE NOT ('quiz' = ANY (included_check_kinds)) ORDER BY started_at`;

  interface Starter {
    collected: CollectingLog;
    start: (lesson: Lesson) => Promise<StartOutcome>;
  }

  function starter(db: TestDatabase): Starter {
    const collected = collectingLog();
    const deps = {
      registry: new CheckRunRegistry(collected.log),
      log: collected.log,
      maintenance: new MaintenanceMarkers(),
    };
    return { collected, start: (lesson) => startCheckRun(db.db, target(lesson), deps) };
  }

  it("G1 refuses a run start of a fresh learner while practice is locked and writes nothing", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const s = starter(db);

    const outcome = await s.start(MIXED);

    expect(outcome).toEqual(LOCKED);
    expect(await rowCounts(db)).toMatchObject({ attempts: 0, enrollments: 0, progress: 0 });
    expect(s.collected.lines).toEqual([]);
  });

  it("G2 starts a run with the command check after the quiz passes", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const s = starter(db);
    const sent = await h.send("mixed", { attemptNumber: 1, answers: RIGHT });
    expect(sent.kind).toBe("answered");
    expect(viewOf(sent).state).toBe("passed");

    const outcome = await s.start(MIXED);

    expect(outcome.kind).toBe("started");
    expect(await db.rows(RUN_KINDS)).toEqual([{ included_check_kinds: ["command"] }]);
  });

  it("G3 keeps practice locked after a first and a second failed send", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const s = starter(db);
    const outcomes: StartOutcome[] = [];

    for (const attemptNumber of [1, 2]) {
      const sent = await h.send("mixed", { attemptNumber, answers: HALF });
      expect(sent.kind).toBe("answered");
      outcomes.push(await s.start(MIXED));
    }

    expect(outcomes).toEqual([LOCKED, LOCKED]);
    expect(await db.rows(QUIZ_ATTEMPTS)).toEqual([
      expect.objectContaining({ included_check_kinds: ["quiz"] }),
      expect.objectContaining({ included_check_kinds: ["quiz"] }),
    ]);
  });

  it("G4 unlocks practice after the closing failed send, which returns the review", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const s = starter(db);
    await failTimes(h, "mixed", 2);
    const closing = await h.send("mixed", { attemptNumber: 3, answers: HALF });

    const outcome = await s.start(MIXED);

    expect(viewOf(closing).state).toBe("closed");
    expect(viewOf(closing).review).not.toBeNull();
    expect(outcome.kind).toBe("started");
  });

  it("G5a unlocks practice for an earlier run that included the command check while the quiz is open", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    await finishedAttempt(db.db, key("mixed"), [{ checkId: "a", status: "failed" }]);
    const s = starter(db);

    const outcome = await s.start(MIXED);

    expect(outcome.kind).toBe("started");
  });

  it("G5b unlocks practice on a lesson stored completed while the quiz is open", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"), "completed");
    const s = starter(db);

    const outcome = await s.start(MIXED);

    expect(outcome.kind).toBe("started");
  });

  it("G6 never locks a lesson without a quiz check", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const s = starter(db);

    const outcome = await s.start(NO_QUIZ);

    expect(outcome.kind).toBe("started");
  });

  it("G7 keeps practice locked after an attempt with no included check", async () => {
    const db = await fresh();
    await seedProgress(db.db, key("mixed"));
    await insertAttempt(db.db, key("mixed"), { status: "failed", included: [] });
    const s = starter(db);

    const outcome = await s.start(MIXED);

    expect(outcome).toEqual(LOCKED);
  });

  it("G8 readPracticeLocked reads the gate from a snapshot and reads nothing for a lesson without a quiz", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);

    const isLockedBefore = await readPracticeLocked(db.db, target(MIXED));
    await h.send("mixed", { attemptNumber: 1, answers: RIGHT });
    const isLockedAfter = await readPracticeLocked(db.db, target(MIXED));
    const transaction = vi.spyOn(db.db, "transaction");
    let isLockedWithoutQuiz: boolean;
    let transactionCount: number;
    try {
      isLockedWithoutQuiz = await readPracticeLocked(db.db, target(NO_QUIZ));
      // Read before the restore, which clears the calls.
      transactionCount = transaction.mock.calls.length;
    } finally {
      transaction.mockRestore();
    }

    expect(isLockedBefore).toBe(true);
    expect(isLockedAfter).toBe(false);
    expect(isLockedWithoutQuiz).toBe(false);
    expect(transactionCount).toBe(0);
  });

  it("G9 answers a quiz send right after a practice-locked refusal of the same learner", async () => {
    const db = await fresh();
    await seedUser(db.db, USER);
    const h = harness(db);
    const s = starter(db);
    const refusal = await s.start(MIXED);

    const sent = await h.send("mixed", { attemptNumber: 1, answers: HALF });

    expect(refusal).toEqual(LOCKED);
    expect(sent.kind).toBe("answered");
  });
});
