import type {
  CheckProcess,
  CheckStartSpec,
  CleanupResult,
  ExitStatus,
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

export interface PendingStart {
  spec: CheckStartSpec;
  resolve: (process: CheckProcess) => void;
  reject: (error: unknown) => void;
  /** Calls the spec's `beforeExecStart`, as the runtime does right before the attached start. */
  sendExecStart: () => void;
}

export interface ScriptedStartCheck {
  startCheck: (spec: CheckStartSpec) => Promise<CheckProcess>;
  /** Every call, in order, each still pending until the test settles it. */
  calls: PendingStart[];
}

export function scriptedStartCheck(): ScriptedStartCheck {
  const calls: PendingStart[] = [];
  return {
    calls,
    startCheck: (spec) => {
      const answer = deferred<CheckProcess>();
      calls.push({
        spec,
        resolve: answer.resolve,
        reject: answer.reject,
        sendExecStart: () => spec.beforeExecStart?.(),
      });
      return answer.promise;
    },
  };
}
