import { type Duplex, duplexPair } from "node:stream";
import { expect, vi } from "vitest";
import { OperationAbortedError, WorkspaceNotFoundError } from "../../src/errors.js";
import { type WorkspaceKey, workspaceId } from "../../src/identity.js";
import type {
  CheckProcess,
  CheckStartSpec,
  EnsureResult,
  GcResult,
  InspectedStart,
  ManagedContainer,
  ManagedVolume,
  RecreateReason,
  ShellHandle,
  ShellSpec,
  ShellSweepResult,
  WorkspaceInfo,
  WorkspaceRuntime,
  WorkspaceSpec,
} from "../../src/runtime.js";

// An in-memory `WorkspaceRuntime` (design 4.8, T3): the dependency of the manager and of reconcile in unit tests.
// It keeps one record per workspace id and one list of managed containers, and records every call, so a test
// asserts on what the unit under test asked for, not on how a real adapter would do it.

/** A graceful stop through docker-init ends the keeper with SIGTERM: 128 + 15. */
const STOPPED_EXIT_CODE = 143;

/**
 * One shell `openShell` handed out. The test plays the shell through `peer`: what it writes there is the
 * shell's output, what it reads there is the input the unit under test sent.
 */
export interface FakeShell {
  /** `fake-tag-<n>`, `n` the shell's index in `shells`, so every shell's tag differs. */
  tag: string;
  key: WorkspaceKey;
  spec: ShellSpec;
  /** The end the unit under test holds, as `ShellHandle.stream`. */
  stream: Duplex;
  peer: Duplex;
  /** One `<cols>x<rows>` entry per resize call, rejected ones included. */
  resizes: string[];
  /** The next resize calls reject with these, in order; an empty queue resolves. Unused with `deferResizes`. */
  resizeFailures: unknown[];
  /** Resize calls stay unsettled until the test settles them through `heldResizes`, like a slow daemon. */
  deferResizes: boolean;
  /** One entry per resize call made while `deferResizes` is set, in call order. */
  heldResizes: { size: string; resolve: () => void; reject: (error: unknown) => void }[];
  /** What `exitCode()` answers, or the error it rejects with. */
  exitCode: number | null | Error;
  /** Calls of `terminate`, failed ones included. */
  terminations: number;
  /** How `terminate` fails: a rejected promise, a synchronous throw, or not at all (`null`). */
  terminateFailure: { when: "async"; error: unknown } | { when: "sync"; error: Error } | null;
}

/** One `sweepShells` call: the workspace id and the live tags it was given. */
export interface FakeSweep {
  id: string;
  liveTags: readonly string[];
}

/** A `sweepShells` call held by `holdSweeps`; `release` settles it with `result`, `nothing-owed` by default. */
export interface HeldSweep extends FakeSweep {
  release(result?: ShellSweepResult): void;
}

/**
 * A call of a method in `holdCalls`, waiting. `release` lets it go on to the fake's normal answer; an abort of
 * `signal` rejects it with `OperationAbortedError` named after the method.
 */
export interface HeldCall {
  method: string;
  signal: AbortSignal | undefined;
  release(): void;
}

/**
 * The "held" row of the pass tests: `pass` was started with `controller`'s signal and one of its calls will be held.
 * Waits for that call, aborts, and reports whether the pass settled one event-loop turn later. The `.then` is attached
 * here, before the abort. Afterwards nothing is held any more and every held call is released, so a pass that ignored
 * the abort still ends; the returned promise settles once the pass did.
 */
export async function settledOneTurnAfterAbort(
  runtime: FakeRuntime,
  controller: AbortController,
  pass: Promise<void>,
): Promise<boolean> {
  let isSettled = false;
  const ended = pass.then(() => {
    isSettled = true;
  });
  try {
    await vi.waitFor(() => expect(runtime.heldCalls).toHaveLength(1));
    controller.abort();
    await new Promise<void>((resolve) => setImmediate(resolve));
    return isSettled;
  } finally {
    runtime.holdCalls.clear();
    for (const held of runtime.heldCalls) held.release();
    await ended;
  }
}

