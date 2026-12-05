// @vitest-environment node
import { describe, expect, it } from "vitest";
import { commandCheck, lessonFacts, quizCheck, repeated } from "@/test/progress-facts";
import { evaluateLesson } from "../progress/rules";
import { DuplicateIncludedCheckError, planAttempt } from "./start";

describe("planAttempt", () => {
  it("U-plan-1 refuses a run with no check in it", () => {
    const onlyUnshipped = evaluateLesson(lessonFacts([quizCheck("q")], []));
    const onlyClosed = evaluateLesson(
      lessonFacts(
        [commandCheck("a", { limit: 1 })],
        repeated(1, { checkId: "a", status: "failed" }),
      ),
    );

    const plans = [planAttempt(onlyUnshipped), planAttempt(onlyClosed)];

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
      lessonFacts([commandCheck("b"), quizCheck("a"), commandCheck("c")], [], {
        shippedKinds: new Set(["command", "quiz"]),
      }),
    );

    const plan = planAttempt(evaluation);

    expect(plan).toEqual({
      kind: "insert",
      includedCheckIds: ["b", "a", "c"],
      includedCheckKinds: ["command", "quiz", "command"],
    });
  });
});
