import { randomBytes } from "node:crypto";
import type { Duplex } from "node:stream";
import type { WorkspaceLimits } from "../config.js";
import { loadStarter } from "../course/starter.js";
import {
  CheckNotStartedError,
  DockerApiError,
  WorkspaceBusyError,
  WorkspaceIdentityMismatchError,
  WorkspaceNotFoundError,
} from "../errors.js";
import {
  captureHelperLabels,
  captureHelperName,
  checkUid,
  isCaptureHelper,
  LABEL,
  type Labels,
  LEARNER_HOME,
  listFilter,
  SPEC_LABEL,
  STARTER_MARKER,
  WORKSPACE_MOUNT,
  type WorkspaceKey,
  type WorkspaceNames,
  workspaceId,
  workspaceNames,
} from "../identity.js";
import { KeyedMutex } from "../lock.js";
import {
  type CheckProcess,
  type CheckStartSpec,
  type ContainerStart,
  type EnsureOutcome,
  type EnsureResult,
  exitReasonOf,
  type GcResult,
  type InspectedStart,
  type ManagedContainer,
  type ManagedVolume,
  type RecreateReason,
  type ShellHandle,
  type ShellSpec,
  type ShellSweepResult,
  type WorkspaceExit,
  type WorkspaceInfo,
  type WorkspaceRuntime,
  type WorkspaceSpec,
} from "../runtime.js";
import type { ProjectsArchive, TranscriptSource, WatchedArchive } from "../transcripts/source.js";
import { openCheckProcess } from "./check-process.js";
import type { DockerEngine } from "./engine.js";
import { checkImage, createOrAdoptContainer, ensureVolume, labelsMatchKey } from "./objects.js";
import { type ContainerInspect, NEVER_STARTED_AT, type VolumeInspect } from "./schemas.js";
import { runShellSweep } from "./shell-sweep.js";
import {
  buildCaptureHelperSpec,
  type ContainerSpecInput,
  checkExecCreateBody,
  containerSpecDigest,
  execCreateBody,
  killExecCreateBody,
  mentorExecCreateBody,
  STOP_TIMEOUT_SECONDS,
} from "./spec.js";
import { buildScratchTar, buildStarterTar } from "./tar.js";

export interface DockerRuntimeOptions {
  engine: DockerEngine;
  instance: string;
  courseRoot: string;
  limits: WorkspaceLimits;
  /**
   * The agent key every terminal shell gets (ADR-0002 item 14), `null` for none. Required, so the service's wiring
   * cannot drop it by omission. This adapter puts it into the `Env` of a terminal shell's exec and of a mentor exec
   * (a check start with `withAgentKey`, #37) and nowhere else; the transcript capture gets the same key from the
   * wiring, to redact it (ADR-0013 item 5). The registry and the sessions never get it.
   */
  agentApiKey: string | null;
  /** The starter tar's mtime; injected so the archive stays a pure function of its inputs. */
  now?: () => Date;
}

const NOT_FOUND = 404;
const CONFLICT = 409;
/** The agent CLI's session tree in the learner's home (ADR-0013 item 3). */
const PROJECTS_PATH = `${LEARNER_HOME}/.claude/projects`;
/**
 * The tag of a shell's pid file. Per shell, not per workspace, so a new shell never overwrites a file a kill is still
 * owed for; 64 random bits make a collision between the shells of one container irrelevant.
 */
const SHELL_TAG_BYTES = 8;

async function ignoreNotFound(call: Promise<void>): Promise<void> {
  try {
    await call;
  } catch (error: unknown) {
    if (!(error instanceof DockerApiError && error.statusCode === NOT_FOUND)) throw error;
  }
}

/** A 409 at the exec create means the container stopped after the inspect (DockerEngine.createExec). */
function stageOfExecCreateFailure(error: unknown): "container-not-running" | "exec-create" {
  const isContainerNotRunning = error instanceof DockerApiError && error.statusCode === CONFLICT;
  return isContainerNotRunning ? "container-not-running" : "exec-create";
}

