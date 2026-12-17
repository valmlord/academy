// @vitest-environment node
import type { QuizFile } from "@academy/lesson-schema/schema";
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { decideSend } from "./decide";
import { canonicalAnswers } from "./grade";
import { type QuizProgress, type QuizRecord, quizViewData } from "./view-data";

// D-leak (#36 design 10.10): two quizzes that differ only in `correct` and `explanation` must give
// byte-equal output on every path that does not reveal the review. A string canary cannot guard
// `correct`, whose values are option ids the browser sees anyway; equality of the two outputs can.

function keyedQuiz(correct: readonly [string, string], explanation: string): QuizFile {
  return quizOf(correct.map((id) => ({ correct: [id], explanation })));
}

const KEY_A = keyedQuiz(["a", "a"], "CANARY-EXPLANATION-A");
const KEY_B = keyedQuiz(["b", "b"], "CANARY-EXPLANATION-B");
// Two questions at passScore 1 need both; {q1: a, q2: b} scores 1 of 2 under both keys.
const CHECK = quizCheckOf(1, 3);
const SENT = { q1: ["a"], q2: ["b"] };
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const AFTER_ONE: QuizProgress = { failedCount: 1, hasPassed: false, isClosed: false };
const FIRST: QuizRecord = { attemptNumber: 1, answers: SENT, correctCount: 1, questionCount: 2 };

const PATHS: { name: string; output: (quiz: QuizFile) => unknown }[] = [
  { name: "pre-send view", output: (quiz) => quizViewData(quiz, CHECK, OPEN, null) },
  {
    name: "view after one failed attempt",
    output: (quiz) => quizViewData(quiz, CHECK, AFTER_ONE, FIRST),
  },
  {
    name: "answered, failed, attempts left",
    output: (quiz) => decideSend(quiz, CHECK, OPEN, null, { attemptNumber: 1, answers: SENT }),
  },
  {
    name: "replay of the failed attempt",
    output: (quiz) =>
      decideSend(quiz, CHECK, AFTER_ONE, FIRST, { attemptNumber: 1, answers: SENT }),
  },
  {
    name: "refused, stale number",
    output: (quiz) =>
      decideSend(quiz, CHECK, AFTER_ONE, FIRST, {
        attemptNumber: 1,
        answers: { q1: ["b"], q2: ["b"] },
      }),
  },
  {
    name: "invalid, unknown option",
    output: (quiz) => canonicalAnswers(quiz, { q1: ["z"], q2: ["a"] }),
  },
];

describe("quiz key leak guard (D-leak)", () => {
  it.each(PATHS)("gives byte-equal output for both keys: $name", ({ output }) => {
    expect(JSON.stringify(output(KEY_A))).toBe(JSON.stringify(output(KEY_B)));
  });

  it("keeps the explanation canary out of every non-revealing output", () => {
    for (const { output } of PATHS) {
      expect(JSON.stringify(output(KEY_A))).not.toContain("CANARY-EXPLANATION");
    }
  });

  it("can tell the keys apart once the review is revealed, so the comparison can fail", () => {
    const closed: QuizProgress = { failedCount: 3, hasPassed: false, isClosed: true };

    const outputs = [KEY_A, KEY_B].map((quiz) =>
      JSON.stringify(quizViewData(quiz, CHECK, closed, FIRST)),
    );

    expect(outputs[0]).not.toBe(outputs[1]);
  });
});
