// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PassRunSkippedInCiError, passRunDecision } from "./pass-run-gate";

describe("passRunDecision (#420)", () => {
  it.each([
    { id: "PR1a", place: "in CI", env: { CI: "true" } },
    { id: "PR1b", place: "outside CI", env: {} },
  ])("$id runs the passing check $place when the workspace has python3", ({ env }) => {
    const decision = passRunDecision({ hasPython3: true, env });

    expect(decision.isAllowed).toBe(true);
  });

  it("PR2 skips with the missing python3 as its reason outside CI", () => {
    const decision = passRunDecision({ hasPython3: false, env: {} });

    expect(decision.isAllowed).toBe(false);
    expect(decision.reason).toContain("no python3");
  });

  it("PR3 fails instead of skipping in CI", () => {
    const decide = (): unknown => passRunDecision({ hasPython3: false, env: { CI: "true" } });

    expect(decide).toThrow(PassRunSkippedInCiError);
  });
});
