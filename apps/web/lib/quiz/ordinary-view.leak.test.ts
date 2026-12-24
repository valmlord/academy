// @vitest-environment node
import type { QuizFile } from "@academy/lesson-schema/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { decideQuestionCheck, questionCheckAnswer } from "./decide-question";
import { quizHashOf } from "./grade";
import {
  type OrdinaryQuizState,
  ordinaryQuizViewData,
  type StoredQuizRecord,
} from "./ordinary-view-data";
import { decideQuizRestart } from "./restart";

// Two quizzes that differ only in the key or explanation of one question must give byte-equal output
// wherever that question's answer is not revealed: it is unchecked, or it was answered wrong and the shown
// result is no pass. A string canary cannot guard `correct`, whose values are option ids the browser sees
// anyway. For a `multiple` question a wrong verdict itself says "this set is not the key"; that is the
// feature, so both keys must give the same verdict.

const OPEN_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b01";
const OTHER_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b02";
const FRESH_ID = "0a53b0a5-3b0f-4a0c-9c39-4e3a4f3f3b03";
const MAX_QUESTIONS = 5;
// passScore 1: an attempt with a wrong answer in it never passes.
const CHECK = quizCheckOf(1);

type OptionSet = string[];
const optionSetArb = fc.subarray(["a", "b", "c"], { minLength: 1 });

function isSameSet(left: OptionSet, right: OptionSet): boolean {
  return left.join() === right.join();
}

/** An open attempt has at least one checked question. */
function openCheckedCount(checkedCount: number): number {
  return Math.max(checkedCount, 1);
}

interface QuestionGen {
  correct: OptionSet;
  answer: OptionSet;
}

/** One quiz under two keys, which differ in the question `secretIndex` alone. */
interface Scenario {
  questions: QuestionGen[];
  checkedCount: number;
  secretIndex: number;
  otherCorrect: OptionSet;
}

const scenarioArb: fc.Arbitrary<Scenario> = fc
  .integer({ min: 1, max: MAX_QUESTIONS })
  .chain((questionCount) =>
    fc.record({
      questions: fc.array(fc.record({ correct: optionSetArb, answer: optionSetArb }), {
        minLength: questionCount,
        maxLength: questionCount,
      }),
      checkedCount: fc.integer({ min: 0, max: questionCount - 1 }),
      secretIndex: fc.integer({ min: 0, max: questionCount - 1 }),
      otherCorrect: optionSetArb,
    }),
  )
  // The secret question is past the one sent, or answered wrong under both keys.
  .filter(({ questions, checkedCount, secretIndex, otherCorrect }) => {
    const secret = questions[secretIndex];
    if (secret === undefined) return false;
    const isUnchecked = secretIndex > openCheckedCount(checkedCount);
    return (
      isUnchecked ||
      (!isSameSet(secret.answer, secret.correct) && !isSameSet(secret.answer, otherCorrect))
    );
  });

function quizUnder(scenario: Scenario, key: "first" | "second"): QuizFile {
  return quizOf(
    scenario.questions.map(({ correct }, index) => {
      const isChanged = key === "second" && index === scenario.secretIndex;
      return {
        type: "multiple",
        correct: isChanged ? scenario.otherCorrect : correct,
        explanation: isChanged ? "CANARY-SECOND" : `CANARY-FIRST-${index}`,
      };
    }),
  );
}

function newestRecord(scenario: Scenario, isPassed: boolean): StoredQuizRecord {
  const questionCount = scenario.questions.length;
  return {
    attemptNumber: 1,
    answers: Object.fromEntries(scenario.questions.map((q, index) => [`q${index + 1}`, q.answer])),
    correctCount: isPassed ? questionCount : 0,
    questionCount,
    isPassed,
  };
}

interface StateCase {
  name: string;
  hasPassed: boolean;
  isOpen: boolean;
  newest: "none" | "failed" | "passed";
}

const FIRST_ATTEMPT: StateCase = {
  name: "first attempt",
  hasPassed: false,
  isOpen: true,
  newest: "none",
};
const PASSED: StateCase = { name: "passed", hasPassed: true, isOpen: false, newest: "passed" };
const STATES: StateCase[] = [
  { name: "never started", hasPassed: false, isOpen: false, newest: "none" },
  FIRST_ATTEMPT,
  { name: "failed", hasPassed: false, isOpen: false, newest: "failed" },
  { name: "attempt after a failure", hasPassed: false, isOpen: true, newest: "failed" },
  { name: "retake in progress", hasPassed: true, isOpen: true, newest: "passed" },
  { name: "retake failed", hasPassed: true, isOpen: false, newest: "failed" },
  { name: "retake after a failed retake", hasPassed: true, isOpen: true, newest: "failed" },
];

