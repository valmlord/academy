// @vitest-environment node
import { describe, expect, it } from "vitest";
import { quizModeOf } from "./mode";

describe("quizModeOf", () => {
  it.each([
    [1, "ordinary"],
    [12, "ordinary"],
    [13, "exam"],
    [35, "exam"],
  ] as const)("shows a quiz of %i questions in %s mode", (count, mode) => {
    expect(quizModeOf(count)).toBe(mode);
  });
});
