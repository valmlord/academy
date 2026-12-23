import { CAPTURE_TIMEOUT_MS, ENSURE_TIMEOUT_MS } from "../workspace/timeouts";
import { createAppAccountFiles } from "./app-files";
import { deletionSettleMs, startAccountDeletionSweep } from "./deletion-sweep";

// The startup wiring of the account deletion sweep, the only module of the sweep that loads server-only code (the
// workspace client, through app-files.ts). startup-node.ts imports it dynamically inside runStartup.

export async function startAccountDeletionSweepOnStartup(env: {
  databaseUrl: string;
}): Promise<void> {
  const files = createAppAccountFiles();
  await startAccountDeletionSweep({
    databaseUrl: env.databaseUrl,
    removeAll: (userId) => files.removeAll(userId),
    settleMs: deletionSettleMs({
      captureTimeoutMs: CAPTURE_TIMEOUT_MS,
      ensureTimeoutMs: ENSURE_TIMEOUT_MS,
    }),
    logError: (line) => console.error(line),
    logInfo: (line) => console.log(line),
  });
}
