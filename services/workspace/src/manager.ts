import type { SlotTrust, TrustStopReason } from "./checks/runner.js";
import type { CourseLessons } from "./course/lessons.js";
import {
  DockerUnavailableError,
  LessonHasNoWorkspaceError,
  LessonNotFoundError,
  OperationAbortedError,
  throwIfAborted,
  WorkspaceNotFoundError,
  WorkspaceNotRunningError,
} from "./errors.js";
import { type WorkspaceKey, workspaceId, workspaceNames } from "./identity.js";
import type { IdleTracker, IdleWindow } from "./idle.js";
import type { KeyedMutex } from "./lock.js";
import { errorKind } from "./log-fields.js";
import type {
  ContainerStart,
  EnsureOutcome,
  InspectedStart,
  WorkspaceInfo,
  WorkspaceRuntime,
} from "./runtime.js";
import { isSameStart, StartRecords, type StartTrust } from "./start-records.js";

// The lifecycle rules above the runtime (design 4.8, 6.3, 6.4): one lock per workspace, the lesson lookup that only
// an ensure needs, the idle timers, and the start records of check slot trust (ADR-0010 item 14). Docker stays behind
// `WorkspaceRuntime`.

/** A workspace as the API shows it: the runtime's view plus the idle window of a running one. */
export interface WorkspaceView extends WorkspaceInfo {
  idle: IdleWindow | null;
}

export interface EnsureView {
  outcome: EnsureOutcome;
  workspace: WorkspaceView;
}

/** The two levels the manager logs at; pino's logger satisfies it. */
export interface ServiceLog {
  info(message: string): void;
  warn(message: string): void;
}

/**
 * What a stop tells its listeners (design 3.2.1 rows 22 and 23): told before the runtime call, so the terminal
 * registry reads the exec end that follows as the environment stopping, and told again if that call throws.
 */
export interface StopHooks {
  onStopping(id: string): void;
  onStopRejected(id: string): void;
}

const NO_STOP_HOOKS: StopHooks = { onStopping: () => undefined, onStopRejected: () => undefined };

/**
 * A throw from the getter or from a hook does not leave the fan-out, so it cannot reject the stop. A getter,
 * because in the service the hooks are built after the manager.
 */
export function fanOutStopHooks(hooks: () => readonly StopHooks[], log: ServiceLog): StopHooks {
  const tell = (method: keyof StopHooks, id: string): void => {
    let listeners: readonly StopHooks[];
    try {
      listeners = hooks();
    } catch (error: unknown) {
      log.warn(`stop hook failed: ${method}: ${id}: hooks: ${errorKind(error)}`);
      return;
    }
    for (const [index, hook] of listeners.entries()) {
      try {
        hook[method](id);
      } catch (error: unknown) {
        log.warn(`stop hook failed: ${method}: ${id}: hook ${index}: ${errorKind(error)}`);
      }
    }
  };
  return {
    onStopping: (id) => tell("onStopping", id),
    onStopRejected: (id) => tell("onStopRejected", id),
  };
}

export interface ManagerOptions {
  runtime: WorkspaceRuntime;
  /**
   * The one course of the id, or `null` for no such course; only an ensure
   * calls it, so a lesson that left its course stays stoppable.
   */
  readCourse: (courseId: string) => Promise<CourseLessons | null>;
  instance: string;
  /** `WORKSPACE_IMAGE`: replaces every lesson's image when set. */
  imageOverride: string | null;
  tracker: IdleTracker;
  mutex: KeyedMutex;
  log: ServiceLog;
  /** The clock of the idle sweep; the same one the tracker uses. */
  now: () => number;
  /** In the service, `fanOutStopHooks` over the terminal registry (#32) and the check runner (#272). */
  stopHooks?: StopHooks;
}

export class WorkspaceManager implements SlotTrust {
  readonly #options: ManagerOptions;
  readonly #records = new StartRecords();

  constructor(options: ManagerOptions) {
    this.#options = options;
  }

  /** The lock key of design 4.2: the container name, also for keys whose objects do not exist yet. */
  lockKey(key: WorkspaceKey): string {
    const { instance } = this.#options;
    return workspaceNames(instance, workspaceId(instance, key)).container;
  }

