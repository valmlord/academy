import type { ContainerStart } from "./runtime.js";

// One record per workspace rather than per container Id: every decision compares the whole start, Id and
// StartedAt, so a record whose container was removed or re-created needs no drop; it matches a later start only if
// Docker reused both (ADR-0010 item 14, Lock protocol (e)).

export type StartTrust = "trusted" | "untrusted" | "unrecorded";

interface StartRecord {
  readonly start: ContainerStart;
  isTrusted: boolean;
}

export function isSameStart(left: ContainerStart, right: ContainerStart): boolean {
  return left.containerId === right.containerId && left.startedAt === right.startedAt;
}

export class StartRecords {
  readonly #records = new Map<string, StartRecord>();

  record(workspaceId: string, start: ContainerStart): void {
    this.#records.set(workspaceId, { start, isTrusted: true });
  }

  markUntrusted(workspaceId: string, start: ContainerStart): void {
    const record = this.#records.get(workspaceId);
    if (record !== undefined && isSameStart(record.start, start)) record.isTrusted = false;
  }

  judge(workspaceId: string, start: ContainerStart): StartTrust {
    const record = this.#records.get(workspaceId);
    if (record === undefined) return "unrecorded";
    if (!isSameStart(record.start, start)) return "unrecorded";
    return record.isTrusted ? "trusted" : "untrusted";
  }

  startOf(workspaceId: string): ContainerStart | null {
    return this.#records.get(workspaceId)?.start ?? null;
  }

  drop(workspaceId: string): void {
    this.#records.delete(workspaceId);
  }
}
