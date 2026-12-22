// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  COMMAND_FAILED,
  QUIZ_CLOSED,
  QUIZ_FAILED,
  QUIZ_PASSED,
  STEP_SHAPES,
  type StepShape,
  stepCheckState,
  stepLesson,
} from "@/test/lesson-steps-fixtures";
import type { CheckStateResult } from "../check-run/reads";
import {
  bareLessonTarget,
  needsCheckState,
  type OlderLinkParams,
  readOlderLinkQuery,
} from "./bare-target";
import { type LessonStep, lessonSteps } from "./steps";

const ATTEMPT = "0f8fad5b-d9cb-469f-a165-70867728950e";

function stepsOf(shape: StepShape): readonly LessonStep[] {
  return lessonSteps(stepLesson("lesson", shape));
}

/** Every check-state variant of the 3.2 walk, built for the given lesson shape. */
function stateVariants(shape: StepShape): Record<string, CheckStateResult | null> {
  const lesson = stepLesson("lesson", shape);
  const state = (spec: Parameters<typeof stepCheckState>[1]): CheckStateResult => ({
    kind: "state",
    state: stepCheckState(lesson, spec),
  });
  return {
    "no counted check": null,
    "a failed read": { kind: "failed" },
    "an unauthenticated read": { kind: "unauthenticated" },
    "not started": state({ stored: null }),
    "started, quiz open": state({ attempts: [QUIZ_FAILED] }),
    "started, (a) quiz passed": state({ attempts: [QUIZ_PASSED] }),
    "started, (b) quiz closed": state({ attempts: [QUIZ_FAILED], closures: [QUIZ_CLOSED] }),
    "started, (d) practice attempt": state({ attempts: [COMMAND_FAILED] }),
    passed: state({ stored: "completed" }),
    "not passed": state({ attempts: [QUIZ_FAILED], closures: [QUIZ_CLOSED], stored: "not-passed" }),
  };
}

function target(
  shape: StepShape,
  stateName: string,
  params: OlderLinkParams = {},
): { step: LessonStep; query: string } {
  const result = bareLessonTarget(
    stepsOf(shape),
    readOlderLinkQuery(params),
    stateVariants(shape)[stateName] ?? null,
  );
  return { step: result.step, query: result.query.toString() };
}

describe("bareLessonTarget without an older tab", () => {
  it.each<[StepShape, string, LessonStep]>([
    ["TQP", "no counted check", "theory"],
    ["TQP", "a failed read", "theory"],
    ["TQP", "an unauthenticated read", "theory"],
    ["TQP", "not started", "theory"],
    ["TQP", "passed", "theory"],
    ["TQP", "not passed", "theory"],
    ["TQP", "started, quiz open", "quiz"],
    ["TQP", "started, (a) quiz passed", "practice"],
    ["TQP", "started, (b) quiz closed", "practice"],
    ["TQP", "started, (d) practice attempt", "practice"],
    ["TP", "started, (d) practice attempt", "practice"],
    ["TP", "not started", "theory"],
    ["TQ", "started, quiz open", "quiz"],
    ["TQ", "started, (a) quiz passed", "theory"],
    ["T", "no counted check", "theory"],
  ])("opens the %s lesson, %s, on %s", (shape, stateName, step) => {
    expect(target(shape, stateName)).toEqual({ step, query: "" });
  });

  it("opens practice on a started lesson with no quiz, whatever its runs", () => {
    const lesson = stepLesson("lesson", "TP");
    const state: CheckStateResult = { kind: "state", state: stepCheckState(lesson) };

    expect(bareLessonTarget(lessonSteps(lesson), readOlderLinkQuery({}), state).step).toBe(
      "practice",
    );
  });
});

