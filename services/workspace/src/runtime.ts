import type { Duplex } from "node:stream";
import type { CheckSlot, Labels, WorkspaceKey } from "./identity.js";

// The port between the manager and whatever runs workspaces (design 4.8, ADR-0002's adapter promise). The
// manager's rules are tested against an in-memory fake; `DockerRuntime` is the one real adapter.

/** What the manager knows when it asks for a workspace; the runtime derives names, labels and limits. */
export interface WorkspaceSpec {
  key: WorkspaceKey;
  image: string;
  /** Both relative to the course root, as the course reader returned them. */
  starter: { lessonDir: string; relPath: string };
}

/** What an ensure did: made the container, started an existing one, or found it running (design 4.1). */
export type EnsureOutcome = "created" | "started" | "running";

export type WorkspaceState = "running" | "stopped";

/** Why a container that has run is stopped: `memory-limit` only for an OOM kill with exit code 137 (4.1). */
export interface WorkspaceExit {
  code: number;
  reason: "memory-limit" | "exited";
}

/** 128 + SIGKILL (9): how a process the OOM killer ended exits. */
const SIGKILL_EXIT_CODE = 137;

/**
 * Both conditions, because Docker may set `OOMKilled` after the OOM killer took a non-init process while the
 * container ran on; a later graceful stop (143) of that container is no memory stop (design 4.1).
 */
export function exitReasonOf(oomKilled: boolean, exitCode: number): WorkspaceExit["reason"] {
  return oomKilled && exitCode === SIGKILL_EXIT_CODE ? "memory-limit" : "exited";
}

/** One workspace from its container and volume. A volume without a container is `stopped` with no image. */
export interface WorkspaceInfo {
  /** The derived workspace id (design 4.2), not a Docker Id. */
  id: string;
  key: WorkspaceKey;
  state: WorkspaceState;
  /** `null` when only the volume exists. */
  containerId: string | null;
  image: string | null;
  /** Set on a stopped container that has run; `null` while running or never started. */
  exit: WorkspaceExit | null;
}

export type RecreateReason = "spec" | "image";

export interface ContainerStart {
  readonly containerId: string;
  readonly startedAt: string;
}

export interface InspectedStart {
  readonly start: ContainerStart;
  readonly isRunning: boolean;
}

export interface EnsureResult {
  outcome: EnsureOutcome;
  workspace: WorkspaceInfo;
  /** Why this call replaced a container that was not running, `null` when it did not; the manager logs it, the HTTP body does not carry it. */
  recreated: RecreateReason | null;
  /** The start this call made, `null` when it made none or the inspect after it found the container gone. */
  start: ContainerStart | null;
}

/** A managed container of this instance as a list shows it; its labels may not parse (reconcile decides). */
export interface ManagedContainer {
  containerId: string;
  name: string;
  labels: Labels;
  /** Docker's state word: `running`, `created`, `exited`, `dead`, ... */
  state: string;
}

/** A managed volume of this instance; reconcile only reports one without a container, never removes it. */
export interface ManagedVolume {
  name: string;
  labels: Labels;
}

/**
 * The result of a GC primitive (design 5.1): it acted (`done`), the container no longer exists (`gone`), or
 * the fresh inspect showed a state the action does not apply to, so nothing changed (`state-changed`).
 */
export type GcResult = "done" | "gone" | "state-changed";

/** What a terminal shell needs besides the key (design 3.5): `TERMINAL_SHELL` from the config. */
export interface ShellSpec {
  shell: string;
}

/**
 * One running terminal shell (design 3.5): the attached TTY stream in both directions. Destroying the stream
 * releases only the service's side: Docker keeps a TTY exec running after its attach connection closes, so the
 * shell lives on until `terminate`, the next service start's sweep (#125), or the container stops.
 */
export interface ShellHandle {
  /** The per-shell tag naming the shell's pid file (#110); the startup sweep skips the files of live tags (#125). */
  tag: string;
  stream: Duplex;
  /** Rejects with the runtime's classified errors (an ended exec: 404 or 409); callers decide what to ignore. */
  resize(cols: number, rows: number): Promise<void>;
  /** The shell's exit code, `null` while it still runs or when Docker reports none. */
  exitCode(): Promise<number | null>;
  /**
   * Starts a detached exec that waits up to 5 s for the shell's pid file, then sends HUP, and KILL after 2 s, to every
   * process of the shell's session, and resolves once Docker started it; the waits run in the container. Rejects with
   * the runtime's classified errors.
   */
  terminate(): Promise<void>;
}

/**
 * One exec to start, of a command check, a mentor run or either exec of a hidden-task run: the caller has read the
 * checks and holds the key lock.
 */
