// @vitest-environment node
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { type QuizAnswers, quizHashOf } from "./grade";
import type { OpenQuizAttempt } from "./ordinary-view-data";
import { decideQuizRestart, type QuizRestartDecision } from "./restart";

const ROW_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b01";
const OTHER_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b02";
const FRESH_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b03";
const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);

function openWith(answers: QuizAnswers): OpenQuizAttempt {
  return { attemptId: ROW_ID, answers, quizHash: quizHashOf(QUIZ) };
}

function restart(open: OpenQuizAttempt | null, sentId: string): QuizRestartDecision {
  const state = { hasPassed: false, open, newest: null };
  return decideQuizRestart(QUIZ, quizCheckOf(), state, sentId, FRESH_ID);
}

describe("decideQuizRestart", () => {
  it("empties the sent attempt under a fresh id", () => {
    const decision = restart(openWith({ q1: ["a"] }), ROW_ID);

    expect(decision).toMatchObject({
      emptied: { attemptId: FRESH_ID, answers: {}, quizHash: quizHashOf(QUIZ) },
      answer: { kind: "restarted", view: { attemptId: FRESH_ID, checked: [] } },
    });
  });

  it.each([
    ["the sent attempt", ROW_ID],
    ["another attempt, as after a lost answer", OTHER_ID],
  ])("keeps the stored id and writes nothing when %s has no answers", (_label, sentId) => {
    const decision = restart(openWith({}), sentId);

    expect(decision).toMatchObject({
      emptied: null,
      answer: { kind: "restarted", view: { attemptId: ROW_ID } },
    });
  });

  it("refuses to drop another attempt that has answers, and shows it", () => {
    const decision = restart(openWith({ q1: ["a"] }), OTHER_ID);

    expect(decision).toMatchObject({
      emptied: null,
      answer: { kind: "refused", view: { attemptId: ROW_ID, checked: [{ questionId: "q1" }] } },
    });
  });

  it("hands out a fresh id and writes nothing when no attempt is open", () => {
    const decision = restart(null, ROW_ID);

    expect(decision).toMatchObject({
      emptied: null,
      answer: { kind: "restarted", view: { attemptId: FRESH_ID } },
    });
  });
});
