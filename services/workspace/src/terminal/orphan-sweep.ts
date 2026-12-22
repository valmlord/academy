import { DockerApiError, OperationAbortedError, throwIfAborted } from "../errors.js";
import type { WorkspaceKey } from "../identity.js";
import type { KeyedMutex } from "../lock.js";
import { errorKind } from "../log-fields.js";
import type { ServiceLog } from "../manager.js";
import { classifyContainer } from "../reconcile.js";
import type { ManagedContainer, ShellSweepResult, WorkspaceRuntime } from "../runtime.js";

// The startup sweep of terminal shells a killed service left behind (#125). A shell outlives its service (Docker
// keeps a TTY exec running after its attach closes), and its #110 kill runs only from the service that opened it. At
// startup this pass ends, in every running workspace of the instance, the sessions whose pid files no live session
// of this process owns. One workspace at a time, each under its lock: sessions are created only inside that lock,
// so none appears between the read of the live tag and the end of the wait for the sweep exec. A wait that ends
// without seeing the exec end (shell-sweep.ts) releases the lock early, and that guarantee with it.

/** What the sweep needs from the terminal registry. */
export interface LiveShellTags {
  liveShellTag(workspaceId: string): string | null;
}

export interface SweepOrphanShellsOptions {
  runtime: Pick<WorkspaceRuntime, "listManaged" | "sweepShells">;
  terminals: LiveShellTags;
  workspaces: { lockKey(key: WorkspaceKey): string };
  mutex: KeyedMutex;
  instance: string;
  log: ServiceLog;
  /** The shutdown's: once it aborts, no further workspace is swept (#481). */
  signal?: AbortSignal;
}

export interface SweepLogLine {
  level: "info" | "warn";
  text: string;
}

/**
 * A Docker refusal names the operation and its status, which say where the sweep stopped; other errors give their
 * class only. A status of 0 means the failure had none.
 */
function failureDetail(error: unknown): string {
  if (!(error instanceof DockerApiError)) return errorKind(error);
  const status = error.statusCode === 0 ? "" : ` status ${error.statusCode}`;
  return `DockerApiError ${error.operation}${status}`;
}

/** The pass's log lines; a container's line names the workspace id, never a tag or a file name. */
export const sweepLine = {
  listingFailed: (error: unknown): string =>
    `terminal sweep: listing containers failed: ${errorKind(error)}`,
  failed: (workspaceId: string, error: unknown): string =>
    `terminal sweep ${workspaceId}: failed (${failureDetail(error)})`,
  aborted: (error: OperationAbortedError): string => `terminal sweep: ${error.message}`,
  result: (workspaceId: string, result: ShellSweepResult): SweepLogLine => {
    const prefix = `terminal sweep ${workspaceId}`;
    switch (result.kind) {
      case "nothing-owed":
        return { level: "info", text: `${prefix}: nothing owed` };
      case "swept":
        return { level: "info", text: `${prefix}: swept` };
      case "container-not-running":
        return { level: "info", text: `${prefix}: container not running` };
      case "file-cap-reached":
        return {
          level: "warn",
          text: `${prefix}: file limit reached, the rest waits for the next start`,
        };
      case "timed-out":
        return { level: "warn", text: `${prefix}: timed out` };
      case "unexpected-exit":
        return { level: "warn", text: `${prefix}: exit ${result.exitCode ?? "unknown"}` };
    }
  },
};

/**
 * Sweeps every running workspace container of the instance that reconcile would adopt, one after another; never
 * rejects. A failure is logged and the next container is swept: a container that could not be swept may keep its
 * orphans until a later start or its stop. After `options.signal` aborted (#481) it sweeps no further workspace and
 * ends with one info line.
 */
export async function sweepOrphanShells(options: SweepOrphanShellsOptions): Promise<void> {
  try {
    await sweepEvery(options);
  } catch (error: unknown) {
    if (!(error instanceof OperationAbortedError)) throw error;
    options.log.info(sweepLine.aborted(error));
  }
}

async function sweepEvery(options: SweepOrphanShellsOptions): Promise<void> {
  // First, so a sweep started after the shutdown sends nothing.
  throwIfAborted(options.signal, "list containers");
  let containers: ManagedContainer[];
  try {
    containers = await options.runtime.listManaged(options.signal);
  } catch (error: unknown) {
    if (error instanceof OperationAbortedError) throw error;
    options.log.warn(sweepLine.listingFailed(error));
    return;
  }
  for (const container of containers) {
    // No course data: `adopt` depends only on the state and the labels, and other kinds are not swept. An
    // `other-schema` container belongs to another service version; a `stop` one loses its `/tmp` anyway.
    const classification = classifyContainer(container, options.instance, null);
    if (classification.kind !== "adopt") continue;
    await sweepWorkspace(options, classification.id, classification.key);
  }
}

async function sweepWorkspace(
  options: SweepOrphanShellsOptions,
  id: string,
  key: WorkspaceKey,
): Promise<void> {
  const { runtime, terminals, workspaces, mutex, log, signal } = options;
  let result: ShellSweepResult;
  try {
    // The tag is read inside the lock, and the lock is held until `sweepShells` settled. The abort check comes
    // first: the abort may have landed while the sweep waited for the lock.
    result = await mutex.run(workspaces.lockKey(key), () => {
      throwIfAborted(signal, "lock");
      const liveTag = terminals.liveShellTag(id);
      return runtime.sweepShells(key, liveTag === null ? [] : [liveTag], signal);
    });
  } catch (error: unknown) {
    if (error instanceof OperationAbortedError) {
      throw new OperationAbortedError(error.operation, id, { cause: error });
    }
    log.warn(sweepLine.failed(id, error));
    return;
  }
  const line = sweepLine.result(id, result);
  if (line.level === "warn") log.warn(line.text);
  else log.info(line.text);
}