export interface CheckStartSpec {
  key: WorkspaceKey;
  /**
   * The lesson's `checks/` as a tar (a mentor run's holds only the rubric, a hidden-task agent exec's only the task
   * file, its verify exec's all but the task file), unpacked into the slot's checks dir.
   */
  checksTar: Buffer;
  /** The check's `run` text, handed to `/bin/sh -c` after the setup. */
  run: string;
  /**
   * `true` for a mentor run (#37) and a hidden-task run's agent exec (#39): the exec then carries the agent key in its
   * `Env`. A command check's exec and a hidden-task run's verify exec never do.
   */
  withAgentKey: boolean;
  slot: CheckSlot;
  /**
   * Called once, synchronously, after the inspect found the container running and before the archive put, with that
   * inspect's Id and StartedAt; `false` rejects stage `container-not-running`, reason `start-refused`, before any
   * other call. The caller holds the key lock, so no call of this service process changes the start between the
   * judgement and the exec; another actor's start can (ADR-0010 item 14, Lock protocol (e)).
   */
  admit: (start: ContainerStart) => boolean;
  /**
   * Called once, synchronously, right before the attached exec start is sent; from that call on Docker may have
   * started the exec. It only notifies and cannot stop the start. It must not throw: `startCheck` would then
   * reject with an error other than `CheckNotStartedError`, which the port forbids.
   */
  beforeExecStart?: () => void;
}

/**
 * Where a check that did not start stopped. `checks-missing` is the caller's, decided before the runtime is
 * called; the runtime rejects with the other three.
 */
export type CheckStage = "checks-missing" | "container-not-running" | "exec-create" | "exec-start";

/** How the attach stream ended: at a frame boundary, broken framing, or a socket that went away. */
export type StreamEnd = "eof" | "framing" | "socket-error";

/** `started` means the setup printed the marker; anything else means the run never began. */
export type SetupOutcome =
  | { kind: "started" }
  | {
      kind: "not-started";
      reason:
        | "marker-mismatch"
        | "ended-before-marker"
        | "framing"
        | "socket-error"
        | "stdin-failed";
    };

/** The exec's exit code, `running` while it runs, `gone` when Docker no longer knows the exec. */
export type ExitStatus = number | "running" | "gone";

/**
 * How a check's cleanup ended (ADR-0002 item 12 "Cleanup"): an exit of the cleanup or of the observer, Docker's
 * refusal of one of their calls, or a wait the service ended (`timed-out`) or did not make (`cleanup-started`). Only
 * `clean`, which only the observer gives, leaves the slot trusted for its next check; after any other kind the caller
 * must stop the container before the slot runs another check (ADR-0002 item 12 "Slot trust").
 */
export type CleanupKind =
  | "clean"
  | "processes-left"
  | "files-left"
  | "processes-and-files-left"
  | "no-proc"
  | "not-started"
  | "killed"
  | "unexpected-exit"
  | "container-stopped"
  | "timed-out"
  | "docker-error"
  | "cleanup-started"
  | "unsettled";

/** The cleanup exec never gives `clean` (its exit 0 starts the observer) nor `unsettled`. */
export type CleanupStepKind = Exclude<CleanupKind, "clean" | "unsettled">;
/** The observer counts processes only and always runs waited for: no file kinds, no `cleanup-started`. */
export type ObserveStepKind = Exclude<
  CleanupKind,
  "files-left" | "processes-and-files-left" | "cleanup-started"
>;

export interface CleanupStepResult {
  readonly step: "cleanup";
  readonly kind: CleanupStepKind;
  readonly exitCode: number | null;
  readonly httpStatus: number | null;
}

export interface ObserveStepResult {
  readonly step: "observe";
  readonly kind: ObserveStepKind;
  readonly exitCode: number | null;
  readonly httpStatus: number | null;
}

/** The deciding exec, its exit code and Docker's error status, each `null` when there is none. */
export type CleanupResult = CleanupStepResult | ObserveStepResult;
export type CleanupStep = CleanupResult["step"];

/**
 * With `wait: false`, `terminate` resolves once Docker answered the cleanup's create, and its start when one was
 * sent: `cleanup-started` when the start succeeded, the mapped failure otherwise. For a shutdown that must not wait
 * for the cleanup's end. No observer runs then.
 */
export interface TerminateOptions {
  readonly wait: boolean;
}

