// @vitest-environment node
import { describe, expect, it } from "vitest";
import { attemptId, commandCheck, lessonFacts, quizCheck, repeated } from "@/test/progress-facts";
import {
  HISTORY_LISTED_RECORDS_MAX,
  type QuizCountsView,
  quizCountsKey,
  toAttemptHistory,
} from "./attempt-history";
import { evaluateLesson } from "./rules";

const CHECKS = [commandCheck("c"), quizCheck("q")];
const LESSON = { checks: CHECKS };

function historyOf(
  specs: Parameters<typeof lessonFacts>[1],
  quizCounts: ReadonlyMap<string, QuizCountsView> = new Map(),
) {
  const facts = lessonFacts(CHECKS, specs);
  return toAttemptHistory(LESSON, facts.attempts, evaluateLesson(facts), quizCounts);
}

describe("toAttemptHistory", () => {
  it("lists runs and quiz records newest first, numbered among every record, a running run skipped but counted", () => {
    const history = historyOf([
      { results: [{ checkId: "c", status: "failed" }] },
      { results: [{ checkId: "q", kind: "quiz", status: "failed" }] },
      { status: "running", results: [], missing: [{ checkId: "c", checkKind: "command" }] },
      { results: [{ checkId: "q", kind: "quiz", status: "passed" }] },
    ]);

    expect(history.attempts.map(({ attemptId: id, number }) => [id, number])).toEqual([
      [attemptId(3), 4],
      [attemptId(1), 2],
      [attemptId(0), 1],
    ]);
  });

  describe("quiz counts", () => {
    // The map also holds a key for the run's own attempt and check, so only the kind keeps it off the run.
    const quizCounts = new Map<string, QuizCountsView>([
      [quizCountsKey(attemptId(0), "c"), { correctCount: 1, questionCount: 1 }],
      [quizCountsKey(attemptId(1), "q"), { correctCount: 4, questionCount: 6 }],
    ]);
    const history = historyOf(
      [
        { results: [{ checkId: "c", status: "failed" }] },
        { results: [{ checkId: "q", kind: "quiz", status: "failed" }] },
        { results: [{ checkId: "q", kind: "quiz", status: "passed" }] },
      ],
      quizCounts,
    );

    it.each<[string, string, QuizCountsView | null]>([
      [
        "a quiz result with an entry takes its counts",
        attemptId(1),
        { correctCount: 4, questionCount: 6 },
      ],
      ["a quiz result without an entry has none", attemptId(2), null],
      ["a run result has none even when the map holds its key", attemptId(0), null],
    ])("%s", (_case, id, expected) => {
      const attempt = history.attempts.find((candidate) => candidate.attemptId === id);

      expect(attempt?.results.map((result) => result.quizCounts)).toStrictEqual([expected]);
    });
  });

  it("lists only the newest HISTORY_LISTED_RECORDS_MAX records and keeps their absolute numbers", () => {
    const history = historyOf(repeated(101, { checkId: "c", status: "failed" }));

    expect(history.attempts).toHaveLength(HISTORY_LISTED_RECORDS_MAX);
    expect(history.attempts[0]?.number).toBe(101);
    expect(history.attempts.at(-1)?.number).toBe(2);
  });
});
