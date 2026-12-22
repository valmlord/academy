// @vitest-environment node
import { requiredCorrect } from "@academy/lesson-schema/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { canonicalAnswers, gradeAnswers, sameAnswers } from "./grade";

const QUIZ = quizOf([{ correct: ["a"] }, { type: "multiple", correct: ["a", "c"] }]);

describe("canonicalAnswers", () => {
  it("orders each question's options as the quiz lists them", () => {
    const canonical = canonicalAnswers(QUIZ, { q2: ["c", "a"], q1: ["b"] });

    expect(canonical).toEqual({ q1: ["b"], q2: ["a", "c"] });
  });

  it.each([
    ["an unanswered question", { q1: ["a"] }],
    ["an empty answer", { q1: ["a"], q2: [] }],
    ["an unknown question", { q1: ["a"], q2: ["a"], q3: ["a"] }],
    ["an unknown option", { q1: ["z"], q2: ["a"] }],
    ["an option sent twice", { q1: ["a"], q2: ["a", "a"] }],
    ["two options on a single-choice question", { q1: ["a", "b"], q2: ["a"] }],
  ])("refuses %s", (_label, answers) => {
    expect(canonicalAnswers(QUIZ, answers)).toBeNull();
  });
});

describe("gradeAnswers", () => {
  it("counts a question correct only when the sent set equals its correct set", () => {
    const check = quizCheckOf(1);

    const exact = gradeAnswers(QUIZ, check, { q1: ["a"], q2: ["a", "c"] });
    const subset = gradeAnswers(QUIZ, check, { q1: ["a"], q2: ["a"] });
    const superset = gradeAnswers(QUIZ, check, { q1: ["a"], q2: ["a", "b", "c"] });

    expect(exact).toEqual({ correctCount: 2, questionCount: 2, hasPassed: true, score: 1 });
    expect(subset).toEqual({ correctCount: 1, questionCount: 2, hasPassed: false, score: 0.5 });
    expect(superset.correctCount).toBe(1);
  });
});

describe("sameAnswers", () => {
  it("ignores key and option order and tells different options apart", () => {
    expect(sameAnswers({ q1: ["a"], q2: ["c", "a"] }, { q2: ["a", "c"], q1: ["a"] })).toBe(true);
    expect(sameAnswers({ q1: ["a"], q2: ["a"] }, { q1: ["a"], q2: ["c"] })).toBe(false);
    expect(sameAnswers({ q1: ["a"] }, { q1: ["a"], q2: ["a"] })).toBe(false);
  });
});

const answerArb = fc.subarray(["a", "b", "c"], { minLength: 1 });

describe("grading properties", () => {
  it("P-g1 grades the same answers the same in any option order and keeps the score in 0..1", () => {
    fc.assert(
      fc.property(
        fc.array(answerArb, { minLength: 1, maxLength: 6 }),
        fc.array(answerArb, { minLength: 1, maxLength: 6 }),
        (correctSets, sentSets) => {
          const quiz = quizOf(correctSets.map((correct) => ({ type: "multiple", correct })));
          const answers = Object.fromEntries(
            quiz.questions.map((question, index) => [
              question.id,
              sentSets[index % sentSets.length] ?? ["a"],
            ]),
          );
          const reversed = Object.fromEntries(
            Object.entries(answers).map(([id, sent]) => [id, [...sent].reverse()]),
          );
          const check = quizCheckOf(0.5);

          const grade = gradeAnswers(quiz, check, answers);

          expect(gradeAnswers(quiz, check, reversed)).toEqual(grade);
          expect(grade.score).toBeGreaterThanOrEqual(0);
          expect(grade.score).toBeLessThanOrEqual(1);
          expect(grade.correctCount).toBeLessThanOrEqual(grade.questionCount);
        },
      ),
    );
  });

  it("P-g2 passes exactly when the correct count reaches requiredCorrect, that is a score of at least passScore", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.nat(),
        (questionCount, passScore, seed) => {
          const correctCount = seed % (questionCount + 1);
          const quiz = quizOf(Array.from({ length: questionCount }, () => ({ correct: ["a"] })));
          const answers = Object.fromEntries(
            quiz.questions.map((question, index) => [
              question.id,
              index < correctCount ? ["a"] : ["b"],
            ]),
          );

          const grade = gradeAnswers(quiz, quizCheckOf(passScore), answers);

          expect(grade.correctCount).toBe(correctCount);
          expect(grade.hasPassed).toBe(correctCount >= requiredCorrect(passScore, questionCount));
          expect(grade.hasPassed).toBe(correctCount / questionCount >= passScore);
        },
      ),
    );
  });
});
