// Whether e2e/check-run.spec.ts may run its passing check (#420). The lesson's grader is a python3 script and
// isolated-stack.sh runs its workspaces on an image without python3, so there the test skips. Where CI runs it, a
// skip would hide that no passing run was ever shown, so it fails instead.

export interface PassRunInput {
  /** What the workspace's own shell answered. */
  hasPython3: boolean;
  env: Record<string, string | undefined>;
}

export interface PassRunDecision {
  isAllowed: boolean;
  reason: string;
}

const NO_PYTHON3_REASON = "the workspace has no python3, which the lesson's grader needs";

export class PassRunSkippedInCiError extends Error {
  constructor(reason: string) {
    super(`CI must run the passing check run, but it would skip: ${reason}`);
    this.name = "PassRunSkippedInCiError";
  }
}

/** Throws in CI where the test would skip. */
export function passRunDecision({ hasPython3, env }: PassRunInput): PassRunDecision {
  if (hasPython3) return { isAllowed: true, reason: "the workspace has python3" };
  if (env.CI !== undefined && env.CI !== "") throw new PassRunSkippedInCiError(NO_PYTHON3_REASON);
  return { isAllowed: false, reason: NO_PYTHON3_REASON };
}
