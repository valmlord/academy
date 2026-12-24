// @vitest-environment node
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { quizHashOf } from "./grade";
import {
  type OrdinaryQuizState,
  ordinaryQuizViewData,
  type StoredQuizRecord,
} from "./ordinary-view-data";

const FRESH_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b03";
const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);
const FAILED: StoredQuizRecord = {
  attemptNumber: 1,
  answers: { q1: ["a"], q2: ["a"] },
  correctCount: 1,
  questionCount: 2,
  isPassed: false,
};
const NEVER_STARTED: OrdinaryQuizState = { hasPassed: false, open: null, newest: null };

describe("ordinaryQuizViewData", () => {
  it("holds a fresh id and no answers before the first check", () => {
    const view = ordinaryQuizViewData(QUIZ, quizCheckOf(), NEVER_STARTED, FRESH_ID);

    expect(view).toMatchObject({
      attemptId: FRESH_ID,
      hasPassed: false,
      checked: [],
      result: null,
    });
  });

  it("keeps a stored failure failed, with no key, after passScore was lowered below its score", () => {
    const state = { ...NEVER_STARTED, newest: FAILED };

    const view = ordinaryQuizViewData(QUIZ, quizCheckOf(0.5), state, FRESH_ID);

    expect(view.result).toEqual({
      isPassed: false,
      correctCount: 1,
      questionCount: 2,
      requiredCorrect: 1,
    });
    expect(JSON.stringify(view)).not.toContain("Explanation");
  });

  it("shows the own answers of a passed attempt only for questions whose options still exist", () => {
    const newest = { ...FAILED, answers: { q1: ["gone"], q2: ["b"], q9: ["a"] }, isPassed: true };

    const view = ordinaryQuizViewData(
      QUIZ,
      quizCheckOf(),
      { hasPassed: true, open: null, newest },
      FRESH_ID,
    );

    expect(view.result).toMatchObject({ isPassed: true, answers: { q2: ["b"] } });
    expect(view.result).toHaveProperty("review.length", 2);
  });

  it("shows the checked questions, not the last result, once the open attempt has an answer", () => {
    const open = { attemptId: "open", answers: { q1: ["b"] }, quizHash: quizHashOf(QUIZ) };

    const view = ordinaryQuizViewData(
      QUIZ,
      quizCheckOf(),
      { hasPassed: false, open, newest: FAILED },
      FRESH_ID,
    );

    expect(view.checked).toEqual([{ questionId: "q1", optionIds: ["b"], isCorrect: false }]);
    expect(view.result).toBeNull();
  });

  it("shows neither answers nor the last result when the open answers belong to an older file", () => {
    const open = { attemptId: "open", answers: { q1: ["b"] }, quizHash: "old" };

    const view = ordinaryQuizViewData(
      QUIZ,
      quizCheckOf(),
      { hasPassed: false, open, newest: FAILED },
      FRESH_ID,
    );

    expect(view).toMatchObject({ attemptId: "open", checked: [], result: null });
  });

  it("shows the last result when a restart emptied the open attempt", () => {
    const open = { attemptId: "open", answers: {}, quizHash: quizHashOf(QUIZ) };

    const view = ordinaryQuizViewData(
      QUIZ,
      quizCheckOf(),
      { hasPassed: false, open, newest: FAILED },
      FRESH_ID,
    );

    expect(view.result).toMatchObject({ isPassed: false, correctCount: 1 });
  });
});

describe("quizHashOf", () => {
  it("stays the same when only the wording changes", () => {
    const reworded = {
      ...QUIZ,
      questions: QUIZ.questions.map((question) => ({
        ...question,
        prompt: "Other prompt",
        explanation: "Other explanation",
        options: question.options.map((option) => ({ ...option, text: "Other text" })),
      })),
    };

    expect(quizHashOf(reworded)).toBe(quizHashOf(QUIZ));
  });

  it.each([
    ["a correct id", quizOf([{ correct: ["a"] }, { correct: ["c"] }])],
    ["a question type", quizOf([{ correct: ["a"] }, { type: "multiple", correct: ["b"] }])],
    ["the number of questions", quizOf([{ correct: ["a"] }])],
    ["the question order", { ...QUIZ, questions: [...QUIZ.questions].reverse() }],
  ])("changes with %s", (_label, changed) => {
    expect(quizHashOf(changed)).not.toBe(quizHashOf(QUIZ));
  });
});