/** Every output of the builder and of both actions for the state, by name, as the browser gets it. */
function outputsOf(scenario: Scenario, stateCase: StateCase, quiz: QuizFile): Map<string, string> {
  const checkedCount = stateCase.isOpen ? openCheckedCount(scenario.checkedCount) : 0;
  const questionIds = scenario.questions.map((_, index) => `q${index + 1}`);
  const answerAt = (index: number): OptionSet => scenario.questions[index]?.answer ?? [];
  const state: OrdinaryQuizState = {
    hasPassed: stateCase.hasPassed,
    open: stateCase.isOpen
      ? {
          attemptId: OPEN_ID,
          answers: Object.fromEntries(
            questionIds.slice(0, checkedCount).map((id, index) => [id, answerAt(index)]),
          ),
          quizHash: quizHashOf(quiz),
        }
      : null,
    newest:
      stateCase.newest === "none" ? null : newestRecord(scenario, stateCase.newest === "passed"),
  };
  const check = (
    attemptId: string,
    index: number,
    optionIds: OptionSet,
    finished: StoredQuizRecord | null = null,
  ): unknown =>
    questionCheckAnswer(
      decideQuestionCheck({
        quiz,
        check: CHECK,
        state,
        finished,
        recordCount: 1,
        sent: { attemptId, questionId: questionIds[index] ?? "q0", optionIds },
        freshAttemptId: FRESH_ID,
      }),
    );
  const outputs: [string, unknown][] = [
    ["page load", ordinaryQuizViewData(quiz, CHECK, state, FRESH_ID)],
    ["check of the next question", check(OPEN_ID, checkedCount, answerAt(checkedCount))],
    ["repeated check of question 1", check(OPEN_ID, 0, answerAt(0))],
    ["check of an unknown question", check(OPEN_ID, MAX_QUESTIONS, ["a"])],
    ["repeated check of a finished attempt", check(OPEN_ID, 0, answerAt(0), state.newest)],
    ["check under another id", check(OTHER_ID, checkedCount + 1, ["a"])],
    ["refused restart", decideQuizRestart(quiz, CHECK, state, OTHER_ID, FRESH_ID).answer],
  ];
  // A restart leaves the newest finished attempt as the shown result; after a pass that is the review.
  if (stateCase.newest !== "passed") {
    outputs.push(["restart", decideQuizRestart(quiz, CHECK, state, OPEN_ID, FRESH_ID).answer]);
  }
  return new Map(outputs.map(([name, output]) => [name, JSON.stringify(output)]));
}

describe("ordinary quiz key leak guard", () => {
  it.each(STATES)("gives byte-equal output for both keys: $name", (stateCase) => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        // An open attempt has one question checked and one more left to send.
        fc.pre(!stateCase.isOpen || scenario.questions.length > 1);

        const first = outputsOf(scenario, stateCase, quizUnder(scenario, "first"));
        const second = outputsOf(scenario, stateCase, quizUnder(scenario, "second"));

        expect(second).toEqual(first);
      }),
    );
  });

  it("tells the keys apart when the shown result is a pass, so the comparison can fail", () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const [first, second] = (["first", "second"] as const).map((key) =>
          outputsOf(scenario, PASSED, quizUnder(scenario, key)).get("page load"),
        );

        expect(first).not.toBe(second);
      }),
    );
  });

  it("reveals the explanation of a question answered right", () => {
    const scenario: Scenario = {
      questions: [
        { correct: ["a"], answer: ["a"] },
        { correct: ["b"], answer: ["a"] },
      ],
      checkedCount: 1,
      secretIndex: 1,
      otherCorrect: ["c"],
    };

    const page = outputsOf(scenario, FIRST_ATTEMPT, quizUnder(scenario, "first")).get("page load");

    expect(page).toContain("CANARY-FIRST-0");
    expect(page).not.toContain("CANARY-FIRST-1");
  });
});