/** What a GC primitive answers for one container Id, or what it throws. */
export type GcBehaviour = GcResult | Error;

export class FakeRuntime implements WorkspaceRuntime {
  /** One line per call, `<method> <workspace id or container Id>`, in call order. */
  readonly calls: string[] = [];
  readonly specs: WorkspaceSpec[] = [];
  readonly #instance: string;
  readonly #workspaces = new Map<string, WorkspaceInfo>();
  #managed: ManagedContainer[] = [];
  #volumes: ManagedVolume[] = [];
  readonly #gcBehaviour = new Map<string, GcBehaviour>();
  /** Every shell opened so far, in order. */
  readonly shells: FakeShell[] = [];
  /** The next `openShell` calls reject with these, in order (exec create or start failing). */
  readonly openShellFailures: Error[] = [];
  /** What the next `ensureRunning` reports as `recreated`, once. */
  recreateNext: RecreateReason | null = null;
  /** The next `stop` calls reject with these, in order, after their `calls` entry and with no state change. */
  readonly stopFailures: Error[] = [];
  /** The next `inspectStart` calls reject with these, in order, after their `calls` entry. */
  readonly inspectStartFailures: Error[] = [];
  /** Per workspace id, the StartedAt of its container's current start; a stop keeps it, as Docker does. */
  readonly #startedAt = new Map<string, string>();
  #starts = 0;

  constructor(instance: string) {
    this.#instance = instance;
  }

  /** Puts a workspace in a state directly, as if an earlier process had left it there, started at `fake-start-seeded`. */
  seed(info: WorkspaceInfo): void {
    this.#workspaces.set(info.id, info);
    this.#startedAt.set(info.id, "fake-start-seeded");
  }

  /** What `inspectStart` would answer, with no `calls` entry. */
  currentStart(key: WorkspaceKey): InspectedStart | null {
    const id = this.#id(key);
    const workspace = this.#workspaces.get(id);
    const startedAt = this.#startedAt.get(id);
    const containerId = workspace?.containerId ?? null;
    if (containerId === null || startedAt === undefined) return null;
    return {
      start: { containerId, startedAt },
      isRunning: workspace?.state === "running",
    };
  }

  /** A start this runtime did not report, as by `docker restart` on the host; no `calls` entry. */
  restartOutside(key: WorkspaceKey): void {
    const id = this.#id(key);
    const existing = this.#workspaces.get(id);
    if (existing === undefined) throw new WorkspaceNotFoundError(id);
    this.#workspaces.set(id, { ...existing, state: "running", exit: null });
    this.#startedAt.set(id, this.#nextStartedAt());
  }

