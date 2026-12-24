// @vitest-environment node
import { describe, expect, it } from "vitest";
import { attemptId, commandCheck, lessonFacts, quizCheck, repeated } from "@/test/progress-facts";
import { HISTORY_LISTED_RECORDS_MAX, toAttemptHistory } from "./attempt-history";
import { evaluateLesson } from "./rules";

const CHECKS = [commandCheck("c"), quizCheck("q")];
const LESSON = { checks: CHECKS };

function historyOf(specs: Parameters<typeof lessonFacts>[1]) {
  const facts = lessonFacts(CHECKS, specs);
  return toAttemptHistory(LESSON, facts.attempts, evaluateLesson(facts));
}

describe("toAttemptHistory", () => {
  it("lists finished runs newest first and counts a running one in their numbers", () => {
    const history = historyOf([
      { results: [{ checkId: "c", status: "failed" }] },
      { status: "running", results: [], missing: [{ checkId: "c", checkKind: "command" }] },
      { results: [{ checkId: "c", status: "passed" }] },
    ]);

    expect(history.attempts.map(({ attemptId: id, number }) => [id, number])).toEqual([
      [attemptId(2), 3],
      [attemptId(0), 1],
    ]);
  });

  it("a quiz record is not listed and leaves no gap in the numbers", () => {
    const history = historyOf([
      { results: [{ checkId: "c", status: "failed" }] },
      { results: [{ checkId: "q", kind: "quiz", status: "failed" }] },
      { results: [{ checkId: "c", status: "passed" }] },
    ]);

    expect(history.attempts.map(({ attemptId: id, number }) => [id, number])).toEqual([
      [attemptId(2), 2],
      [attemptId(0), 1],
    ]);
  });

  it("lists only the newest HISTORY_LISTED_RECORDS_MAX records and keeps their absolute numbers", () => {
    const history = historyOf(repeated(101, { checkId: "c", status: "failed" }));

    expect(history.attempts).toHaveLength(HISTORY_LISTED_RECORDS_MAX);
    expect(history.attempts[0]?.number).toBe(101);
    expect(history.attempts.at(-1)?.number).toBe(2);
  });
});