describe("bareLessonTarget with an older tab", () => {
  it.each<[StepShape, OlderLinkParams, LessonStep, string]>([
    ["TQP", { tab: "theory" }, "theory", ""],
    ["TQP", { tab: "task" }, "practice", ""],
    ["TQ", { tab: "task" }, "quiz", ""],
    ["TQP", { tab: "quiz" }, "quiz", ""],
    ["TQP", { tab: "checks" }, "practice", "tab=checks"],
    ["TQP", { tab: "checks", attempt: ATTEMPT }, "practice", `tab=checks&attempt=${ATTEMPT}`],
    ["TQP", { tab: "checks", attempt: "not-a-uuid" }, "practice", "tab=checks"],
    ["TQP", { tab: "checks", attempt: [ATTEMPT, ATTEMPT] }, "practice", "tab=checks"],
    ["TQP", { tab: "checks", attempt: `${ATTEMPT}&tab=quiz` }, "practice", "tab=checks"],
    ["TQP", { tab: "task", attempt: ATTEMPT }, "practice", ""],
  ])("maps the %s lesson's %o to %s with the query %j", (shape, params, step, query) => {
    expect(target(shape, "passed", params)).toEqual({ step, query });
  });

  it.each<[StepShape, OlderLinkParams]>([
    ["T", { tab: "task" }],
    ["TQ", { tab: "checks", attempt: ATTEMPT }],
    ["TP", { tab: "quiz" }],
    ["TQP", { tab: "other" }],
    ["TQP", { tab: ["quiz", "quiz"] }],
  ])("falls to the derived step for the %s lesson's %o", (shape, params) => {
    expect(target(shape, "started, (d) practice attempt", params)).toEqual(
      target(shape, "started, (d) practice attempt"),
    );
  });

  it("does not read the check state when the older tab maps", () => {
    const steps = stepsOf("TQP");

    expect(needsCheckState(steps, readOlderLinkQuery({ tab: "quiz" }))).toBe(false);
    expect(needsCheckState(steps, readOlderLinkQuery({}))).toBe(true);
    expect(needsCheckState(stepsOf("TP"), readOlderLinkQuery({ tab: "quiz" }))).toBe(true);
  });
});

describe("readOlderLinkQuery", () => {
  it.each<[OlderLinkParams, { tab: string | null; attempt: string | null }]>([
    [{}, { tab: null, attempt: null }],
    [{ tab: "task" }, { tab: "task", attempt: null }],
    [{ tab: ["task"] }, { tab: null, attempt: null }],
    [
      { tab: "checks", attempt: ATTEMPT },
      { tab: "checks", attempt: ATTEMPT },
    ],
    [
      { tab: "checks", attempt: ATTEMPT.toUpperCase() },
      { tab: "checks", attempt: ATTEMPT.toUpperCase() },
    ],
    [
      { tab: "checks", attempt: ` ${ATTEMPT}` },
      { tab: "checks", attempt: null },
    ],
    [
      { tab: "quiz", attempt: ATTEMPT },
      { tab: "quiz", attempt: null },
    ],
    [
      { tab: "/courses/x", attempt: ATTEMPT },
      { tab: null, attempt: null },
    ],
  ])("keeps only a mappable tab and a UUID attempt with checks from %o", (params, expected) => {
    expect(readOlderLinkQuery(params)).toEqual(expected);
  });
});

const QUERY_VALUE = fc.oneof(
  fc.constant(undefined),
  fc.constantFrom("theory", "task", "checks", "quiz", "other", ATTEMPT, `${ATTEMPT}&x=1`),
  fc.string(),
  fc.array(fc.oneof(fc.string(), fc.constant(ATTEMPT)), { maxLength: 3 }),
);

describe("bareLessonTarget properties", () => {
  it("always opens a step of the lesson, with a query of tab=checks and a UUID attempt at most", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STEP_SHAPES),
        fc.nat(),
        QUERY_VALUE,
        QUERY_VALUE,
        (shape, stateIndex, tab, attempt) => {
          const variants = Object.values(stateVariants(shape));
          const state = variants[stateIndex % variants.length] ?? null;
          const steps = stepsOf(shape);

          const result = bareLessonTarget(steps, readOlderLinkQuery({ tab, attempt }), state);

          expect(steps).toContain(result.step);
          const keys = [...result.query.keys()];
          expect(keys.filter((key) => key !== "tab" && key !== "attempt")).toEqual([]);
          expect(result.query.getAll("tab").length).toBeLessThanOrEqual(1);
          expect(result.query.getAll("attempt").length).toBeLessThanOrEqual(1);
          if (result.query.has("tab")) {
            expect(result.query.get("tab")).toBe("checks");
            expect(result.step).toBe("practice");
          }
          const attemptValue = result.query.get("attempt");
          if (attemptValue !== null) {
            expect(attemptValue).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
            expect(result.query.get("tab")).toBe("checks");
          }
        },
      ),
    );
  });
});
