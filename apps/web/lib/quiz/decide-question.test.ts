// @vitest-environment node
import type { QuizFile } from "@academy/lesson-schema/schema";
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { decideQuestionCheck, type QuestionDecision, type SentQuestion } from "./decide-question";
import { type QuizAnswers, quizHashOf } from "./grade";
import type { OpenQuizAttempt, StoredQuizRecord } from "./ordinary-view-data";

const OPEN_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b01";
const OTHER_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b02";
const FRESH_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b03";

// Q2 has two right options; two of three right answers pass.
const QUIZ = quizOf([
  { correct: ["a"] },
  { type: "multiple", correct: ["a", "b"] },
  { correct: ["c"] },
]);
const CHECK = quizCheckOf(0.6);

function openWith(answers: QuizAnswers, quizHash = quizHashOf(QUIZ)): OpenQuizAttempt {
  return { attemptId: OPEN_ID, answers, quizHash };
}

function record(answers: QuizAnswers, isPassed: boolean): StoredQuizRecord {
  return { attemptNumber: 1, answers, correctCount: 1, questionCount: 3, isPassed };
}

interface Stored {
  quiz?: QuizFile;
  open?: OpenQuizAttempt;
  finished?: StoredQuizRecord;
  /** The last finished attempt; `finished` when left out. */
  newest?: StoredQuizRecord;
  hasPassed?: boolean;
  recordCount?: number;
}

function decide(sent: Partial<SentQuestion>, stored: Stored = {}): QuestionDecision {
  const finished = stored.finished ?? null;
  return decideQuestionCheck({
    quiz: stored.quiz ?? QUIZ,
    check: CHECK,
    state: {
      hasPassed: stored.hasPassed ?? false,
      open: stored.open ?? null,
      newest: stored.newest ?? finished,
    },
    finished,
    recordCount: stored.recordCount ?? 0,
    sent: { attemptId: OPEN_ID, questionId: "q1", optionIds: ["a"], ...sent },
    freshAttemptId: FRESH_ID,
  });
}

describe("decideQuestionCheck with the sent attempt open", () => {
  it("replays a checked question sent with the same options in another order", () => {
    const open = openWith({ q1: ["a"], q2: ["a", "b"] });

    const decision = decide({ questionId: "q2", optionIds: ["b", "a"] }, { open });

    expect(decision).toMatchObject({
      kind: "replay",
      verdict: { questionId: "q2", isCorrect: true, explanation: "Explanation 2" },
      view: { attemptId: OPEN_ID },
    });
  });

  it("refuses a checked question sent with other options as another tab's answer", () => {
    const decision = decide({ optionIds: ["b"] }, { open: openWith({ q1: ["a"] }) });

    expect(decision).toMatchObject({ kind: "refused", reason: "other-tab" });
    expect(decision.view.checked).toHaveLength(1);
  });

  it("stores the first unchecked question beside the earlier ones", () => {
    const decision = decide(
      { questionId: "q2", optionIds: ["b", "a"] },
      { open: openWith({ q1: ["b"] }) },
    );

    expect(decision).toMatchObject({
      kind: "store",
      open: openWith({ q1: ["b"], q2: ["a", "b"] }),
      verdict: { questionId: "q2", isCorrect: true },
      view: { attemptId: OPEN_ID, result: null },
    });
    expect(decision.view.checked).toEqual([
      { questionId: "q1", optionIds: ["b"], isCorrect: false },
      { questionId: "q2", optionIds: ["a", "b"], isCorrect: true, explanation: "Explanation 2" },
    ]);
  });

  it("finishes on the last question with the score of every stored answer", () => {
    const decision = decide(
      { questionId: "q3", optionIds: ["c"] },
      { open: openWith({ q1: ["a"], q2: ["a"] }), recordCount: 4 },
    );

    const answers = { q1: ["a"], q2: ["a"], q3: ["c"] };
    expect(decision).toMatchObject({
      kind: "finish",
      write: {
        status: "passed",
        score: 2 / 3,
        details: { attemptNumber: 5, answers, correctCount: 2, questionCount: 3 },
      },
      verdict: { questionId: "q3", isCorrect: true },
      view: {
        attemptId: FRESH_ID,
        hasPassed: true,
        checked: [],
        result: { isPassed: true, correctCount: 2, questionCount: 3, requiredCorrect: 2, answers },
      },
    });
  });

  it("keeps the quiz passed when a retake fails, with counts only", () => {
    const decision = decide(
      { questionId: "q3", optionIds: ["a"] },
      { open: openWith({ q1: ["b"], q2: ["a"] }), hasPassed: true, recordCount: 1 },
    );

    expect(decision).toMatchObject({ kind: "finish", write: { status: "failed", score: 0 } });
    expect(decision.view.hasPassed).toBe(true);
    expect(decision.view.result).toEqual({
      isPassed: false,
      correctCount: 0,
      questionCount: 3,
      requiredCorrect: 2,
    });
  });

  it("refuses a question past the first unchecked one as another tab's answer", () => {
    const decision = decide(
      { questionId: "q3", optionIds: ["c"] },
      { open: openWith({ q1: ["a"] }) },
    );

    expect(decision).toMatchObject({ kind: "refused", reason: "other-tab" });
  });

  it.each<[string, Partial<SentQuestion>]>([
    ["a question the quiz does not have", { questionId: "q9" }],
    ["a question named like an inherited key", { questionId: "constructor" }],
    ["an option the question does not have", { questionId: "q2", optionIds: ["z"] }],
    ["an option sent twice", { questionId: "q2", optionIds: ["a", "a"] }],
    ["two options on a single-choice question", { optionIds: ["a", "b"] }],
  ])("refuses %s as a changed quiz", (_label, sent) => {
    const decision = decide(sent, { open: openWith({ q1: ["a"] }) });

    expect(decision).toMatchObject({ kind: "refused", reason: "quiz-changed" });
  });

  it("refuses a later question under an old hash as a changed quiz and shows question 1", () => {
    const decision = decide(
      { questionId: "q2", optionIds: ["a"] },
      { open: openWith({ q1: ["a"] }, "old") },
    );

    expect(decision).toMatchObject({ kind: "refused", reason: "quiz-changed" });
    expect(decision.view).toMatchObject({ attemptId: OPEN_ID, checked: [], result: null });
  });

  it.each([
    ["passed", true],
    ["failed", false],
  ])(
    "shows question 1 of a quiz changed during a retake, not the earlier %s result",
    (_label, isPassed) => {
      const newest = record({ q1: ["a"], q2: ["a", "b"], q3: ["c"] }, isPassed);

      const stored = decide(
        { questionId: "q2", optionIds: ["a"] },
        { open: openWith({ q1: ["a"] }, "old"), newest, hasPassed: isPassed },
      );
      const emptied = decide(
        { questionId: "q9" },
        { open: openWith({}), newest, hasPassed: isPassed },
      );
      const notStored = decide({ questionId: "q9" }, { newest, hasPassed: isPassed });

      for (const decision of [stored, emptied, notStored]) {
        expect(decision).toMatchObject({ kind: "refused", reason: "quiz-changed" });
        expect(decision.view).toMatchObject({ checked: [], result: null, hasPassed: isPassed });
        expect(JSON.stringify(decision.view)).not.toContain("Explanation");
      }
    },
  );

  it("starts over at question 1 under an old hash, with the current hash", () => {
    const decision = decide({}, { open: openWith({ q1: ["b"], q2: ["a"] }, "old") });

    expect(decision).toMatchObject({ kind: "store", open: openWith({ q1: ["a"] }) });
  });
});

