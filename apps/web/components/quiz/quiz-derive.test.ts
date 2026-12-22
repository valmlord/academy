import { describe, expect, it } from "vitest";
import { type QuizView, toQuizView } from "@/lib/quiz/view";
import { type QuizProgress, quizViewData } from "@/lib/quiz/view-data";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import {
  answeredCount,
  flaggedIndexes,
  isExactAnswer,
  isNavigatorShown,
  isRetryShown,
  unansweredIndexes,
  wrongCount,
} from "./quiz-derive";

const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }, { correct: ["c"] }]);
const CHECK = quizCheckOf(0.5, 3);
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const FAILED: QuizProgress = { failedCount: 1, hasPassed: false, isClosed: false };
const PASSED: QuizProgress = { failedCount: 0, hasPassed: true, isClosed: false };
const ANSWERS = { q1: ["a"], q2: ["a"], q3: ["a"] };
const RECORD = { attemptNumber: 1, answers: ANSWERS, correctCount: 1, questionCount: 3 };

function viewOf(progress: QuizProgress, hasRecord: boolean): QuizView {
  return toQuizView(quizViewData(QUIZ, CHECK, progress, hasRecord ? RECORD : null));
}

describe("quiz-derive", () => {
  it("counts a question answered only when it has a chosen option", () => {
    const view = viewOf(OPEN, false);
    const answers = { q1: ["a"], q2: [] };

    expect(answeredCount(view, answers)).toBe(1);
    expect(unansweredIndexes(view, answers)).toEqual([1, 2]);
  });

  it("lists flagged questions by index in quiz order", () => {
    expect(flaggedIndexes(viewOf(OPEN, false), new Set(["q3", "q1"]))).toEqual([0, 2]);
  });

  it("shows the retry line only after a failed attempt of an open quiz that was not refused", () => {
    expect(isRetryShown(viewOf(OPEN, false), false)).toBe(false);
    expect(isRetryShown(viewOf(FAILED, true), false)).toBe(true);
    expect(isRetryShown(viewOf(FAILED, true), true)).toBe(false);
    expect(isRetryShown(viewOf(PASSED, true), false)).toBe(false);
  });

  it("shows the navigator only while the quiz is open", () => {
    expect(isNavigatorShown(viewOf(OPEN, false))).toBe(true);
    expect(isNavigatorShown(viewOf(PASSED, true))).toBe(false);
    expect(isNavigatorShown(null)).toBe(false);
  });

  it("takes only the exact set as right, in any order", () => {
    expect(isExactAnswer(["b", "a"], ["a", "b"])).toBe(true);
    expect(isExactAnswer(["a"], ["a", "b"])).toBe(false);
    expect(isExactAnswer(["a", "b", "c"], ["a", "b"])).toBe(false);
  });

  it("counts the wrong questions of the review, and none before it", () => {
    const passed = viewOf(PASSED, true);

    expect(wrongCount(passed, { q1: ["a"], q2: ["a"], q3: ["c"] })).toBe(1);
    expect(wrongCount(viewOf(OPEN, false), {})).toBe(0);
  });
});
