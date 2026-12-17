// @vitest-environment node
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { decideSend } from "./decide";
import type { QuizProgress, QuizRecord } from "./view-data";

const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);
const CHECK = quizCheckOf(1, 3);
const RIGHT = { q1: ["a"], q2: ["b"] };
const HALF = { q1: ["a"], q2: ["a"] };
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };

function record(attemptNumber: number, answers: QuizRecord["answers"]): QuizRecord {
  return { attemptNumber, answers, correctCount: 1, questionCount: 2 };
}

describe("decideSend", () => {
  it("writes a failed record and offers attempt 2 when the first send fails", () => {
    const decision = decideSend(QUIZ, CHECK, OPEN, null, { attemptNumber: 1, answers: HALF });

    expect(decision).toMatchObject({
      kind: "write",
      write: { status: "failed", score: 0.5, details: { attemptNumber: 1, correctCount: 1 } },
      view: { state: "open", attemptNumber: 2, lastCorrectCount: 1, review: null },
    });
  });

  it("writes a passed record and reveals the review on a pass", () => {
    const decision = decideSend(QUIZ, CHECK, OPEN, null, { attemptNumber: 1, answers: RIGHT });

    expect(decision.kind).toBe("write");
    expect(decision.view.state).toBe("passed");
    expect(decision.view.review?.map((item) => item.correct)).toEqual([["a"], ["b"]]);
  });

  it("closes the quiz and reveals the review when the last attempt fails", () => {
    const progress: QuizProgress = { failedCount: 2, hasPassed: false, isClosed: false };

    const decision = decideSend(QUIZ, CHECK, progress, record(2, HALF), {
      attemptNumber: 3,
      answers: { q1: ["b"], q2: ["a"] },
    });

    expect(decision.kind).toBe("write");
    expect(decision.view.state).toBe("closed");
    expect(decision.view.review).not.toBeNull();
  });

  it("replays the same send with nothing to write, whatever the option order", () => {
    const progress: QuizProgress = { failedCount: 1, hasPassed: false, isClosed: false };

    const decision = decideSend(QUIZ, CHECK, progress, record(1, HALF), {
      attemptNumber: 1,
      answers: { q2: ["a"], q1: ["a"] },
    });

    expect(decision.kind).toBe("replay");
  });

  it("refuses a stale number with other answers, and any send after a pass or close", () => {
    const afterOne: QuizProgress = { failedCount: 1, hasPassed: false, isClosed: false };
    const passed: QuizProgress = { failedCount: 0, hasPassed: true, isClosed: false };
    const closed: QuizProgress = { failedCount: 3, hasPassed: false, isClosed: true };

    const decisions = [
      decideSend(QUIZ, CHECK, afterOne, record(1, HALF), { attemptNumber: 1, answers: RIGHT }),
      decideSend(QUIZ, CHECK, passed, null, { attemptNumber: 1, answers: RIGHT }),
      decideSend(QUIZ, CHECK, closed, null, { attemptNumber: 4, answers: RIGHT }),
    ];

    expect(decisions.map((decision) => decision.kind)).toEqual(["refused", "refused", "refused"]);
  });
});