describe("decideQuestionCheck with another attempt open", () => {
  it.each<[string, Partial<SentQuestion>]>([
    ["the checked question", {}],
    ["the first unchecked question", { questionId: "q2", optionIds: ["a"] }],
  ])("refuses %s as another tab's answer and shows that attempt", (_label, sent) => {
    const decision = decide({ attemptId: OTHER_ID, ...sent }, { open: openWith({ q1: ["a"] }) });

    expect(decision).toMatchObject({
      kind: "refused",
      reason: "other-tab",
      view: { attemptId: OPEN_ID, checked: [{ questionId: "q1" }] },
    });
  });
});

describe("decideQuestionCheck with no attempt open", () => {
  const finished = record({ q1: ["a"], q2: ["a"], q3: ["c"] }, false);

  it("replays the last question of the finished attempt with its result", () => {
    const decision = decide({ questionId: "q3", optionIds: ["c"] }, { finished });

    expect(decision).toMatchObject({
      kind: "replay",
      verdict: { questionId: "q3", isCorrect: true, explanation: "Explanation 3" },
      view: { attemptId: FRESH_ID, result: { isPassed: false, correctCount: 1 } },
    });
  });

  it.each<[string, Partial<SentQuestion>]>([
    ["other options", { questionId: "q3", optionIds: ["a"] }],
    ["the first question with other options", { optionIds: ["b"] }],
  ])("refuses %s under the finished attempt's id as another tab's answer", (_label, sent) => {
    const decision = decide(sent, { finished });

    expect(decision).toMatchObject({ kind: "refused", reason: "other-tab" });
  });

  it("creates the attempt under the sent id with the first question", () => {
    const decision = decide({ optionIds: ["b"] });

    expect(decision).toMatchObject({
      kind: "store",
      open: openWith({ q1: ["b"] }),
      verdict: { questionId: "q1", optionIds: ["b"], isCorrect: false },
    });
  });

  it("finishes at once a quiz of one question", () => {
    const decision = decide({}, { quiz: quizOf([{ correct: ["a"] }]) });

    expect(decision).toMatchObject({
      kind: "finish",
      write: { status: "passed", score: 1, details: { attemptNumber: 1, questionCount: 1 } },
    });
  });

  it("refuses any other question as another tab's answer", () => {
    const decision = decide({ questionId: "q2" });

    expect(decision).toMatchObject({ kind: "refused", reason: "other-tab" });
  });
});