/** Only a stopped container that has run has an exit; a never-started one has nothing to report. */
function exitOf(container: ContainerInspect): WorkspaceExit | null {
  const { Running, StartedAt, ExitCode, OOMKilled } = container.State;
  if (Running || StartedAt === NEVER_STARTED_AT) return null;
  return { code: ExitCode, reason: exitReasonOf(OOMKilled, ExitCode) };
}

/** Spec first, so a container that differs in both reports `spec`. */
function recreateReason(
  container: ContainerInspect,
  currentDigest: string,
  configuredImageId: string,
): RecreateReason | null {
  if (container.Config.Labels[SPEC_LABEL] !== currentDigest) return "spec";
  if (container.Image !== configuredImageId) return "image";
  return null;
}

/**
 * The GC predicate of design 5.1: managed and of this instance, whether or not the key labels parse, because
 * reconcile must be able to clean up a damaged container of its own, never anyone else's.
 */
function isOwnManaged(labels: Labels, instance: string): boolean {
  return labels[LABEL.managed] === "true" && labels[LABEL.instance] === instance;
}

/**
 * The one real `WorkspaceRuntime` adapter: converges Docker objects to the state a request asks for (design
 * 6.1); its `implements` clause is the conformance check against the port.
 */
export class DockerRuntime implements WorkspaceRuntime, TranscriptSource {
  readonly #engine: DockerEngine;
  readonly #instance: string;
  readonly #courseRoot: string;
  readonly #limits: WorkspaceLimits;
  readonly #agentApiKey: string | null;
  readonly #now: () => Date;
  /**
   * Keyed by capture helper name: orders every create and removal of a helper by this process (ADR-0013 item 10).
   * Not the workspace lock, which a capture never takes. Its holders make only Docker calls and take no other lock.
   */
  readonly #helperLock = new KeyedMutex();

  constructor(options: DockerRuntimeOptions) {
    this.#engine = options.engine;
    this.#instance = options.instance;
    this.#courseRoot = options.courseRoot;
    this.#limits = options.limits;
    this.#agentApiKey = options.agentApiKey;
    this.#now = options.now ?? (() => new Date());
  }