  /**
   * The lock is taken before the course read, so a stop or delete that arrives later on the same key waits
   * for this ensure instead of overtaking it during the read (ADR-0010 item 8).
   */
  async ensure(key: WorkspaceKey): Promise<EnsureView> {
    const { runtime, readCourse, imageOverride, tracker, mutex, log } = this.#options;
    return mutex.run(this.lockKey(key), async () => {
      const course = await readCourse(key.courseId);
      if (course === null) throw new LessonNotFoundError(key.courseId, key.lessonId);
      const lesson = course.lesson(key.courseId, key.lessonId);
      if (lesson.workspace === null) {
        throw new LessonHasNoWorkspaceError(key.courseId, key.lessonId);
      }
      const { image, starter } = lesson.workspace;
      const result = await runtime.ensureRunning({
        key,
        image: imageOverride ?? image,
        starter: { lessonDir: lesson.lessonDir, relPath: starter },
      });
      if (result.recreated !== null) {
        log.info(`workspace re-created: ${result.workspace.id} (${result.recreated})`);
      }
      if (result.start !== null) this.#records.record(result.workspace.id, result.start);
      tracker.touch(result.workspace.id, key);
      return { outcome: result.outcome, workspace: this.#view(result.workspace) };
    });
  }

  /** Without the lock (design 6.3): a read never waits behind a slow ensure. */
  async get(key: WorkspaceKey): Promise<WorkspaceView> {
    const info = await this.#options.runtime.inspect(key);
    if (info === null) throw new WorkspaceNotFoundError(workspaceId(this.#options.instance, key));
    return this.#view(info);
  }

  async stop(key: WorkspaceKey): Promise<WorkspaceView> {
    const { runtime, tracker, mutex, instance } = this.#options;
    return mutex.run(this.lockKey(key), async () => {
      const info = await this.#stopping(workspaceId(instance, key), () => runtime.stop(key));
      tracker.forget(info.id);
      return this.#view(info);
    });
  }

  async remove(key: WorkspaceKey): Promise<void> {
    const { runtime, tracker, mutex, instance } = this.#options;
    await mutex.run(this.lockKey(key), async () => {
      const id = workspaceId(instance, key);
      // Dropped before the call, so a failed remove drops it too: a missing record only makes the next check refuse
      // and stop once, and a kept one would outlive its workspace in memory.
      this.#records.drop(id);
      await this.#stopping(id, () => runtime.remove(key));
      tracker.forget(id);
    });
  }

  judgeStart(key: WorkspaceKey, start: ContainerStart): StartTrust {
    return this.#records.judge(workspaceId(this.#options.instance, key), start);
  }

  /**
   * For a task that already holds the key's lock: `KeyedMutex` is not reentrant, so taking it here would wait for the
   * caller forever.
   */
  async stopUntrustedInHold(key: WorkspaceKey, reason: TrustStopReason): Promise<void> {
    await this.#trustStop(key, reason);
  }

  markUntrusted(key: WorkspaceKey, start: ContainerStart): void {
    this.#records.markUntrusted(workspaceId(this.#options.instance, key), start);
  }

  /**
   * The record is compared before any engine call, because a restart by this process is the common reason to skip
   * and costs no engine call to see; the inspect then catches a start by anyone else and a container that has
   * stopped or is gone.
   */
  async stopIfStill(
    key: WorkspaceKey,
    start: ContainerStart,
    reason: TrustStopReason,
  ): Promise<void> {
    const { runtime, mutex, log, instance } = this.#options;
    const id = workspaceId(instance, key);
    const line = `slot-trust stop: ${id} (${reason}):`;
    await mutex.run(this.lockKey(key), async () => {
      const recorded = this.#records.startOf(id);
      if (recorded === null || !isSameStart(recorded, start)) {
        log.info(`${line} skipped: start-changed`);
        return;
      }
      let current: InspectedStart | null;
      try {
        current = await runtime.inspectStart(key);
      } catch (error: unknown) {
        log.warn(`${line} failed: ${errorKind(error)}`);
        return;
      }
      if (current === null) {
        log.info(`${line} skipped: not-running`);
        return;
      }
      if (!isSameStart(current.start, start)) {
        log.info(`${line} skipped: start-changed`);
        return;
      }
      if (!current.isRunning) {
        log.info(`${line} skipped: not-running`);
        return;
      }
      await this.#trustStop(key, reason);
    });
  }

  /**
   * `POST W/activity`: moves the idle window (a running check moves it itself through `touchFromCheck`, terminal
   * traffic through `touchFromTerminal`). No Docker call: the tracker knows every workspace this process
   * started or adopted, and an untracked one is not running as far as idle stop is concerned.
   */
  activity(key: WorkspaceKey): void {
    const { tracker, instance } = this.#options;
    const id = workspaceId(instance, key);
    if (!tracker.isTracked(id)) throw new WorkspaceNotRunningError(id);
    tracker.touch(id, key);
  }

  /**
   * Terminal activity (design 3.4, ADR-0010 item 9 amended): input, resize, and output while a browser is
   * attached. A workspace the tracker does not know (after a restart, before reconcile adopts it) is ignored.
   */
  touchFromTerminal(key: WorkspaceKey): void {
    this.#touchIfTracked(key);
  }

  /**
   * A running check's activity. Ignored for an untracked workspace for the reason of `touchFromTerminal`, where
   * `activity` would throw 409 into a check that is already running.
   */
  touchFromCheck(key: WorkspaceKey): void {
    this.#touchIfTracked(key);
  }

  #touchIfTracked(key: WorkspaceKey): void {
    const { tracker, instance } = this.#options;
    const id = workspaceId(instance, key);
    if (tracker.isTracked(id)) tracker.touch(id, key);
  }

  /**
   * Stops every workspace whose idle time is up (design 6.4). Each is re-checked after its lock is taken,
   * because activity may have moved its window while the sweep waited behind an ensure. After `signal` aborted
   * (#481) it stops no further workspace and ends with one info line.
   */
  async sweepIdle(signal?: AbortSignal): Promise<void> {
    try {
      await this.#sweepIdle(signal);
    } catch (error: unknown) {
      if (!(error instanceof OperationAbortedError)) throw error;
      this.#options.log.info(`idle sweep: ${error.message}`);
    }
  }

  async #sweepIdle(signal: AbortSignal | undefined): Promise<void> {
    const { tracker, now } = this.#options;
    for (const due of tracker.due(now())) {
      await this.#options.mutex.run(this.lockKey(due.key), async () => {
        throwIfAborted(signal, "lock", due.id);
        const window = tracker.idleOf(due.id);
        if (window === null || now() < window.stopAt) return;
        await this.#idleStop(due.id, due.key, signal);
      });
    }
  }

  /**
   * A failure is logged and the sweep goes on; only Docker being unavailable keeps the entry for a retry. An abort
   * (#481) ends the sweep and keeps the entry.
   */
  async #idleStop(id: string, key: WorkspaceKey, signal: AbortSignal | undefined): Promise<void> {
    const { runtime, tracker, log } = this.#options;
    try {
      await this.#stopping(id, () => runtime.stop(key, signal));
      log.info(`idle stop: ${id}`);
    } catch (error: unknown) {
      if (error instanceof OperationAbortedError) {
        throw new OperationAbortedError(error.operation, id, { cause: error });
      }
      log.warn(`idle stop failed: ${id}: ${errorKind(error)}`);
      if (error instanceof DockerUnavailableError) return;
    }
    tracker.forget(id);
  }

  async #trustStop(key: WorkspaceKey, reason: TrustStopReason): Promise<void> {
    const { runtime, tracker, log, instance } = this.#options;
    const id = workspaceId(instance, key);
    try {
      await this.#stopping(id, () => runtime.stop(key));
      tracker.forget(id);
      log.info(`slot-trust stop: ${id} (${reason}): stopped`);
    } catch (error: unknown) {
      log.warn(`slot-trust stop: ${id} (${reason}): failed: ${errorKind(error)}`);
    }
  }

  /** A runtime call that stops the workspace's container. */
  async #stopping<T>(id: string, stopCall: () => Promise<T>): Promise<T> {
    const hooks = this.#options.stopHooks ?? NO_STOP_HOOKS;
    hooks.onStopping(id);
    try {
      return await stopCall();
    } catch (error: unknown) {
      hooks.onStopRejected(id);
      throw error;
    }
  }

  #view(info: WorkspaceInfo): WorkspaceView {
    const idle = info.state === "running" ? this.#options.tracker.idleOf(info.id) : null;
    return { ...info, idle };
  }
}