/** One started check exec, read through its attach stream and Docker's exec record. */
export interface CheckProcess {
  /** Settles once the marker, a mismatch, the end or a broken stream decides it; never rejects. */
  setup: Promise<SetupOutcome>;
  /** Settles once, with the first of eof, framing and socket-error; never rejects. */
  ended: Promise<StreamEnd>;
  /** Stdout after the marker, capped; Docker's text before it is never kept. */
  stdout(): { text: string; truncated: boolean };
  /** Rejects with the runtime's classified Docker errors, also when Docker reports an ended exec with no code. */
  exitStatus(): Promise<ExitStatus>;
  /**
   * A fresh inspect by the container Id `startCheck` used: `false` when the container is gone or not running.
   * Rejects with the runtime's classified Docker errors.
   */
  isContainerRunning(): Promise<boolean>;
  /**
   * Ends the check and cleans up its slot (ADR-0002 item 12 "Cleanup"): destroys the attach socket, then creates and
   * starts the cleanup exec and, after its exit 0, the observer exec. Never rejects; a second call returns the first
   * call's promise, whatever its options.
   */
  terminate(options: TerminateOptions): Promise<CleanupResult>;
}

export interface WorkspaceRuntime {
  /** Converges to a running workspace (design 6.1); the caller holds the key lock. */
  ensureRunning(spec: WorkspaceSpec): Promise<EnsureResult>;
  /** Stops the container if any; a volume alone is already `stopped` (design 6.2). */
  stop(key: WorkspaceKey, signal?: AbortSignal): Promise<WorkspaceInfo>;
  /** Removes container and volume; succeeds also when neither exists. */
  remove(key: WorkspaceKey): Promise<void>;
  /** `null` when neither container nor volume exists. */
  inspect(key: WorkspaceKey): Promise<WorkspaceInfo | null>;
  /** One inspect of the container by name, with the label check; `null` for a missing container. */
  inspectStart(key: WorkspaceKey): Promise<InspectedStart | null>;
  /**
   * `signal`: only the background passes pass one (#481); once it aborts, the call's Docker request in flight is cut,
   * no further request is sent, and the call rejects with `OperationAbortedError`.
   */
  listManaged(signal?: AbortSignal): Promise<ManagedContainer[]>;
  listManagedVolumes(signal?: AbortSignal): Promise<ManagedVolume[]>;
  /** GC primitives, by Id, under the GC predicate of design 5.1 (not the key predicate). */
  stopContainer(containerId: string, signal?: AbortSignal): Promise<GcResult>;
  removeContainer(containerId: string, signal?: AbortSignal): Promise<GcResult>;
  /**
   * Force-removes a capture helper (ADR-0013 item 10) with its anonymous volumes, running or not, after a fresh
   * inspect; a container that is not a helper of this instance is refused. A 409 (another removal in progress) is
   * `state-changed`.
   */
  removeCaptureHelper(containerId: string, signal?: AbortSignal): Promise<GcResult>;
  /** Opens a shell in the workspace's running container, after a fresh inspect with the label check. */
  openShell(key: WorkspaceKey, spec: ShellSpec): Promise<ShellHandle>;
  /**
   * Starts one check exec (see `CheckStartSpec`) in the workspace's running container, as the slot's uid. The
   * caller holds the key lock and has already read the checks. Rejects only with `CheckNotStartedError`, whose stage is
   * `container-not-running`, `exec-create` or `exec-start`. A rejection with stage `exec-start` leaves the container
   * untrusted (ADR-0002 item 12 "Slot trust"): Docker may have started the exec, and no `CheckProcess` exists to
   * clean it up.
   */
  startCheck(spec: CheckStartSpec): Promise<CheckProcess>;
  /**
   * The startup sweep of one workspace (#125): the label-checked inspect by key, then the sweep exec by the inspected
   * Id, which ends the sessions of every pid file whose tag is not in `liveTags`. Resolves after the exec ended or the
   * wait's cap fired; rejects with the runtime's classified errors, as `terminate` does, or `OperationAbortedError`.
   * Several tags because the script takes any number: one session per workspace is the registry's rule, not the
   * runtime's.
   */
  sweepShells(
    key: WorkspaceKey,
    liveTags: readonly string[],
    signal?: AbortSignal,
  ): Promise<ShellSweepResult>;
}

/**
 * How a startup sweep of one container ended: by the script's own exit (no other file found, files handled, the
 * per-start file limit reached), with the container gone or stopped, with the wait's cap, or with any other exit
 * code, `null` when Docker reports none. After `timed-out` the exec may still run.
 */
export type ShellSweepResult =
  | { kind: "nothing-owed" }
  | { kind: "swept" }
  | { kind: "file-cap-reached" }
  | { kind: "container-not-running" }
  | { kind: "timed-out" }
  | { kind: "unexpected-exit"; exitCode: number | null };
