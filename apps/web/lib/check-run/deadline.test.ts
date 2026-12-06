// @vitest-environment node
import { describe, expect, it } from "vitest";
import { labelAtDeadline } from "./deadline";

describe("labelAtDeadline", () => {
  it("U-dl-1 gives no-result to a started or unrecorded check, run-deadline otherwise", () => {
    const noRecord = labelAtDeadline(null);
    const startedA = labelAtDeadline(new Set(["a"]));

    const labels = [noRecord("a"), noRecord("b"), startedA("a"), startedA("b")];

    expect(labels).toEqual([
      { end: "no-result" },
      { end: "no-result" },
      { end: "no-result" },
      { end: "platform-stop", reason: "run-deadline" },
    ]);
  });
});
