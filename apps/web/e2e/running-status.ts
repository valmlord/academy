import { agentApiKeyNote, environmentRunningStatus } from "../lib/copy";

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The running status, then `note`, then the agent API key note; both forms match. */
export function runningStatusPattern(note = ""): RegExp {
  return new RegExp(
    `^${escapeRegExp(environmentRunningStatus + note)}(?:${escapeRegExp(agentApiKeyNote)})?$`,
  );
}
