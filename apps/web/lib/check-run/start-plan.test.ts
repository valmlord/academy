// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  bugHuntCheck,
  commandCheck,
  lessonFacts,
  quizCheck,
  repeated,
} from "@/test/progress-facts";
import { evaluateLesson } from "../progress/rules";
import { DuplicateIncludedCheckError, planAttempt, previousRunStartedAt } from "./start";

describe("planAttempt", () => {
  it("U-plan-1 refuses a run with no check in it", () => {
    // A quiz is counted but never joins a run (ADR-0007 as amended by #36).
    const onlyQuiz = evaluateLesson(lessonFacts([quizCheck("q")], []));
    const onlyClosed = evaluateLesson(
      lessonFacts(
        [commandCheck("a", { limit: 1 })],
        repeated(1, { checkId: "a", status: "failed" }),
      ),
    );

    const plans = [planAttempt(onlyQuiz), planAttempt(onlyClosed)];

    expect(plans).toEqual([
      { kind: "refused", reason: "no-check-in-next-run" },
      { kind: "refused", reason: "no-check-in-next-run" },
    ]);
  });

  it("U-plan-2 throws DuplicateIncludedCheckError naming a check id that repeats", () => {
    const evaluation = evaluateLesson(lessonFacts([commandCheck("a"), commandCheck("a")], []));

    const plan = (): unknown => planAttempt(evaluation);

    expect(plan).toThrow(DuplicateIncludedCheckError);
    expect(plan).toThrow("check a is included in the run more than once");
  });

  it("U-plan-3 lists ids and kinds in lesson order", () => {
    const evaluation = evaluateLesson(
      lessonFacts([commandCheck("b"), bugHuntCheck("a"), commandCheck("c")], [], {
        shippedKinds: new Set(["command", "bug-hunt"]),
      }),
    );

    const plan = planAttempt(evaluation);

    expect(plan).toEqual({
      kind: "insert",
      includedCheckIds: ["b", "a", "c"],
      includedCheckKinds: ["command", "bug-hunt", "command"],
    });
  });
});

describe("previousRunStartedAt", () => {
  it("U-st1 takes the last run's start, not a later quiz record's", () => {
    const { attempts } = lessonFacts(
      [commandCheck("a"), quizCheck("q", { limit: 3 })],
      [
        { results: [{ checkId: "a", status: "failed" }] },
        { results: [{ checkId: "q", kind: "quiz", status: "failed" }] },
      ],
    );
    const [run, quizRecord] = attempts;

    const since = previousRunStartedAt(attempts);

    expect(quizRecord?.startedAt.getTime()).toBeGreaterThan(run?.startedAt.getTime() ?? 0);
    expect(since).toEqual(run?.startedAt);
  });

  it("is null when the only earlier attempts are quiz records", () => {
    const { attempts } = lessonFacts(
      [quizCheck("q", { limit: 3 })],
      [{ results: [{ checkId: "q", kind: "quiz", status: "failed" }] }],
    );

    expect(previousRunStartedAt(attempts)).toBeNull();
  });
});