  /** The dispatcher of design 6.1's table; the caller holds the key lock. */
  async ensureRunning(spec: WorkspaceSpec): Promise<EnsureResult> {
    const input = this.#specInput(spec);
    const existing = await this.#engine.inspectContainer(input.names.container);
    if (existing === null) {
      await ensureVolume(this.#engine, this.#instance, spec.key);
      await checkImage(this.#engine, spec.image);
      const created = await createOrAdoptContainer(this.#engine, input);
      return this.#startNeverStarted(created, spec.image, spec, input);
    }
    if (!labelsMatchKey(existing.Config.Labels, this.#instance, spec.key, "container")) {
      throw new WorkspaceIdentityMismatchError(input.names.container);
    }
    if (existing.State.Running) {
      // No start was made, so none is reported: a container adopted at boot or started by someone else must stay
      // unrecorded.
      return this.#result(spec, "running", existing.Id, existing.Config.Image, null);
    }
    // ADR-0002 item 5 as amended by #92: only a container that is not running gets here.
    const imageId = await checkImage(this.#engine, spec.image);
    const reason = recreateReason(existing, containerSpecDigest(input), imageId);
    if (reason !== null) {
      const created = await this.#replaceContainer(existing.Id, spec.key, input);
      const result = await this.#startNeverStarted(created, spec.image, spec, input);
      return { ...result, recreated: reason };
    }
    if (existing.State.StartedAt === NEVER_STARTED_AT) {
      return this.#startNeverStarted(existing.Id, existing.Config.Image, spec, input);
    }
    // A container that has started before is never copied into again: the learner's files are in it.
    const { running, start } = await this.#start(existing.Id, spec, input);
    const image = running === existing.Id ? existing.Config.Image : spec.image;
    return this.#result(spec, "started", running, image, start);
  }

  /**
   * One state from two objects (design 6.2): `null` when neither exists, `stopped` without an image when only
   * the volume does. Either object under our name with labels of another key is a mismatch.
   */
  async inspect(key: WorkspaceKey): Promise<WorkspaceInfo | null> {
    const { container, volume } = await this.#checkedObjects(key);
    if (container === null) return volume === null ? null : this.#view(key, null);
    return this.#view(key, container);
  }

  /**
   * Reads through a capture helper (ADR-0013 item 10), so no call on the workspace's container waits for the read.
   * The helper lock is held until Docker has begun to send the archive: no remover can take the helper between its
   * create and the read. A 404 of the read is `no-projects`; that answer and a failed read remove the helper here.
   */
  async openProjectsArchive(key: WorkspaceKey): Promise<ProjectsArchive> {
    const helperName = this.#helperName(key);
    return this.#helperLock.run(helperName, () => this.#openLocked(key, helperName));
  }

  async #openLocked(key: WorkspaceKey, helperName: string): Promise<ProjectsArchive> {
    const { names, container, volume } = await this.#checkedObjects(key);
    if (container === null) {
      if (volume === null) throw new WorkspaceNotFoundError(workspaceId(this.#instance, key));
      return { kind: "no-container" };
    }
    const leftover = await this.#checkedHelper(key, helperName);
    if (leftover !== null) await this.#removeHelper(leftover.Id);
    const helperId = await this.#engine.createContainer(
      helperName,
      buildCaptureHelperSpec({
        image: container.Image,
        instance: this.#instance,
        key,
        names,
        limits: this.#limits,
      }),
    );
    let archive: WatchedArchive | null;
    try {
      archive = await this.#engine.getArchive(helperId, PROJECTS_PATH);
    } catch (error: unknown) {
      // The read's error is the answer; a helper whose removal fails here is left to the collectors.
      await Promise.allSettled([this.#removeHelper(helperId)]);
      throw error;
    }
    if (archive === null) {
      await this.#removeHelper(helperId);
      return { kind: "no-projects" };
    }
    return {
      kind: "archive",
      stream: archive.stream,
      error: archive.error,
      close: () => this.#helperLock.run(helperName, () => this.#removeHelper(helperId)),
    };
  }

  async inspectStart(key: WorkspaceKey): Promise<InspectedStart | null> {
    const name = workspaceNames(this.#instance, workspaceId(this.#instance, key)).container;
    const container = await this.#engine.inspectContainer(name);
    if (container === null) return null;
    if (!labelsMatchKey(container.Config.Labels, this.#instance, key, "container")) {
      throw new WorkspaceIdentityMismatchError(name);
    }
    return {
      start: { containerId: container.Id, startedAt: container.State.StartedAt },
      isRunning: container.State.Running,
    };
  }

  /**
   * Stops by the inspected Id (304 is success); a volume alone is already stopped (design 6.2). Forgetting the
   * idle entry is the manager's part.
   */
  async stop(key: WorkspaceKey, signal?: AbortSignal): Promise<WorkspaceInfo> {
    const { container, volume } = await this.#checkedObjects(key, signal);
    if (container === null) {
      if (volume === null) throw new WorkspaceNotFoundError(workspaceId(this.#instance, key));
      return this.#view(key, null);
    }
    await this.#engine.stopContainer(container.Id, STOP_TIMEOUT_SECONDS, signal);
    return this.#view(key, await this.#engine.inspectContainer(container.Id, signal));
  }

  /**
   * The container, the volume and the capture helper are all checked before any is removed, so a foreign object never
   * costs the learner the others. The helper inspect waits while a capture's read streams, so nothing is removed
   * before that read ended. The helper goes before the volume, which it holds. A 404 on any remove means a concurrent
   * remove got there first; nothing existing is success.
   */
  async remove(key: WorkspaceKey): Promise<void> {
    const helperName = this.#helperName(key);
    await this.#helperLock.run(helperName, () => this.#removeLocked(key, helperName));
  }

  async #removeLocked(key: WorkspaceKey, helperName: string): Promise<void> {
    const { names, container, volume } = await this.#checkedObjects(key);
    const helper = await this.#checkedHelper(key, helperName);
    if (container !== null) {
      await ignoreNotFound(this.#engine.removeContainer(container.Id, { force: true }));
    }
    if (helper !== null) await this.#removeHelper(helper.Id);
    if (volume === null) return;
    try {
      await ignoreNotFound(this.#engine.removeVolume(names.volume));
    } catch (error: unknown) {
      if (error instanceof DockerApiError && error.statusCode === CONFLICT) {
        throw new WorkspaceBusyError(workspaceId(this.#instance, key));
      }
      throw error;
    }
  }

  /** Container and volume under the key's names; either with labels of another key is a mismatch (5.1). */
  async #checkedObjects(
    key: WorkspaceKey,
    signal?: AbortSignal,
  ): Promise<{
    names: WorkspaceNames;
    container: ContainerInspect | null;
    volume: VolumeInspect | null;
  }> {
    const names = workspaceNames(this.#instance, workspaceId(this.#instance, key));
    const container = await this.#engine.inspectContainer(names.container, signal);
    if (
      container !== null &&
      !labelsMatchKey(container.Config.Labels, this.#instance, key, "container")
    ) {
      throw new WorkspaceIdentityMismatchError(names.container);
    }
    const volume = await this.#engine.inspectVolume(names.volume, signal);
    if (volume !== null && !labelsMatchKey(volume.Labels, this.#instance, key, "volume")) {
      throw new WorkspaceIdentityMismatchError(names.volume);
    }
    return { names, container, volume };
  }

  #helperName(key: WorkspaceKey): string {
    return captureHelperName(
      workspaceNames(this.#instance, workspaceId(this.#instance, key)).container,
    );
  }

  /** The container under the key's helper name, `null` when none; one without the key's helper labels is a mismatch. */
  async #checkedHelper(key: WorkspaceKey, helperName: string): Promise<ContainerInspect | null> {
    const helper = await this.#engine.inspectContainer(helperName);
    if (helper === null) return null;
    const expected = captureHelperLabels(this.#instance, key);
    const isKeysHelper = Object.entries(expected).every(
      ([label, value]) => helper.Config.Labels[label] === value,
    );
    if (!isKeysHelper) throw new WorkspaceIdentityMismatchError(helperName);
    return helper;
  }

  /**
   * By Id, forced (a helper is never meant to run) and with `v`, which takes the anonymous volumes Docker made for
   * the image's `VOLUME` paths and never a named one. A 404 counts as done.
   */
  async #removeHelper(helperId: string): Promise<void> {
    await ignoreNotFound(this.#engine.removeContainer(helperId, { force: true, v: true }));
  }

  #view(key: WorkspaceKey, container: ContainerInspect | null): WorkspaceInfo {
    return {
      id: workspaceId(this.#instance, key),
      key,
      state: container?.State.Running === true ? "running" : "stopped",
      containerId: container?.Id ?? null,
      image: container?.Config.Image ?? null,
      exit: container === null ? null : exitOf(container),
    };
  }

  /** Every managed container of this instance, stopped ones included; reconcile parses their labels. */
  async listManaged(signal?: AbortSignal): Promise<ManagedContainer[]> {
    const containers = await this.#engine.listContainers(listFilter(this.#instance), signal);
    return containers.map((container) => ({
      containerId: container.Id,
      name: (container.Names[0] ?? "").replace(/^\//, ""),
      labels: container.Labels,
      state: container.State,
    }));
  }

  async listManagedVolumes(signal?: AbortSignal): Promise<ManagedVolume[]> {
    const volumes = await this.#engine.listVolumes(listFilter(this.#instance, "volume"), signal);
    return volumes.map((volume) => ({ name: volume.Name, labels: volume.Labels }));
  }

  /** GC primitive: stops a running container of this instance by Id, after a fresh inspect (design 5.1). */
  async stopContainer(containerId: string, signal?: AbortSignal): Promise<GcResult> {
    const current = await this.#gcInspect(containerId, signal);
    if (current === null) return "gone";
    if (!current.State.Running) return "state-changed";
    try {
      await this.#engine.stopContainer(current.Id, STOP_TIMEOUT_SECONDS, signal);
    } catch (error: unknown) {
      if (error instanceof DockerApiError && error.statusCode === NOT_FOUND) return "gone";
      throw error;
    }
    return "done";
  }

  /**
   * GC primitive: removes a container of this instance that is not running. Never forced, so a container that
   * started after the inspect makes Docker answer 409, which is also `state-changed`.
   */
  async removeContainer(containerId: string, signal?: AbortSignal): Promise<GcResult> {
    const current = await this.#gcInspect(containerId, signal);
    if (current === null) return "gone";
    if (current.State.Running) return "state-changed";
    try {
      await this.#engine.removeContainer(current.Id, { force: false }, signal);
    } catch (error: unknown) {
      if (!(error instanceof DockerApiError)) throw error;
      if (error.statusCode === NOT_FOUND) return "gone";
      if (error.statusCode === CONFLICT) return "state-changed";
      throw error;
    }
    return "done";
  }

  /**
   * GC primitive (ADR-0013 item 10). The inspect runs outside the helper lock; the removal under
   * it, so it never falls between a capture's create and the start of its read. Sent during a read, Docker answers
   * it only when the read has ended, without cutting it.
   */
  async removeCaptureHelper(containerId: string, signal?: AbortSignal): Promise<GcResult> {
    const current = await this.#gcInspect(containerId, signal);
    if (current === null) return "gone";
    const name = current.Name.replace(/^\//, "");
    if (!isCaptureHelper(name, current.Config.Labels, this.#instance)) {
      throw new WorkspaceIdentityMismatchError(containerId);
    }
    return this.#helperLock.run(name, async (): Promise<GcResult> => {
      try {
        await this.#engine.removeContainer(current.Id, { force: true, v: true }, signal);
      } catch (error: unknown) {
        if (!(error instanceof DockerApiError)) throw error;
        if (error.statusCode === NOT_FOUND) return "gone";
        if (error.statusCode === CONFLICT) return "state-changed";
        throw error;
      }
      return "done";
    });
  }

  /**
   * A fresh inspect by key with the label check, then exec create and start by the inspected Id: a name alone
   * never decides which container a shell runs in. A container that is not running answers 409 at the create.
   */
  async openShell(key: WorkspaceKey, spec: ShellSpec): Promise<ShellHandle> {
    const { container } = await this.#checkedObjects(key);
    if (container === null) throw new WorkspaceNotFoundError(workspaceId(this.#instance, key));
    const tag = randomBytes(SHELL_TAG_BYTES).toString("hex");
    const execId = await this.#engine.createExec(
      container.Id,
      execCreateBody(spec.shell, tag, this.#agentApiKey),
    );
    const stream = await this.#engine.startExec(execId);
    const engine = this.#engine;
    return {
      tag,
      stream,
      resize: (cols, rows) => engine.resizeExec(execId, cols, rows),
      exitCode: async () => {
        const exec = await engine.inspectExec(execId);
        return exec.Running ? null : exec.ExitCode;
      },
      // By the Id inspected and label-checked above, never by name: a container re-created under the same name
      // meanwhile answers 404 instead of receiving the kill (ADR-0002, a name alone never decides).
      terminate: async () => {
        const killId = await engine.createExec(container.Id, killExecCreateBody(tag));
        await engine.startDetachedExec(killId);
      },
    };
  }

  /**
   * The label-checked inspect by key, then the sweep exec by the inspected Id, like `openShell`. A missing or stopped
   * container has no pid file left: `/tmp` is a tmpfs that goes with the container's run.
   */
  async sweepShells(
    key: WorkspaceKey,
    liveTags: readonly string[],
    signal?: AbortSignal,
  ): Promise<ShellSweepResult> {
    const { container } = await this.#checkedObjects(key, signal);
    if (container === null || !container.State.Running) return { kind: "container-not-running" };
    return runShellSweep(this.#engine, container.Id, liveTags, undefined, signal);
  }

  /**
   * The label-checked inspect, the slot's scratch dirs, then the check exec's create and attached start, each by the
   * Id inspected here, like `openShell`. Reads the agent key only for an exec that asks for it (`withAgentKey`): a
   * mentor run and a hidden-task run's agent exec.
   */
  async startCheck(spec: CheckStartSpec): Promise<CheckProcess> {
    const uid = checkUid(spec.slot);
    let container: ContainerInspect | null;
    try {
      ({ container } = await this.#checkedObjects(spec.key));
    } catch (error: unknown) {
      const reason =
        error instanceof WorkspaceIdentityMismatchError ? "identity-mismatch" : "inspect";
      throw new CheckNotStartedError("exec-create", reason, error);
    }
    if (container === null) {
      throw new CheckNotStartedError("container-not-running", "container-missing", null);
    }
    if (!container.State.Running) {
      throw new CheckNotStartedError("container-not-running", "container-stopped", null);
    }
    if (!spec.admit({ containerId: container.Id, startedAt: container.State.StartedAt })) {
      throw new CheckNotStartedError("container-not-running", "start-refused", null);
    }
    try {
      await this.#engine.putArchive(
        container.Id,
        WORKSPACE_MOUNT,
        await buildScratchTar(uid, this.#now()),
      );
    } catch (error: unknown) {
      // A container removed or stopped since the inspect answers 404 or 409 here.
      const isGone =
        error instanceof DockerApiError &&
        (error.statusCode === NOT_FOUND || error.statusCode === CONFLICT);
      throw new CheckNotStartedError(
        isGone ? "container-not-running" : "exec-create",
        "archive",
        error,
      );
    }
    let execId: string;
    try {
      const body = spec.withAgentKey
        ? mentorExecCreateBody(uid, spec.run, this.#agentApiKey)
        : checkExecCreateBody(uid, spec.run);
      execId = await this.#engine.createExec(container.Id, body);
    } catch (error: unknown) {
      throw new CheckNotStartedError(stageOfExecCreateFailure(error), "exec-create", error);
    }
    let socket: Duplex;
    spec.beforeExecStart?.();
    try {
      socket = await this.#engine.startAttachedExec(execId);
    } catch (error: unknown) {
      throw new CheckNotStartedError("exec-start", "exec-start", error);
    }
    return openCheckProcess({
      engine: this.#engine,
      execId,
      socket,
      checksTar: spec.checksTar,
      containerId: container.Id,
      uid,
    });
  }

  /** `null` when the container is gone; a container failing the GC predicate is refused by its Id. */
  async #gcInspect(containerId: string, signal?: AbortSignal): Promise<ContainerInspect | null> {
    const current = await this.#engine.inspectContainer(containerId, signal);
    if (current === null) return null;
    if (!isOwnManaged(current.Config.Labels, this.#instance)) {
      throw new WorkspaceIdentityMismatchError(containerId);
    }
    return current;
  }

  #specInput(spec: WorkspaceSpec): ContainerSpecInput {
    const names = workspaceNames(this.#instance, workspaceId(this.#instance, spec.key));
    return {
      image: spec.image,
      instance: this.#instance,
      key: spec.key,
      names,
      limits: this.#limits,
    };
  }

  /**
   * The marker, the last tar entry, is what tells a complete copy from a crash during one (6.1 (b)-(d)).
   * `image` is what `containerId` was created from; a re-create in `#start` uses the spec's image instead.
   */
  async #startNeverStarted(
    containerId: string,
    image: string,
    spec: WorkspaceSpec,
    input: ContainerSpecInput,
  ): Promise<EnsureResult> {
    const copied = await this.#copyStarterUnlessMarked(containerId, spec);
    const { running, start } = await this.#start(containerId, spec, input);
    const runningImage = running === containerId ? image : spec.image;
    return this.#result(spec, copied ? "created" : "started", running, runningImage, start);
  }

  /** Copies the starter (overwriting a partial copy) when the marker is absent; returns whether it copied. */
  async #copyStarterUnlessMarked(containerId: string, spec: WorkspaceSpec): Promise<boolean> {
    if (await this.#engine.pathExists(containerId, STARTER_MARKER)) return false;
    const { lessonDir, relPath } = spec.starter;
    const items = await loadStarter(this.#courseRoot, lessonDir, relPath);
    const tar = await buildStarterTar(items, this.#now());
    await this.#engine.putArchive(containerId, WORKSPACE_MOUNT, tar);
    return true;
  }

  /**
   * Starts the container and returns the Id that runs and the start it made. A start 404 on a container just inspected means its
   * network is gone (pruned by hand): the container is replaced by `#replaceContainer`, which ensures the volume
   * and the network. One retry; a second failure reaches the caller.
   */
  async #start(
    containerId: string,
    spec: WorkspaceSpec,
    input: ContainerSpecInput,
  ): Promise<{ running: string; start: ContainerStart | null }> {
    let isStarted = false;
    try {
      await this.#engine.startContainer(containerId);
      isStarted = true;
    } catch (error: unknown) {
      if (!(error instanceof DockerApiError && error.statusCode === NOT_FOUND)) throw error;
    }
    if (isStarted) return { running: containerId, start: await this.#startMade(containerId) };
    const recreated = await this.#replaceContainer(containerId, spec.key, input);
    await this.#copyStarterUnlessMarked(recreated, spec);
    await this.#engine.startContainer(recreated);
    return { running: recreated, start: await this.#startMade(recreated) };
  }

  async #startMade(containerId: string): Promise<ContainerStart | null> {
    // The record needs this start's StartedAt; the inspect before the start shows the previous one.
    const started = await this.#engine.inspectContainer(containerId);
    if (started === null) return null;
    return { containerId: started.Id, startedAt: started.State.StartedAt };
  }

  /** The volume first: the create mounts it by name, and Docker would make an absent one without our labels (ADR-0010 item 8 as amended by #181). */
  async #replaceContainer(
    containerId: string,
    key: WorkspaceKey,
    input: ContainerSpecInput,
  ): Promise<string> {
    await ensureVolume(this.#engine, this.#instance, key);
    await this.#removeChecked(containerId, key, input.names.container);
    return createOrAdoptContainer(this.#engine, input);
  }

  async #removeChecked(containerId: string, key: WorkspaceKey, name: string): Promise<void> {
    const current = await this.#engine.inspectContainer(containerId);
    if (current === null) return;
    if (!labelsMatchKey(current.Config.Labels, this.#instance, key, "container")) {
      throw new WorkspaceIdentityMismatchError(name);
    }
    await this.#engine.removeContainer(current.Id, { force: false });
  }

  /** `image` is what the running container was created from, which for an older container may not be the spec's. */
  #result(
    spec: WorkspaceSpec,
    outcome: EnsureOutcome,
    containerId: string,
    image: string,
    start: ContainerStart | null,
  ): EnsureResult {
    return {
      outcome,
      workspace: {
        id: workspaceId(this.#instance, spec.key),
        key: spec.key,
        state: "running",
        containerId,
        image,
        exit: null,
      },
      recreated: null,
      start,
    };
  }
}
