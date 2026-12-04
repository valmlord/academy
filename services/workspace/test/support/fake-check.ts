import { CheckNotStartedError } from "../../src/errors.js";
import type { WorkspaceKey } from "../../src/identity.js";
import type {
  CheckProcess,
  CheckStartSpec,
  CleanupResult,
  ContainerStart,
  ExitStatus,
  InspectedStart,
  SetupOutcome,
  StreamEnd,
  TerminateOptions,
} from "../../src/runtime.js";

// A scripted `startCheck` and `CheckProcess` for the check runner's tests: every answer is a deferred the test
// settles, so each await state of a run can be held, closed in and then released.

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export function deferred<T = void>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** One real macrotask: every await of the runner is an in-process promise, so this drains them all. */
export async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

export interface FakeCheckProcess extends CheckProcess {
  readonly setupAnswer: Deferred<SetupOutcome>;
  readonly endedAnswer: Deferred<StreamEnd>;
  /** One deferred per `exitStatus()` call, in call order. */
  readonly exitStatusCalls: Deferred<ExitStatus>[];
  /** One deferred per `isContainerRunning()` call, in call order. */
  readonly runningCalls: Deferred<boolean>[];
  readonly terminateCalls: TerminateOptions[];
  readonly terminateAnswer: Deferred<CleanupResult>;
  stdoutText: { text: string; truncated: boolean };
}

export function fakeCheckProcess(): FakeCheckProcess {
  const setupAnswer = deferred<SetupOutcome>();
  const endedAnswer = deferred<StreamEnd>();
  const terminateAnswer = deferred<CleanupResult>();
  const fake: FakeCheckProcess = {
    setupAnswer,
    endedAnswer,
    exitStatusCalls: [],
    runningCalls: [],
    terminateCalls: [],
    terminateAnswer,
    stdoutText: { text: "", truncated: false },
    setup: setupAnswer.promise,
    ended: endedAnswer.promise,
    stdout: () => fake.stdoutText,
    exitStatus: () => {
      const answer = deferred<ExitStatus>();
      fake.exitStatusCalls.push(answer);
      return answer.promise;
    },
    isContainerRunning: () => {
      const answer = deferred<boolean>();
      fake.runningCalls.push(answer);
      return answer.promise;
    },
    terminate: (options) => {
      fake.terminateCalls.push(options);
      return terminateAnswer.promise;
    },
  };
  return fake;
}

/** The start every scripted call inspects unless `startOf` says otherwise. */
export const SCRIPTED_START: ContainerStart = {
  containerId: "scripted-container",
  startedAt: "scripted-start",
};

export interface PendingStart {
  spec: CheckStartSpec;
  resolve: (process: CheckProcess) => void;
  reject: (error: unknown) => void;
  /** Calls the spec's `beforeExecStart`, as the runtime does right before the attached start. */
  sendExecStart: () => void;
  /** With `admitWhen: "test"`, asks the spec's `admit` now; a refusal rejects the call `start-refused`. */
  admit: () => void;
}

export interface ScriptedStartCheck {
  startCheck: (spec: CheckStartSpec) => Promise<CheckProcess>;
  /** Every call, in order; an admitted one stays pending until the test settles it. */
  calls: PendingStart[];
}

export interface ScriptedStartOptions {
  /** What the call's container inspect finds, `null` for no container; SCRIPTED_START running by default. */
  startOf?: (key: WorkspaceKey) => InspectedStart | null;
  /** When the spec's `admit` runs: inside the call, as the runtime does, or once the test asks. */
  admitWhen?: "call" | "test";
}

/**
 * Mimics startCheck up to the admit: a missing container rejects `container-missing`, a stopped one
 * `container-stopped`, and a running one is admitted or refused.
 */
export function scriptedStartCheck(options: ScriptedStartOptions = {}): ScriptedStartCheck {
  const startOf =
    options.startOf ?? ((): InspectedStart => ({ start: SCRIPTED_START, isRunning: true }));
  const admitWhen = options.admitWhen ?? "call";
  const calls: PendingStart[] = [];
  return {
    calls,
    startCheck: (spec) => {
      const answer = deferred<CheckProcess>();
      const inspected = startOf(spec.key);
      const admit = (): void => {
        if (inspected === null || spec.admit(inspected.start)) return;
        answer.reject(new CheckNotStartedError("container-not-running", "start-refused", null));
      };
      calls.push({
        spec,
        resolve: answer.resolve,
        reject: answer.reject,
        sendExecStart: () => spec.beforeExecStart?.(),
        admit,
      });
      if (inspected === null) {
        answer.reject(new CheckNotStartedError("container-not-running", "container-missing", null));
      } else if (!inspected.isRunning) {
        answer.reject(new CheckNotStartedError("container-not-running", "container-stopped", null));
      } else if (admitWhen === "call") {
        admit();
      }
      return answer.promise;
    },
  };
}
