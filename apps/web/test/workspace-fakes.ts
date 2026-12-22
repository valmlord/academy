import type { WorkspaceClient } from "@/lib/workspace/client";
import type { MaintenanceDecision } from "@/lib/workspace/maintenance";

// Fakes of the workspace service's client for the environment tests. A method a test did not give rejects, so
// a test that reaches a call it did not expect fails loudly instead of reading a made-up answer.

/** A fake client method was called that the test did not override. */
export class UnexpectedWorkspaceCallError extends Error {
  constructor(method: keyof WorkspaceClient) {
    super(`the fake workspace client got an unexpected ${method} call`);
    this.name = "UnexpectedWorkspaceCallError";
  }
}

function unexpected(method: keyof WorkspaceClient): () => Promise<never> {
  return async () => {
    throw new UnexpectedWorkspaceCallError(method);
  };
}

export function fakeWorkspaceClient(overrides: Partial<WorkspaceClient>): WorkspaceClient {
  return {
    get: overrides.get ?? unexpected("get"),
    ensure: overrides.ensure ?? unexpected("ensure"),
    stop: overrides.stop ?? unexpected("stop"),
    remove: overrides.remove ?? unexpected("remove"),
    removeTranscripts: overrides.removeTranscripts ?? unexpected("removeTranscripts"),
    activity: overrides.activity ?? unexpected("activity"),
    settings: overrides.settings ?? unexpected("settings"),
  };
}

/** The environment logic's `sleep` for tests: the retry waits are asserted by value, never waited out. */
export const NO_SLEEP = async (_ms: number): Promise<void> => {};

/** The environment logic's `decideMaintenance` for tests: always proceeds, and its release does nothing. */
export const PROCEED_GUARD = async (): Promise<MaintenanceDecision> => ({
  kind: "proceed",
  release: () => {},
});