  #nextStartedAt(): string {
    this.#starts += 1;
    return `fake-start-${this.#starts}`;
  }

  setManaged(containers: readonly ManagedContainer[]): void {
    this.#managed = [...containers];
  }

  setManagedVolumes(volumes: readonly ManagedVolume[]): void {
    this.#volumes = [...volumes];
  }

  /** Overrides the default behaviour of both GC primitives for one container Id. */
  setGcBehaviour(containerId: string, behaviour: GcBehaviour): void {
    this.#gcBehaviour.set(containerId, behaviour);
  }

  async ensureRunning(spec: WorkspaceSpec): Promise<EnsureResult> {
    const id = this.#id(spec.key);
    this.calls.push(`ensureRunning ${id}`);
    this.specs.push(spec);
    const existing = this.#workspaces.get(id);
    const outcome =
      existing === undefined ? "created" : existing.state === "running" ? "running" : "started";
    const workspace: WorkspaceInfo = {
      id,
      key: spec.key,
      state: "running",
      containerId: existing?.containerId ?? `container-${id}`,
      image: existing?.image ?? spec.image,
      exit: null,
    };
    this.#workspaces.set(id, workspace);
    const recreated = this.recreateNext;
    this.recreateNext = null;
    if (outcome === "running") return { outcome, workspace, recreated, start: null };
    const startedAt = this.#nextStartedAt();
    this.#startedAt.set(id, startedAt);
    const containerId = workspace.containerId ?? id;
    return { outcome, workspace, recreated, start: { containerId, startedAt } };
  }

  async stop(key: WorkspaceKey, signal?: AbortSignal): Promise<WorkspaceInfo> {
    const id = this.#id(key);
    this.calls.push(`stop ${id}`);
    await this.#hold("stop", signal);
    const failure = this.stopFailures.shift();
    if (failure !== undefined) throw failure;
    const existing = this.#workspaces.get(id);
    if (existing === undefined) throw new WorkspaceNotFoundError(id);
    if (existing.state === "stopped") return existing;
    const stopped: WorkspaceInfo = {
      ...existing,
      state: "stopped",
      exit: { code: STOPPED_EXIT_CODE, reason: "exited" },
    };
    this.#workspaces.set(id, stopped);
    return stopped;
  }

  async remove(key: WorkspaceKey): Promise<void> {
    const id = this.#id(key);
    this.calls.push(`remove ${id}`);
    this.#workspaces.delete(id);
    this.#startedAt.delete(id);
  }

  async inspectStart(key: WorkspaceKey): Promise<InspectedStart | null> {
    this.calls.push(`inspectStart ${this.#id(key)}`);
    const failure = this.inspectStartFailures.shift();
    if (failure !== undefined) throw failure;
    return this.currentStart(key);
  }

  async inspect(key: WorkspaceKey): Promise<WorkspaceInfo | null> {
    const id = this.#id(key);
    this.calls.push(`inspect ${id}`);
    return this.#workspaces.get(id) ?? null;
  }

  async listManaged(signal?: AbortSignal): Promise<ManagedContainer[]> {
    this.calls.push("listManaged");
    await this.#hold("listManaged", signal);
    return this.#managed.map((container) => ({ ...container }));
  }

  async listManagedVolumes(signal?: AbortSignal): Promise<ManagedVolume[]> {
    this.calls.push("listManagedVolumes");
    await this.#hold("listManagedVolumes", signal);
    return this.#volumes.map((volume) => ({ ...volume }));
  }

  async stopContainer(containerId: string, signal?: AbortSignal): Promise<GcResult> {
    this.calls.push(`stopContainer ${containerId}`);
    await this.#hold("stopContainer", signal);
    return this.#gc(containerId, "running", "exited");
  }

  async removeContainer(containerId: string, signal?: AbortSignal): Promise<GcResult> {
    this.calls.push(`removeContainer ${containerId}`);
    await this.#hold("removeContainer", signal);
    return this.#gc(containerId, "not-running", null);
  }

  /** Forced, so it acts in any state, unlike the two primitives above. */
  async removeCaptureHelper(containerId: string, signal?: AbortSignal): Promise<GcResult> {
    this.calls.push(`removeCaptureHelper ${containerId}`);
    await this.#hold("removeCaptureHelper", signal);
    const behaviour = this.#gcBehaviour.get(containerId);
    if (behaviour instanceof Error) throw behaviour;
    if (behaviour !== undefined) return behaviour;
    const before = this.#managed.length;
    this.#managed = this.#managed.filter((entry) => entry.containerId !== containerId);
    return this.#managed.length === before ? "gone" : "done";
  }

  /**
   * By default a primitive acts only in the state it applies to (`running` for stop, anything else for
   * remove), like the real GC predicate's state condition; `next` is the state after it (`null`: removed).
   */
  #gc(containerId: string, appliesTo: "running" | "not-running", next: string | null): GcResult {
    const behaviour = this.#gcBehaviour.get(containerId);
    if (behaviour instanceof Error) throw behaviour;
    if (behaviour !== undefined) return behaviour;
    const container = this.#managed.find((entry) => entry.containerId === containerId);
    if (container === undefined) return "gone";
    if ((container.state === "running") !== (appliesTo === "running")) return "state-changed";
    this.#managed =
      next === null
        ? this.#managed.filter((entry) => entry !== container)
        : this.#managed.map((entry) => (entry === container ? { ...entry, state: next } : entry));
    return "done";
  }

  // The check runner's tests script startCheck through test/support/fake-check.ts; this runtime starts none.
  async startCheck(_spec: CheckStartSpec): Promise<CheckProcess> {
    throw new Error("startCheck is not scripted in FakeRuntime");
  }

  async openShell(key: WorkspaceKey, spec: ShellSpec): Promise<ShellHandle> {
    this.calls.push(`openShell ${this.#id(key)}`);
    if (this.holdOpenShells) {
      await new Promise<void>((resolve) => this.heldOpenShells.push({ release: resolve }));
    }
    const failure = this.openShellFailures.shift();
    if (failure !== undefined) throw failure;
    const [stream, peer] = duplexPair();
    const shell: FakeShell = {
      tag: `fake-tag-${this.shells.length}`,
      key,
      spec,
      stream,
      peer,
      resizes: [],
      resizeFailures: [],
      deferResizes: false,
      heldResizes: [],
      exitCode: null,
      terminations: 0,
      terminateFailure: null,
    };
    this.shells.push(shell);
    return {
      tag: shell.tag,
      stream,
      resize: async (cols, rows) => {
        const size = `${cols}x${rows}`;
        shell.resizes.push(size);
        if (shell.deferResizes) {
          return new Promise<void>((resolve, reject) => {
            shell.heldResizes.push({ size, resolve, reject });
          });
        }
        const resizeFailure = shell.resizeFailures.shift();
        if (resizeFailure !== undefined) throw resizeFailure;
      },
      exitCode: async () => {
        if (shell.exitCode instanceof Error) throw shell.exitCode;
        return shell.exitCode;
      },
      // Not async, so a synchronous throw can reach the caller, as from an adapter that is not an async function.
      terminate: () => {
        shell.terminations += 1;
        const failure = shell.terminateFailure;
        if (failure === null) return Promise.resolve();
        if (failure.when === "sync") throw failure.error;
        return Promise.reject(failure.error);
      },
    };
  }

  /** Every `sweepShells` call, in order. */
  readonly sweeps: FakeSweep[] = [];
  /** What `sweepShells` answers per workspace id, or what it rejects with; `nothing-owed` when unset. */
  readonly sweepBehaviour = new Map<string, ShellSweepResult | Error>();
  /** `sweepShells` calls stay unsettled until the test releases them through `heldSweeps`, like a running exec. */
  holdSweeps = false;
  readonly heldSweeps: HeldSweep[] = [];
  /** `openShell` calls wait, after their `calls` entry, until the test releases them, like a slow exec create. */
  holdOpenShells = false;
  readonly heldOpenShells: { release(): void }[] = [];

  async sweepShells(
    key: WorkspaceKey,
    liveTags: readonly string[],
    signal?: AbortSignal,
  ): Promise<ShellSweepResult> {
    const id = this.#id(key);
    this.calls.push(`sweepShells ${id}`);
    const sweep: FakeSweep = { id, liveTags: [...liveTags] };
    this.sweeps.push(sweep);
    await this.#hold("sweepShells", signal);
    if (this.holdSweeps) {
      return new Promise<ShellSweepResult>((resolve) => {
        this.heldSweeps.push({
          ...sweep,
          release: (result) => resolve(result ?? { kind: "nothing-owed" }),
        });
      });
    }
    const behaviour = this.sweepBehaviour.get(id);
    if (behaviour instanceof Error) throw behaviour;
    return behaviour ?? { kind: "nothing-owed" };
  }

  /** Method names whose calls wait, after their `calls` entry, until released or until their signal aborts. */
  readonly holdCalls = new Set<string>();
  readonly heldCalls: HeldCall[] = [];

  #hold(method: string, signal: AbortSignal | undefined): Promise<void> {
    if (!this.holdCalls.has(method)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => reject(new OperationAbortedError(method));
      // Checked in the same step as the listener is added: a signal that aborted before it would never fire it.
      if (signal?.aborted === true) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      this.heldCalls.push({
        method,
        signal,
        release: () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        },
      });
    });
  }

  #id(key: WorkspaceKey): string {
    return workspaceId(this.#instance, key);
  }
}
