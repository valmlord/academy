import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CheckLine,
  CheckLogLevel,
  CheckPhase,
  CheckRunLog,
} from "../../../src/checks/lines.js";
import {
  type CheckFollowUp,
  type CheckLineSink,
  CheckRunFailedError,
  CheckRunner,
  type CheckRunTarget,
  type ExecOutput,
  type FollowUpStep,
  type SlotTrust,
  type TrustStopReason,
} from "../../../src/checks/runner.js";
import type { CommandCheck } from "../../../src/course/lessons.js";
import { CheckNotStartedError, ChecksRefusedError, DockerApiError } from "../../../src/errors.js";
import { type WorkspaceKey, workspaceId } from "../../../src/identity.js";
import { KeyedMutex } from "../../../src/lock.js";
import type { CleanupResult, ContainerStart, ExitStatus, StreamEnd } from "../../../src/runtime.js";
import type { StartTrust } from "../../../src/start-records.js";
import {
  type Deferred,
  deferred,
  type FakeCheckProcess,
  fakeCheckProcess,
  flush,
  type PendingStart,
  SCRIPTED_START,
  type ScriptedStartCheck,
  type ScriptedStartOptions,
  scriptedStartCheck,
} from "../../support/fake-check.js";

// U-runner: the check runner over a scripted startCheck and CheckProcess, a real KeyedMutex and fake timers.
// `setImmediate` stays real, so `flush()` drains the runner's promise callbacks while the clock stands still.

const INSTANCE = "local";
const KEY: WorkspaceKey = { userId: "user-1", courseId: "course-a", lessonId: "with-workspace" };
const ID = workspaceId(INSTANCE, KEY);
const KEY2: WorkspaceKey = { ...KEY, userId: "user-2" };
const LOCK_KEY = `lock-${ID}`;
const CHECK: CommandCheck = { id: "verify", run: "sh verify.sh", timeoutSec: 120 };
const CHECKS_TAR = Buffer.from("checks tar");
const CLEAN: CleanupResult = { step: "observe", kind: "clean", exitCode: 0, httpStatus: null };
const START_BOUND_MS = 60_000;
const DECIDE_CAP_MS = 5_000;

interface FakeSink extends CheckLineSink {
  lines: CheckLine[];
  ends: number;
  throwOnEnd: boolean;
  throwOnKeepalive: boolean;
  closeByCaller(): void;
}

function fakeSink(): FakeSink {
  const listeners: Array<() => void> = [];
  const sink: FakeSink = {
    lines: [],
    ends: 0,
    throwOnEnd: false,
    throwOnKeepalive: false,
    write: (line) => {
      if (sink.throwOnEnd && line.t === "end") throw new Error("the sink broke");
      if (sink.throwOnKeepalive && line.t === "keepalive") throw new Error("the sink broke");
      sink.lines.push(line);
    },
    end: () => {
      sink.ends += 1;
    },
    onClose: (listener) => listeners.push(listener),
    closeByCaller: () => {
      for (const listener of listeners) listener();
    },
  };
  return sink;
}

interface Handle {
  done: Promise<void>;
  sink: FakeSink;
}

/** What the runner's state was when it asked the trust port for something. */
interface TrustCall {
  reason: TrustStopReason | null;
  start: ContainerStart | null;
  busy: number[];
  lockSize: number;
  endLogs: number;
}

interface FakeTrust extends SlotTrust {
  /** `<workspace id> <container Id> <StartedAt>` of the starts judged trusted and untrusted; any other is unrecorded. */
  trusted: Set<string>;
  untrusted: Set<string>;
  marks: TrustCall[];
  inHoldStops: TrustCall[];
  /** The stops asked for after a release. */
  stops: TrustCall[];
}

function startEntry(id: string, start: ContainerStart): string {
  return `${id} ${start.containerId} ${start.startedAt}`;
}

interface Harness {
  runner: CheckRunner;
  mutex: KeyedMutex;
  starts: ScriptedStartCheck;
  trust: FakeTrust;
  /** `now` answers each read at once, `hold` queues it in `reads`, an Error rejects it. */
  readAnswer: "now" | "hold" | Error;
  reads: Deferred<Buffer>[];
  readTar: Buffer;
  /** The tar a read answered with `now` gets; `readTar` for every read unless a test sets it. */
  tarOf: (only: string | null, except: string | null) => Buffer;
  /** The arguments of every checks read, in call order. */
  readArgs: Array<{
    lessonDir: string;
    checkId: string;
    only: string | null;
    except: string | null;
  }>;
  touches: number;
  logs: Array<{ level: CheckLogLevel; message: string }>;
  run(check?: CommandCheck, key?: WorkspaceKey, target?: TargetOptions): Handle;
}

/** The target fields a mentor run and a hidden-task run set; a command check's by default. */
type TargetOptions = Pick<CheckRunTarget, "withAgentKey" | "checksOnly" | "followUp">;

const COMMAND_TARGET: TargetOptions = { withAgentKey: false, checksOnly: null, followUp: null };

function harness(startOptions: ScriptedStartOptions = {}): Harness {
  const starts = scriptedStartCheck(startOptions);
  const mutex = new KeyedMutex();
  const callState = (reason: TrustStopReason | null, start: ContainerStart | null): TrustCall => ({
    reason,
    start,
    busy: h.runner.busySlots(ID),
    lockSize: mutex.size,
    endLogs: endLogs(h).length,
  });
  const trust: FakeTrust = {
    trusted: new Set([
      startEntry(ID, SCRIPTED_START),
      startEntry(workspaceId(INSTANCE, KEY2), SCRIPTED_START),
    ]),
    untrusted: new Set(),
    marks: [],
    inHoldStops: [],
    stops: [],
    judgeStart: (key, start): StartTrust => {
      const entry = startEntry(workspaceId(INSTANCE, key), start);
      if (trust.untrusted.has(entry)) return "untrusted";
      return trust.trusted.has(entry) ? "trusted" : "unrecorded";
    },
    markUntrusted: (_key, start) => {
      trust.marks.push(callState(null, start));
    },
    stopUntrustedInHold: async (_key, reason) => {
      trust.inHoldStops.push(callState(reason, null));
    },
    stopIfStill: async (_key, start, reason) => {
      trust.stops.push(callState(reason, start));
    },
  };
  const logs: Harness["logs"] = [];
  const log: CheckRunLog = {
    info: (message) => logs.push({ level: "info", message }),
    warn: (message) => logs.push({ level: "warn", message }),
    error: (message) => logs.push({ level: "error", message }),
  };
  const h: Harness = {
    runner: new CheckRunner({
      startCheck: starts.startCheck,
      mutex,
      lockKey: (key) => `lock-${workspaceId(INSTANCE, key)}`,
      touch: () => {
        h.touches += 1;
      },
      readChecksTar: async (lessonDir, check, only, except) => {
        h.readArgs.push({ lessonDir, checkId: check.id, only, except });
        if (h.readAnswer instanceof Error) throw h.readAnswer;
        if (h.readAnswer === "now") return h.tarOf(only, except);
        const read = deferred<Buffer>();
        h.reads.push(read);
        return read.promise;
      },
      instance: INSTANCE,
      trust,
    }),
    mutex,
    starts,
    trust,
    readAnswer: "now",
    reads: [],
    readTar: CHECKS_TAR,
    tarOf: () => h.readTar,
    readArgs: [],
    touches: 0,
    logs,
    run: (check = CHECK, key = KEY, target = COMMAND_TARGET) => {
      const sink = fakeSink();
      const done = h.runner.run({ key, lessonDir: "lesson", check, ...target }, sink, log);
      return { done, sink };
    },
  };
  return h;
}

function lastStart(h: Harness): PendingStart {
  const start = h.starts.calls.at(-1);
  if (start === undefined) throw new Error("startCheck was not called");
  return start;
}

function endLines(sink: FakeSink): CheckLine[] {
  return sink.lines.filter((line) => line.t === "end");
}

function endLogs(h: Harness): Harness["logs"] {
  return h.logs.filter((entry) => entry.message.includes(": end="));
}

/** Holds the key's lock until the returned function is called. */
function holdLock(h: Harness): () => void {
  const gate = deferred();
  void h.mutex.run(LOCK_KEY, () => gate.promise);
  return () => gate.resolve();
}

async function tick(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await flush();
}

/** A run whose startCheck is in flight. */
async function begin(
  h: Harness,
  check = CHECK,
  key = KEY,
  target = COMMAND_TARGET,
): Promise<Handle> {
  const handle = h.run(check, key, target);
  await flush();
  return handle;
}

async function adopt(h: Harness): Promise<FakeCheckProcess> {
  const process = fakeCheckProcess();
  lastStart(h).resolve(process);
  await flush();
  return process;
}

async function started(
  h: Harness,
  check = CHECK,
  key = KEY,
): Promise<Handle & { process: FakeCheckProcess }> {
  const handle = await begin(h, check, key);
  const process = await adopt(h);
  process.setupAnswer.resolve({ kind: "started" });
  await flush();
  return { ...handle, process };
}

/** A started run whose output ended, now asking for the exit status. */
async function deciding(h: Harness): Promise<Handle & { process: FakeCheckProcess }> {
  const run = await started(h);
  run.process.endedAnswer.resolve("eof");
  await flush();
  return run;
}

async function answerExit(process: FakeCheckProcess, status: ExitStatus): Promise<void> {
  process.exitStatusCalls.at(-1)?.resolve(status);
  await flush();
}

async function answerRunning(process: FakeCheckProcess, isRunning: boolean | Error): Promise<void> {
  const call = process.runningCalls.at(-1);
  if (isRunning instanceof Error) call?.reject(isRunning);
  else call?.resolve(isRunning);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("slots and the end table", () => {
  it("ends not-started exec-create with no Docker call when all four slots of the workspace are busy, and frees none", async () => {
    const h = harness();
    h.readAnswer = "hold";
    for (let index = 0; index < 4; index += 1) h.run();

    const fifth = h.run();
    await fifth.done;
    const busy = h.runner.busySlots(ID);
    const sixth = h.run();
    await flush();

    expect(endLines(fifth.sink)).toEqual([{ t: "end", end: "not-started", stage: "exec-create" }]);
    expect(h.starts.calls).toHaveLength(0);
    expect(busy).toEqual([0, 1, 2, 3]);
    expect(endLines(sixth.sink)).toEqual([{ t: "end", end: "not-started", stage: "exec-create" }]);
  });

  it("takes the lowest free slot, reusing a released one", async () => {
    const h = harness();
    h.readAnswer = "hold";
    h.run();
    h.run();
    await flush();
    h.reads[0]?.reject(new Error("read failed"));
    await flush();
    h.readAnswer = "now";

    h.run();
    await flush();

    expect(h.starts.calls.map((call) => call.spec.slot)).toEqual([0]);
    expect(h.runner.busySlots(ID)).toEqual([0, 1]);
  });

  it("two runs started in the same tick hold distinct slots", async () => {
    const h = harness();

    h.run();
    h.run();
    const right = h.runner.busySlots(ID);
    await flush();
    await adopt(h);

    expect(right).toEqual([0, 1]);
    expect(h.starts.calls.map((call) => call.spec.slot)).toEqual([0, 1]);
  });

  describe("U-runner-tar: the target's checks selection", () => {
    const MENTOR_TARGET: TargetOptions = {
      withAgentKey: true,
      checksOnly: "checks/rubric-plan.md",
      followUp: null,
    };

    it.each([
      { name: "a mentor target", target: MENTOR_TARGET },
      { name: "a command target", target: COMMAND_TARGET },
    ])(
      "$name: reads the checks with its checksOnly and starts with its withAgentKey",
      async ({ target }) => {
        const h = harness();

        await begin(h, CHECK, KEY, target);

        expect(h.readArgs).toEqual([
          { lessonDir: "lesson", checkId: CHECK.id, only: target.checksOnly, except: null },
        ]);
        expect(h.starts.calls.map((call) => call.spec.withAgentKey)).toEqual([target.withAgentKey]);
      },
    );

    it("ends not-started checks-missing, nothing started, when the reader refuses the rubric as missing", async () => {
      const h = harness();
      h.readAnswer = new ChecksRefusedError("lesson/checks/rubric-plan.md", "missing");

      const { sink } = await begin(h, CHECK, KEY, MENTOR_TARGET);

      expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage: "checks-missing" }]);
      expect(h.logs.at(-1)).toEqual({
        level: "warn",
        message: expect.stringContaining('reason=checks-refused phase=reading refusal="missing"'),
      });
      expect(h.starts.calls).toHaveLength(0);
    });
  });

  it.each([
    {
      error: new ChecksRefusedError("lesson/checks/x", "symlink"),
      log: 'reason=checks-refused phase=reading refusal="symlink"',
    },
    { error: new Error("disk"), log: "reason=checks-read phase=reading cause=Error" },
  ])(
    "ends not-started checks-missing before the lock when the checks read rejects: $log",
    async ({ error, log }) => {
      const h = harness();
      holdLock(h);
      h.readAnswer = error;

      const { sink } = await begin(h);

      expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage: "checks-missing" }]);
      expect(h.logs.at(-1)).toEqual({ level: "warn", message: expect.stringContaining(log) });
      expect(h.starts.calls).toHaveLength(0);
    },
  );

  it.each([
    {
      error: new CheckNotStartedError("container-not-running", "container-stopped", null),
      stage: "container-not-running",
    },
    {
      error: new CheckNotStartedError("exec-create", "inspect", new Error("x")),
      stage: "exec-create",
    },
    {
      error: new CheckNotStartedError("exec-start", "exec-start", new Error("x")),
      stage: "exec-start",
    },
    { error: new Error("not the port's"), stage: "exec-start" },
  ])(
    "ends not-started with the stage startCheck rejected with, and calls no terminate: $stage",
    async ({ error, stage }) => {
      const h = harness();
      const { sink, done } = await begin(h);

      lastStart(h).reject(error);
      await done;

      expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage }]);
      expect(h.runner.busySlots(ID)).toEqual([]);
    },
  );

  it("a setup that ends before its marker ends not-started exec-start after one exitStatus call and terminates once", async () => {
    const h = harness();
    const { sink } = await begin(h);
    const process = await adopt(h);

    process.setupAnswer.resolve({ kind: "not-started", reason: "ended-before-marker" });
    await flush();
    await answerExit(process, 7);

    expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage: "exec-start" }]);
    expect(process.exitStatusCalls).toHaveLength(1);
    expect(process.terminateCalls).toEqual([{ wait: true }]);
    expect(h.logs.at(-1)?.message).toContain("reason=setup-exit phase=setup-exit");
  });

  it.each([
    { code: 119, reason: "scratch-not-empty", level: "warn" },
    { code: 123, reason: "work-dir", level: "info" },
  ])("a setup exit $code logs reason=$reason at $level", async ({ code, reason, level }) => {
    const h = harness();
    await begin(h);
    const process = await adopt(h);

    process.setupAnswer.resolve({ kind: "not-started", reason: "ended-before-marker" });
    await flush();
    await answerExit(process, code);

    expect(endLogs(h)).toEqual([
      { level, message: expect.stringContaining(`exit=${code} reason=${reason} `) },
    ]);
  });

  it("a marker and the end of stream in one chunk give started, then the decided exit", async () => {
    const h = harness();
    const { sink } = await begin(h);
    const process = await adopt(h);

    process.setupAnswer.resolve({ kind: "started" });
    process.endedAnswer.resolve("eof");
    await flush();
    await answerExit(process, 0);
    await answerRunning(process, true);

    expect(sink.lines.map((line) => (line.t === "end" ? line.end : line.t))).toEqual([
      "keepalive",
      "started",
      "exit",
    ]);
  });

  it("a decided exit carries the exit code, the stdout and truncated", async () => {
    const h = harness();
    const { sink, process } = await deciding(h);
    process.stdoutText = { text: "ok\n", truncated: true };

    await answerExit(process, 3);
    await answerRunning(process, true);

    expect(endLines(sink)).toEqual([
      { t: "end", end: "exit", exitCode: 3, stdout: "ok\n", truncated: true },
    ]);
  });

  it("asks for the exit status every 250 ms while the exec still runs after its output ended", async () => {
    const h = harness();
    const { sink, process } = await deciding(h);

    await answerExit(process, "running");
    await tick(249);
    const before = process.exitStatusCalls.length;
    await tick(1);
    const at = process.exitStatusCalls.length;
    await answerExit(process, "running");
    await tick(250);
    await answerExit(process, 0);
    await answerRunning(process, true);

    expect([before, at, process.exitStatusCalls.length]).toEqual([1, 2, 3]);
    expect(endLines(sink)).toMatchObject([{ end: "exit", exitCode: 0 }]);
  });

  it("an exit with the container not running ends container-ended", async () => {
    const h = harness();
    const { sink, process } = await deciding(h);

    await answerExit(process, 137);
    await answerRunning(process, false);

    expect(endLines(sink)).toEqual([{ t: "end", end: "container-ended" }]);
    expect(endLogs(h)[0]?.message).toContain("end=container-ended stage=none exit=137 reason=none");
  });

  it.each([
    { isRunning: false, end: "container-ended" },
    { isRunning: true, end: "no-result" },
  ])(
    "an exec Docker no longer knows ends container-ended when the container is gone and no-result when it runs: $end",
    async ({ isRunning, end }) => {
      const h = harness();
      const { sink, process } = await deciding(h);

      await answerExit(process, "gone");
      await answerRunning(process, isRunning);

      expect(endLines(sink)).toEqual([{ t: "end", end }]);
    },
  );

  it("an exitStatus rejection while deciding ends no-result", async () => {
    const h = harness();
    const { sink, process } = await deciding(h);

    process.exitStatusCalls[0]?.reject(new DockerApiError("inspect exec", 500));
    await flush();

    expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
    expect(process.runningCalls).toHaveLength(0);
  });

  it.each([
    { status: 0, line: { t: "end", end: "exit", exitCode: 0, stdout: "", truncated: false } },
    { status: "gone", line: { t: "end", end: "no-result" } },
  ] as const)(
    "an inspect rejection while deciding ends exit with the code already read, and no-result after gone: $status",
    async ({ status, line }) => {
      const h = harness();
      const { sink, process } = await deciding(h);

      await answerExit(process, status);
      await answerRunning(process, new DockerApiError("inspect container", 500));

      expect(endLines(sink)).toEqual([line]);
    },
  );

  it.each([
    { state: "S7", hang: async (_process: FakeCheckProcess) => {} },
    { state: "S7b", hang: (process: FakeCheckProcess) => answerExit(process, 0) },
  ])(
    "the deciding cap ends no-result 5 s after the end of output while Docker hangs, and the late answer writes nothing: $state",
    async ({ hang }) => {
      const h = harness();
      const { sink, process } = await deciding(h);
      await hang(process);

      await tick(DECIDE_CAP_MS - 1);
      const before = endLines(sink).length;
      await tick(1);
      const at = endLines(sink);
      process.exitStatusCalls.at(-1)?.resolve(0);
      process.runningCalls.at(-1)?.resolve(true);
      await flush();

      expect(before).toBe(0);
      expect(at).toEqual([{ t: "end", end: "no-result" }]);
      expect(endLines(sink)).toHaveLength(1);
    },
  );

  it.each(["framing", "socket-error"] as const)(
    "a framing error or a socket error after started ends no-result: %s",
    async (end: StreamEnd) => {
      const h = harness();
      const { sink, process } = await started(h);

      process.endedAnswer.resolve(end);
      await flush();

      expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
      expect(h.logs.at(-1)?.message).toContain(`reason=stream-${end} phase=running`);
    },
  );

  it("timeoutSec after started ends timeout-kill and terminates once", async () => {
    const h = harness();
    const { sink } = await begin(h);
    const process = await adopt(h);
    await tick(10_000);
    process.setupAnswer.resolve({ kind: "started" });
    await flush();

    await tick(CHECK.timeoutSec * 1000 - 1);
    const before = endLines(sink).length;
    await tick(1);

    expect(before).toBe(0);
    expect(endLines(sink)).toEqual([{ t: "end", end: "timeout-kill" }]);
    expect(process.terminateCalls).toEqual([{ wait: true }]);
  });
});

describe("the start bound", () => {
  it("the start bound during the lock wait ends not-started exec-create, and the lock task that runs later makes no startCheck call", async () => {
    const h = harness();
    const release = holdLock(h);
    const { sink } = await begin(h);

    await tick(START_BOUND_MS);
    const busy = h.runner.busySlots(ID);
    release();
    await flush();

    expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage: "exec-create" }]);
    expect(busy).toEqual([0]);
    expect(h.starts.calls).toHaveLength(0);
    expect(h.runner.busySlots(ID)).toEqual([]);
  });

  it.each([
    { isSent: false, stage: "exec-create" },
    { isSent: true, stage: "exec-start" },
  ])(
    "the start bound while startCheck is in flight ends exec-create before the exec start is sent and exec-start after, and terminates once startCheck resolves: $stage",
    async ({ isSent, stage }) => {
      const h = harness();
      const { sink } = await begin(h);
      if (isSent) lastStart(h).sendExecStart();

      await tick(START_BOUND_MS);
      const process = await adopt(h);
      const busy = h.runner.busySlots(ID);
      process.terminateAnswer.resolve(CLEAN);
      await flush();

      expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage }]);
      expect(process.terminateCalls).toEqual([{ wait: true }]);
      expect(busy).toEqual([0]);
      expect(h.runner.busySlots(ID)).toEqual([]);
    },
  );

  it("the start bound while the setup awaits its marker ends not-started exec-start, terminates at once, and a late marker writes no started line", async () => {
    const h = harness();
    const { sink } = await begin(h);
    const process = await adopt(h);

    await tick(START_BOUND_MS);
    const terminates = process.terminateCalls.length;
    process.setupAnswer.resolve({ kind: "started" });
    await flush();

    expect(endLines(sink)).toEqual([{ t: "end", end: "not-started", stage: "exec-start" }]);
    expect(terminates).toBe(1);
    expect(sink.lines.some((line) => line.t === "started")).toBe(false);
  });

  it("a startCheck rejection at exec-start after the start bound logs one late-start line at warn and writes no line", async () => {
    const h = harness();
    const { sink } = await begin(h);
    lastStart(h).sendExecStart();
    await tick(START_BOUND_MS);
    const lines = sink.lines.length;

    lastStart(h).reject(
      new CheckNotStartedError("exec-start", "exec-start", new DockerApiError("start exec", 500)),
    );
    await flush();

    expect(h.logs.filter((entry) => entry.message.includes("late-start"))).toEqual([
      {
        level: "warn",
        message: `check ${ID} slot=0 check=verify: late-start stage=exec-start reason=exec-start cause=DockerApiError`,
      },
    ]);
    expect(sink.lines).toHaveLength(lines);
  });
});

interface Reached {
  sink: FakeSink;
  process: FakeCheckProcess | null;
  release: () => void;
}

interface AwaitState {
  state: string;
  reach: (h: Harness) => Promise<Reached>;
  /** Lets the awaited call answer; returns the process the run holds by then, if any. */
  answer: (h: Harness, reached: Reached) => Promise<FakeCheckProcess | null>;
  startCalls: number;
  terminates: number;
  phase: CheckPhase;
}

const NO_RELEASE = (): void => undefined;

async function inFlight(h: Harness): Promise<Reached> {
  const { sink } = await begin(h);
  return { sink, process: null, release: NO_RELEASE };
}

async function holding(
  h: Harness,
  reachProcess: Promise<Handle & { process: FakeCheckProcess }>,
): Promise<Reached> {
  const { sink, process } = await reachProcess;
  return { sink, process, release: NO_RELEASE };
}

const AWAIT_STATES: AwaitState[] = [
  {
    state: "S1",
    reach: async (h) => {
      h.readAnswer = "hold";
      return inFlight(h);
    },
    answer: async (h) => {
      h.reads[0]?.resolve(CHECKS_TAR);
      return null;
    },
    startCalls: 0,
    terminates: 0,
    phase: "reading",
  },
  {
    state: "S2",
    reach: async (h) => {
      const release = holdLock(h);
      return { ...(await inFlight(h)), release };
    },
    answer: async (_h, reached) => {
      reached.release();
      return null;
    },
    startCalls: 0,
    terminates: 0,
    phase: "lock-wait",
  },
  {
    state: "S3 resolving",
    reach: inFlight,
    answer: (h) => adopt(h),
    startCalls: 1,
    terminates: 1,
    phase: "starting",
  },
  {
    state: "S3 rejecting",
    reach: inFlight,
    answer: async (h) => {
      lastStart(h).reject(new CheckNotStartedError("exec-create", "exec-create", null));
      return null;
    },
    startCalls: 1,
    terminates: 0,
    phase: "starting",
  },
  {
    state: "S4",
    reach: async (h) => {
      const { sink } = await begin(h);
      return { sink, process: await adopt(h), release: NO_RELEASE };
    },
    answer: async (_h, { process }) => {
      process?.setupAnswer.resolve({ kind: "started" });
      return process;
    },
    startCalls: 1,
    terminates: 1,
    phase: "setup",
  },
  {
    state: "S5",
    reach: async (h) => {
      const { sink } = await begin(h);
      const process = await adopt(h);
      process.setupAnswer.resolve({ kind: "not-started", reason: "marker-mismatch" });
      await flush();
      return { sink, process, release: NO_RELEASE };
    },
    answer: async (_h, { process }) => {
      process?.exitStatusCalls[0]?.resolve(1);
      return process;
    },
    startCalls: 1,
    terminates: 1,
    phase: "setup-exit",
  },
  {
    state: "S6",
    reach: (h) => holding(h, started(h)),
    answer: async (_h, { process }) => {
      process?.endedAnswer.resolve("eof");
      return process;
    },
    startCalls: 1,
    terminates: 1,
    phase: "running",
  },
  {
    state: "S7",
    reach: (h) => holding(h, deciding(h)),
    answer: async (_h, { process }) => {
      process?.exitStatusCalls[0]?.resolve(0);
      return process;
    },
    startCalls: 1,
    terminates: 1,
    phase: "deciding",
  },
  {
    state: "S7b",
    reach: async (h) => {
      const reached = await holding(h, deciding(h));
      if (reached.process !== null) await answerExit(reached.process, 0);
      return reached;
    },
    answer: async (_h, { process }) => {
      process?.runningCalls[0]?.resolve(true);
      return process;
    },
    startCalls: 1,
    terminates: 1,
    phase: "deciding",
  },
];

/** Drives a fresh run to one end of the end table. */
const ENDS: Record<string, (h: Harness) => Promise<void>> = {
  E2: async (h) => {
    h.readAnswer = new Error("disk");
    await begin(h);
  },
  E3: async (h) => {
    await begin(h);
    lastStart(h).reject(new CheckNotStartedError("exec-create", "inspect", null));
    await flush();
  },
  E5: async (h) => {
    await begin(h);
    const process = await adopt(h);
    process.setupAnswer.resolve({ kind: "not-started", reason: "ended-before-marker" });
    await flush();
    await answerExit(process, 7);
  },
  E6: async (h) => {
    const { process } = await started(h);
    process.endedAnswer.resolve("framing");
    await flush();
  },
  E7: async (h) => {
    const { process } = await deciding(h);
    await answerExit(process, 0);
    await answerRunning(process, true);
  },
  E14: async (h) => {
    await begin(h);
    await tick(START_BOUND_MS);
  },
  E15: async (h) => {
    await started(h);
    await tick(CHECK.timeoutSec * 1000);
  },
  E16: async (h) => {
    await deciding(h);
    await tick(DECIDE_CAP_MS);
  },
  E17: async (h) => {
    const { sink } = await begin(h);
    sink.closeByCaller();
    await flush();
  },
  E19: async (h) => {
    await started(h);
    h.runner.onStopping(ID);
    await flush();
  },
  E20: async (h) => {
    await started(h);
    h.runner.stopAll();
    await flush();
  },
};

interface StopColumn {
  name: string;
  stop: (h: Harness) => void;
  wait: boolean;
  reason: string;
}

const STOP_COLUMNS: StopColumn[] = [
  {
    name: "onStopping",
    stop: (h) => h.runner.onStopping(ID),
    wait: true,
    reason: "workspace-stop",
  },
  { name: "stopAll", stop: (h) => h.runner.stopAll(), wait: false, reason: "shutdown" },
];

describe("rule T and the timers", () => {
  it.each(AWAIT_STATES)(
    "a caller close writes no end line, holds the slot until the awaited call settles and terminates exactly as rule T says, in every await state: $state",
    async ({ reach, answer, startCalls, terminates }) => {
      const h = harness();
      const reached = await reach(h);

      reached.sink.closeByCaller();
      await flush();
      const heldAfterClose = h.runner.busySlots(ID);
      const process = await answer(h, reached);
      await flush();
      const terminateCalls = [...(process?.terminateCalls ?? [])];
      process?.terminateAnswer.resolve(CLEAN);
      await flush();

      expect(heldAfterClose).toEqual([0]);
      expect(endLines(reached.sink)).toEqual([]);
      expect(h.starts.calls).toHaveLength(startCalls);
      expect(terminateCalls).toEqual(Array.from({ length: terminates }, () => ({ wait: true })));
      expect(h.runner.busySlots(ID)).toEqual([]);
    },
  );

  it("a caller close after the end line writes no line, logs no second end line and calls no second terminate", async () => {
    const h = harness();
    const { sink, process } = await deciding(h);
    await answerExit(process, 0);
    await answerRunning(process, true);
    const lines = sink.lines.length;

    sink.closeByCaller();
    await flush();

    expect(endLogs(h)).toHaveLength(1);
    expect(sink.lines).toHaveLength(lines);
    expect(process.terminateCalls).toHaveLength(1);
  });

  it.each(Object.entries(ENDS))(
    "after any end no timer or interval of the check is pending: %s",
    async (_name, reachEnd) => {
      const h = harness();

      await reachEnd(h);

      expect(h.logs.some((entry) => entry.message.includes(": end="))).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("the slot is released only after terminate resolved", async () => {
    const h = harness();
    const { process } = await deciding(h);
    await answerExit(process, 0);
    await answerRunning(process, true);
    await flush();
    const busy = h.runner.busySlots(ID);

    process.terminateAnswer.resolve(CLEAN);
    await flush();

    expect(busy).toEqual([0]);
    expect(h.runner.busySlots(ID)).toEqual([]);
  });

  it("a terminate that rejects is logged failed=cleanup at error, keeps the slot busy and makes run() reject", async () => {
    const h = harness();
    const { process, done } = await deciding(h);
    await answerExit(process, 0);
    await answerRunning(process, true);

    const outcome = done.then(
      () => "resolved",
      (error: unknown) => error,
    );
    process.terminateAnswer.reject(new Error("broken port"));
    await flush();

    expect(
      h.logs.filter((entry) => entry.level === "error").map((entry) => entry.message),
    ).toContain(`check ${ID} slot=0 check=verify: failed=cleanup cause=Error`);
    expect(await outcome).toBeInstanceOf(CheckRunFailedError);
    expect(h.runner.busySlots(ID)).toEqual([0]);
  });

  it("the workspace lock is free while the setup is pending", async () => {
    const h = harness();
    await begin(h);
    await adopt(h);
    let hasRun = false;

    // Not awaited: with the lock still held the task never runs, and the assertions below say so.
    void h.mutex.run(LOCK_KEY, () => {
      hasRun = true;
    });
    await flush();

    expect(hasRun).toBe(true);
    expect(h.mutex.size).toBe(0);
  });

  it("a sink that throws on the end line still gets end, the process is terminated once and failed=finish is logged at error", async () => {
    const h = harness();
    const { sink, process } = await started(h);
    sink.throwOnEnd = true;

    process.endedAnswer.resolve("framing");
    await flush();

    expect(sink.ends).toBe(1);
    expect(process.terminateCalls).toEqual([{ wait: true }]);
    expect(h.logs.filter((entry) => entry.level === "error")).toEqual([
      { level: "error", message: `check ${ID} slot=0 check=verify: failed=finish cause=Error` },
    ]);
  });
});

describe("stops and shutdown", () => {
  it.each(STOP_COLUMNS.flatMap((column) => AWAIT_STATES.map((row) => ({ ...row, ...column }))))(
    "a $name in $state writes service-stop at once, holds the slot until the awaited call settles and terminates exactly once with the column's wait mode",
    async ({ reach, answer, startCalls, terminates, phase, stop, wait, reason }) => {
      const h = harness();
      const reached = await reach(h);

      stop(h);
      await flush();
      const linesAfterStop = endLines(reached.sink);
      const endsAfterStop = reached.sink.ends;
      const heldAfterStop = h.runner.busySlots(ID);
      const process = await answer(h, reached);
      await flush();
      const terminateCalls = [...(process?.terminateCalls ?? [])];
      process?.terminateAnswer.resolve(CLEAN);
      await flush();

      expect(linesAfterStop).toEqual([{ t: "end", end: "service-stop" }]);
      expect(endsAfterStop).toBe(1);
      expect(heldAfterStop).toEqual([0]);
      expect(h.starts.calls).toHaveLength(startCalls);
      expect(terminateCalls).toEqual(Array.from({ length: terminates }, () => ({ wait })));
      expect(endLogs(h)).toEqual([
        {
          level: "info",
          message: `check ${ID} slot=0 check=verify: end=service-stop stage=none exit=none reason=${reason} phase=${phase}`,
        },
      ]);
      expect(h.runner.busySlots(ID)).toEqual([]);
    },
  );

  it.each(STOP_COLUMNS)(
    "a $name after the end line writes nothing, logs no second end line and calls no second terminate",
    async ({ stop }) => {
      const h = harness();
      const { sink, process } = await deciding(h);
      await answerExit(process, 0);
      await answerRunning(process, true);
      const lines = sink.lines.length;

      stop(h);
      await flush();

      expect(sink.lines).toHaveLength(lines);
      expect(endLogs(h)).toHaveLength(1);
      expect(process.terminateCalls).toEqual([{ wait: true }]);
    },
  );

  it("onStopping ends only the runs of its workspace, and an id with no run is a no-op", async () => {
    const h = harness();
    const a = await started(h, CHECK, KEY);
    const b = await started(h, CHECK, KEY2);

    h.runner.onStopping("wks-none");
    h.runner.onStopping(ID);
    await flush();

    expect(endLines(a.sink)).toEqual([{ t: "end", end: "service-stop" }]);
    expect(endLines(b.sink)).toEqual([]);
    expect(b.process.terminateCalls).toEqual([]);
    expect(a.process.terminateCalls).toEqual([{ wait: true }]);
  });

  it("a run after stopAll ends service-stop as its whole response, with no slot, read, lock or startCheck", async () => {
    const h = harness();
    h.readAnswer = "hold";

    h.runner.stopAll();
    const { sink } = h.run();
    await flush();

    expect(sink.lines).toEqual([{ t: "end", end: "service-stop" }]);
    expect(sink.ends).toBe(1);
    expect(h.runner.busySlots(ID)).toEqual([]);
    expect(h.starts.calls).toHaveLength(0);
    expect(h.reads).toHaveLength(0);
    expect(h.mutex.size).toBe(0);
    expect(endLogs(h)).toEqual([
      {
        level: "info",
        message: `check ${ID} slot=none check=verify: end=service-stop stage=none exit=none reason=shutdown phase=slot`,
      },
    ]);
  });

  it("stopAll twice ends each run once and terminates it once", async () => {
    const h = harness();
    const { sink, process } = await started(h);

    h.runner.stopAll();
    await flush();
    h.runner.stopAll();
    await flush();

    expect(endLines(sink)).toEqual([{ t: "end", end: "service-stop" }]);
    expect(endLogs(h)).toHaveLength(1);
    expect(process.terminateCalls).toEqual([{ wait: false }]);
  });

  it("a run closed by its caller while its start is in flight is terminated with wait false when the start resolves after stopAll", async () => {
    const h = harness();
    const { sink } = await begin(h);
    sink.closeByCaller();
    await flush();

    h.runner.stopAll();
    const process = await adopt(h);

    expect(endLines(sink)).toEqual([]);
    expect(process.terminateCalls).toEqual([{ wait: false }]);
  });
});

describe("activity, keepalive and logs", () => {
  it("touches at the request before started, at started, every 30 s and at the end", async () => {
    const h = harness();
    await begin(h);
    const atRequest = h.touches;
    const process = await adopt(h);
    process.setupAnswer.resolve({ kind: "started" });
    await flush();
    const atStarted = h.touches;
    await tick(30_000);
    const after30 = h.touches;

    process.endedAnswer.resolve("framing");
    await flush();

    expect([atRequest, atStarted, after30, h.touches]).toEqual([1, 2, 3, 4]);
  });

  it("writes a keepalive at the response start and every 15 s until the end, and none after it", async () => {
    const h = harness();
    const { sink, process } = await started(h);
    await tick(45_000);

    process.endedAnswer.resolve("framing");
    await flush();
    await tick(60_000);

    expect(sink.lines.filter((line) => line.t === "keepalive")).toHaveLength(4);
    expect(sink.lines.at(-1)).toEqual({ t: "end", end: "no-result" });
  });

  it("a keepalive write that throws ends the run no-result internal at error instead of escaping the timer", async () => {
    const h = harness();
    const { sink, process, done } = await started(h);
    sink.throwOnKeepalive = true;

    await tick(15_000);
    process.terminateAnswer.resolve(CLEAN);
    await done;

    expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
    expect(endLogs(h)).toEqual([
      {
        level: "error",
        message: `check ${ID} slot=0 check=verify: end=no-result stage=none exit=none reason=internal phase=running cause=Error`,
      },
    ]);
    expect(process.terminateCalls).toEqual([{ wait: true }]);
  });

  it("end and cleanup lines carry no stdout, run text, checks content, refused checks path or Docker error text", async () => {
    const canary = "canary-5e1f0c";
    const h = harness();
    h.readAnswer = new ChecksRefusedError(`${canary}/x`, "symlink");
    await begin(h);
    h.readAnswer = "now";
    h.readTar = Buffer.from(`expected answer ${canary}`);
    const check = { ...CHECK, run: `echo ${canary}` };
    const exited = await started(h, check);
    exited.process.stdoutText = { text: canary, truncated: false };
    exited.process.endedAnswer.resolve("eof");
    await flush();
    await answerExit(exited.process, 0);
    await answerRunning(exited.process, true);
    exited.process.terminateAnswer.resolve(CLEAN);
    await flush();
    const rejected = await started(h, check);
    rejected.process.endedAnswer.resolve("eof");
    await flush();
    rejected.process.exitStatusCalls[0]?.reject(new Error(`docker says ${canary}`));
    await flush();

    const joined = h.logs.map((entry) => entry.message).join("\n");

    expect(joined).not.toContain(canary);
    expect(joined).toContain('refusal="symlink"');
    expect(joined).toContain("cleanup=clean");
  });

  it.each([
    { result: CLEAN, level: "info", fields: "cleanup=clean step=observe http=none exit=0" },
    {
      result: { step: "cleanup", kind: "docker-error", exitCode: null, httpStatus: 500 },
      level: "warn",
      fields: "cleanup=docker-error step=cleanup http=500 exit=none",
    },
    {
      result: { step: "observe", kind: "unsettled", exitCode: 8, httpStatus: null },
      level: "warn",
      fields: "cleanup=unsettled step=observe http=none exit=8",
    },
  ] as const)(
    "the cleanup line carries cleanup=<kind> step=<step> http=<status|none> exit=<int|none>, at warn unless clean: $fields",
    async ({ result, level, fields }) => {
      const h = harness();
      const { process } = await started(h);
      process.endedAnswer.resolve("framing");
      await flush();

      process.terminateAnswer.resolve(result);
      await flush();

      expect(h.logs.at(-1)).toEqual({
        level,
        message: `check ${ID} slot=0 check=verify: ${fields}`,
      });
    },
  );

  it.each([
    { row: "E4", error: new Error("defect"), level: "error" },
    {
      row: "E3 inspect",
      error: new CheckNotStartedError("exec-create", "inspect", null),
      level: "warn",
    },
  ])("the runner logs each end at the level of the end table: $row", async ({ error, level }) => {
    const h = harness();
    await begin(h);

    lastStart(h).reject(error);
    await flush();

    expect(endLogs(h).map((entry) => entry.level)).toEqual([level]);
  });

  it("the runner logs each end at the level of the end table: E7", async () => {
    const h = harness();
    const { process } = await deciding(h);

    await answerExit(process, 0);
    await answerRunning(process, true);

    expect(endLogs(h).map((entry) => entry.level)).toEqual(["info"]);
  });
});

const NON_CLEAN_RESULTS: readonly CleanupResult[] = [
  { step: "observe", kind: "processes-left", exitCode: null, httpStatus: null },
  { step: "cleanup", kind: "files-left", exitCode: null, httpStatus: null },
  { step: "cleanup", kind: "processes-and-files-left", exitCode: null, httpStatus: null },
  { step: "observe", kind: "no-proc", exitCode: null, httpStatus: null },
  { step: "observe", kind: "not-started", exitCode: null, httpStatus: null },
  { step: "observe", kind: "killed", exitCode: null, httpStatus: null },
  { step: "observe", kind: "unexpected-exit", exitCode: null, httpStatus: null },
  { step: "observe", kind: "container-stopped", exitCode: null, httpStatus: null },
  { step: "observe", kind: "timed-out", exitCode: null, httpStatus: null },
  { step: "observe", kind: "docker-error", exitCode: null, httpStatus: null },
  { step: "observe", kind: "unsettled", exitCode: null, httpStatus: null },
];

const EXEC_START_FAILED = new CheckNotStartedError(
  "exec-start",
  "exec-start",
  new DockerApiError("start exec", 500),
);

/** A started run whose exec start was sent, as every start the runtime resolves has sent it. */
async function sentAndStarted(h: Harness): Promise<Handle & { process: FakeCheckProcess }> {
  const handle = await begin(h);
  lastStart(h).sendExecStart();
  const process = await adopt(h);
  process.setupAnswer.resolve({ kind: "started" });
  await flush();
  return { ...handle, process };
}

/** Whether the promise settled within that many flushes; a hang reads `false` instead of timing the test out. */
async function settlesWithin(promise: Promise<unknown>, flushes: number): Promise<boolean> {
  let isSettled = false;
  const settled = (): void => {
    isSettled = true;
  };
  void promise.then(settled, settled);
  for (let round = 0; round < flushes && !isSettled; round += 1) await flush();
  return isSettled;
}

describe("slot trust", () => {
  it.each([
    { judged: "unrecorded", reason: "start-unrecorded" },
    { judged: "untrusted", reason: "start-untrusted" },
  ] as const)(
    "U-rt6: a refused start ends container-not-running, then stops in the same hold, $judged",
    async ({ judged, reason }) => {
      const h = harness();
      const entry = startEntry(ID, SCRIPTED_START);
      h.trust.trusted.delete(entry);
      if (judged === "untrusted") h.trust.untrusted.add(entry);

      const { sink, done } = h.run();
      await settlesWithin(done, 10);

      expect(sink.lines).toEqual([
        { t: "keepalive" },
        { t: "end", end: "not-started", stage: "container-not-running" },
      ]);
      expect(endLogs(h)).toEqual([
        { level: "info", message: expect.stringContaining(` reason=${reason} phase=starting`) },
      ]);
      expect(h.trust.inHoldStops).toMatchObject([{ reason, lockSize: 1, endLogs: 1 }]);
    },
  );

  it("U-rt7: a refusal after stopAll requests no stop", async () => {
    const h = harness({ admitWhen: "test" });
    h.trust.trusted.clear();
    const { done } = await begin(h);

    h.runner.stopAll();
    lastStart(h).admit();

    expect(await settlesWithin(done, 10), "the run settled").toBe(true);
    expect(h.trust.inHoldStops).toEqual([]);
    expect(h.trust.stops).toEqual([]);
  });

  it("U-rt9: a run whose caller closed while its start was inspected is still refused and stops in the same hold, with no end line", async () => {
    const h = harness({ admitWhen: "test" });
    h.trust.trusted.clear();
    const { sink, done } = await begin(h);

    sink.closeByCaller();
    await flush();
    lastStart(h).admit();
    await settlesWithin(done, 10);

    expect(sink.lines).toEqual([{ t: "keepalive" }]);
    expect(endLogs(h)).toEqual([
      { level: "info", message: expect.stringContaining(": end=aborted ") },
    ]);
    expect(h.trust.inHoldStops).toMatchObject([
      { reason: "start-unrecorded", lockSize: 1, endLogs: 1 },
    ]);
  });

  it("U-rt1: a clean cleanup after the exec start marks nothing and requests no stop", async () => {
    const h = harness();
    const { process, done } = await sentAndStarted(h);

    process.endedAnswer.resolve("framing");
    await flush();
    process.terminateAnswer.resolve(CLEAN);
    await settlesWithin(done, 10);

    expect(h.trust.marks).toEqual([]);
    expect(h.trust.stops).toEqual([]);
  });

  it.each(NON_CLEAN_RESULTS)(
    "U-rt2: a $kind cleanup from the $step step marks the start while the slot is still held, then requests the stop after the release",
    async (result) => {
      const h = harness();
      const { process, done } = await sentAndStarted(h);

      process.endedAnswer.resolve("framing");
      await flush();
      process.terminateAnswer.resolve(result);
      const isSettled = await settlesWithin(done, 10);

      expect(h.trust.marks).toMatchObject([{ start: SCRIPTED_START, busy: [0] }]);
      expect(h.trust.stops).toMatchObject([{ reason: "cleanup", start: SCRIPTED_START, busy: [] }]);
      expect(isSettled, "the run settled").toBe(true);
    },
  );

  it("U-rt3: after stopAll a cleanup-started marks the start while the slot is held and requests no stop", async () => {
    const h = harness();
    const { process, done } = await sentAndStarted(h);

    h.runner.stopAll();
    await flush();
    process.terminateAnswer.resolve({
      step: "cleanup",
      kind: "cleanup-started",
      exitCode: null,
      httpStatus: null,
    });
    await settlesWithin(done, 10);

    expect(h.trust.marks).toMatchObject([{ start: SCRIPTED_START, busy: [0] }]);
    expect(h.trust.stops).toEqual([]);
  });

  it.each([
    {
      row: "container-not-running",
      startOf: () => ({ start: SCRIPTED_START, isRunning: false }),
      error: null,
    },
    {
      row: "archive",
      startOf: undefined,
      error: new CheckNotStartedError("container-not-running", "archive", null),
    },
    {
      row: "exec-create",
      startOf: undefined,
      error: new CheckNotStartedError("exec-create", "exec-create", null),
    },
  ])(
    "U-rt4: a start that fails before the exec start marks nothing, $row",
    async ({ startOf, error }) => {
      const h = harness({ startOf });
      const { done } = await begin(h);

      if (error !== null) lastStart(h).reject(error);
      await settlesWithin(done, 10);

      expect(h.trust.marks).toEqual([]);
      expect(h.trust.stops).toEqual([]);
    },
  );

  it.each([
    {
      row: "a exec-start rejection",
      reach: async (h: Harness): Promise<FakeCheckProcess | null> => {
        lastStart(h).sendExecStart();
        lastStart(h).reject(EXEC_START_FAILED);
        return null;
      },
      isMarked: true,
    },
    {
      row: "b start bound then late exec-start rejection",
      reach: async (h: Harness): Promise<FakeCheckProcess | null> => {
        lastStart(h).sendExecStart();
        await tick(START_BOUND_MS);
        lastStart(h).reject(EXEC_START_FAILED);
        return null;
      },
      isMarked: true,
    },
    {
      row: "c start bound after the exec start, late process, clean cleanup",
      reach: async (h: Harness): Promise<FakeCheckProcess | null> => {
        lastStart(h).sendExecStart();
        await tick(START_BOUND_MS);
        const process = await adopt(h);
        process.terminateAnswer.resolve(CLEAN);
        return process;
      },
      isMarked: false,
    },
  ])(
    "U-rt5: a start that ends after the exec start was sent, $row",
    async ({ reach, isMarked }) => {
      const h = harness();
      const { done } = await begin(h);

      await reach(h);
      await settlesWithin(done, 10);

      expect(h.trust.marks).toMatchObject(isMarked ? [{ start: SCRIPTED_START, busy: [0] }] : []);
      expect(h.trust.stops).toMatchObject(
        isMarked ? [{ reason: "exec-start", start: SCRIPTED_START, busy: [] }] : [],
      );
    },
  );

  it("U-rt8: a rejected terminate marks the start, keeps the slot busy and requests no stop", async () => {
    const h = harness();
    const { process, done } = await sentAndStarted(h);
    const outcome = done.then(
      () => "resolved",
      (error: unknown) => error,
    );

    process.endedAnswer.resolve("framing");
    await flush();
    process.terminateAnswer.reject(new Error("broken port"));
    await flush();

    expect(h.trust.marks).toMatchObject([{ start: SCRIPTED_START, busy: [0] }]);
    expect(h.runner.busySlots(ID)).toEqual([0]);
    expect(h.trust.stops).toEqual([]);
    expect(await outcome).toBeInstanceOf(CheckRunFailedError);
  });
});

describe("a hidden-task run's two execs (#39)", () => {
  const TASK = "checks/hidden-change/task.md";
  const HIDDEN_CHECK: CommandCheck = {
    id: "hidden-change",
    run: "agent run line",
    timeoutSec: 120,
  };
  const VERIFY_RUN = "verify run line";
  const AGENT_TAR = Buffer.from("agent tar: task file T39-TASK-LOG-MARK");
  const VERIFY_TAR = Buffer.from("verify tar");
  const AGENT_STDOUT = '{"subtype":"success","is_error":false,"result":"T39-AGENT-LOG-MARK"}';
  const VERIFY_START: ContainerStart = {
    containerId: "scripted-container",
    startedAt: "verify-start",
  };

  interface FakeFollowUp extends CheckFollowUp {
    firsts: ExecOutput[];
  }

  /** A follow-up that answers every first exec with `step`; a second step composes `composed:<verify stdout>`. */
  function followUpOf(kind: FollowUpStep["kind"]): FakeFollowUp {
    const firsts: ExecOutput[] = [];
    const step: FollowUpStep =
      kind === "end"
        ? {
            kind: "end",
            agent: "agent-error",
            output: { exitCode: 1, stdout: "follow-up output", truncated: false },
          }
        : {
            kind: "second",
            agent: "finished",
            run: VERIFY_RUN,
            compose: (second) => ({
              exitCode: second.exitCode,
              stdout: `composed:${second.stdout}`,
              truncated: false,
            }),
          };
    return {
      firsts,
      secondChecksExcept: TASK,
      afterFirst: (first) => {
        firsts.push(first);
        return step;
      },
    };
  }

  function hiddenTarget(followUp: CheckFollowUp): TargetOptions {
    return { withAgentKey: true, checksOnly: TASK, followUp };
  }

  /** The agent exec's start is answered by SCRIPTED_START, the verify exec's by VERIFY_START. */
  function hiddenHarness(): Harness {
    let calls = 0;
    const h = harness({
      startOf: () => {
        calls += 1;
        return { start: calls === 1 ? SCRIPTED_START : VERIFY_START, isRunning: true };
      },
    });
    h.trust.trusted.add(startEntry(ID, VERIFY_START));
    h.tarOf = (_only, except) => (except === null ? AGENT_TAR : VERIFY_TAR);
    return h;
  }

  /** A hidden-task run whose agent exec printed AGENT_STDOUT and exited 0, now in its switch cleanup. */
  async function atSwitch(
    h: Harness,
    followUp: CheckFollowUp,
  ): Promise<Handle & { agent: FakeCheckProcess }> {
    const handle = await begin(h, HIDDEN_CHECK, KEY, hiddenTarget(followUp));
    lastStart(h).sendExecStart();
    const agent = await adopt(h);
    agent.setupAnswer.resolve({ kind: "started" });
    await flush();
    agent.stdoutText = { text: AGENT_STDOUT, truncated: false };
    agent.endedAnswer.resolve("eof");
    await flush();
    await answerExit(agent, 0);
    await answerRunning(agent, true);
    return { ...handle, agent };
  }

  /** A hidden-task run whose switch cleanup reported clean and whose verify exec's start is in flight. */
  async function atVerifyStart(h: Harness): Promise<Handle & { agent: FakeCheckProcess }> {
    const run = await atSwitch(h, followUpOf("second"));
    run.agent.terminateAnswer.resolve(CLEAN);
    await flush();
    return run;
  }

  function cleanupLogs(h: Harness): Harness["logs"] {
    return h.logs.filter((entry) => entry.message.includes(" cleanup="));
  }

  it("R-h1: starts verify only after the agent exec's cleanup resolved clean, without the key", async () => {
    const h = hiddenHarness();
    const followUp = followUpOf("second");

    const { sink, done, agent } = await atSwitch(h, followUp);
    const startsBeforeCleanup = h.starts.calls.length;
    agent.terminateAnswer.resolve(CLEAN);
    await flush();
    const cleanupLinesAtVerifyStart = cleanupLogs(h);
    const verifyStart = lastStart(h);
    const verify = await adopt(h);
    verify.setupAnswer.resolve({ kind: "started" });
    await flush();
    await tick(6_000);
    verify.stdoutText = { text: "verify said", truncated: false };
    verify.endedAnswer.resolve("eof");
    await flush();
    await answerExit(verify, 1);
    await answerRunning(verify, true);
    const busyBeforeVerifyCleanup = h.runner.busySlots(ID);
    verify.terminateAnswer.resolve(CLEAN);
    await done;

    expect(startsBeforeCleanup).toBe(1);
    expect(agent.terminateCalls).toEqual([{ wait: true }]);
    expect(cleanupLinesAtVerifyStart).toEqual([
      { level: "info", message: expect.stringContaining("cleanup=clean") },
    ]);
    expect(h.starts.calls).toHaveLength(2);
    expect(verifyStart.spec).toMatchObject({
      withAgentKey: false,
      checksTar: VERIFY_TAR,
      run: VERIFY_RUN,
    });
    expect(h.readArgs).toEqual([
      { lessonDir: "lesson", checkId: HIDDEN_CHECK.id, only: TASK, except: null },
      { lessonDir: "lesson", checkId: HIDDEN_CHECK.id, only: null, except: TASK },
    ]);
    expect(followUp.firsts).toEqual([{ exitCode: 0, stdout: AGENT_STDOUT, truncated: false }]);
    expect(sink.lines.filter((line) => line.t === "started")).toHaveLength(1);
    expect(endLines(sink)).toEqual([
      { t: "end", end: "exit", exitCode: 1, stdout: "composed:verify said", truncated: false },
    ]);
    expect(busyBeforeVerifyCleanup).toEqual([0]);
    expect(verify.terminateCalls).toEqual([{ wait: true }]);
    expect(h.runner.busySlots(ID)).toEqual([]);
    const logged = h.logs.map((entry) => entry.message).join("\n");
    expect(logged).toContain("first-exit=0 agent=finished first-truncated=false");
    expect(logged).not.toContain("T39-TASK-LOG-MARK");
    expect(logged).not.toContain("T39-AGENT-LOG-MARK");
  });

  it("R-h2: ends a run whose switch cleanup is not clean as no-result between-cleanup and marks the start untrusted", async () => {
    const h = hiddenHarness();

    const { sink, done, agent } = await atSwitch(h, followUpOf("second"));
    agent.terminateAnswer.resolve({
      step: "observe",
      kind: "processes-left",
      exitCode: null,
      httpStatus: null,
    });
    await done;

    expect(h.starts.calls).toHaveLength(1);
    expect(agent.terminateCalls).toEqual([{ wait: true }]);
    expect(cleanupLogs(h)).toEqual([
      { level: "warn", message: expect.stringContaining("cleanup=processes-left") },
    ]);
    expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
    expect(endLogs(h).at(-1)?.message).toContain("reason=between-cleanup phase=between");
    expect(h.trust.marks).toMatchObject([{ start: SCRIPTED_START, busy: [0] }]);
    expect(h.trust.stops).toMatchObject([{ reason: "cleanup", start: SCRIPTED_START }]);
  });

  it("R-h3: ends a run in its verify exec at timeoutSec and cleans up the verify exec", async () => {
    const h = hiddenHarness();
    const { sink, done, agent } = await atVerifyStart(h);
    const verify = await adopt(h);
    verify.setupAnswer.resolve({ kind: "started" });
    await flush();

    await tick(HIDDEN_CHECK.timeoutSec * 1000);
    const busyBeforeVerifyCleanup = h.runner.busySlots(ID);
    verify.terminateAnswer.resolve(CLEAN);
    await done;

    expect(endLines(sink)).toEqual([{ t: "end", end: "timeout-kill" }]);
    expect(verify.terminateCalls).toEqual([{ wait: true }]);
    expect(agent.terminateCalls).toEqual([{ wait: true }]);
    expect(busyBeforeVerifyCleanup).toEqual([0]);
    expect(h.runner.busySlots(ID)).toEqual([]);
  });

  it("R-h4: ends with the follow-up's output when it asks for no verify", async () => {
    const h = hiddenHarness();

    const { sink, done, agent } = await atSwitch(h, followUpOf("end"));
    agent.terminateAnswer.resolve(CLEAN);
    await done;

    expect(h.starts.calls).toHaveLength(1);
    expect(agent.terminateCalls).toEqual([{ wait: true }]);
    expect(endLines(sink)).toEqual([
      { t: "end", end: "exit", exitCode: 0, stdout: "follow-up output", truncated: false },
    ]);
  });

  describe("never sends not-started after started when verify cannot start", () => {
    it("R-h5: ends container-ended when the verify exec's start finds the container not running", async () => {
      const h = hiddenHarness();
      const { sink, done } = await atVerifyStart(h);

      lastStart(h).reject(
        new CheckNotStartedError("container-not-running", "container-stopped", null),
      );
      await done;

      expect(endLines(sink)).toEqual([{ t: "end", end: "container-ended" }]);
      expect(h.trust.marks).toEqual([]);
    });

    it("R-h5: ends no-result and marks nothing when the verify exec's create fails", async () => {
      const h = hiddenHarness();
      const { sink, done } = await atVerifyStart(h);

      lastStart(h).reject(new CheckNotStartedError("exec-create", "inspect", new Error("x")));
      await done;

      expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
      expect(h.trust.marks).toEqual([]);
      expect(h.trust.stops).toEqual([]);
    });

    it("R-h5: ends no-result and marks the verify start untrusted when its exec start fails after it was sent", async () => {
      const h = hiddenHarness();
      const { sink, done } = await atVerifyStart(h);

      lastStart(h).sendExecStart();
      lastStart(h).reject(new CheckNotStartedError("exec-start", "exec-start", new Error("x")));
      await done;

      expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
      expect(h.trust.marks).toMatchObject([{ start: VERIFY_START }]);
      expect(h.trust.stops).toMatchObject([{ reason: "exec-start", start: VERIFY_START }]);
    });

    it("R-h5: ends no-result internal when the verify exec's setup throws", async () => {
      const h = hiddenHarness();
      const { sink, done } = await atVerifyStart(h);
      const verify = await adopt(h);

      verify.setupAnswer.reject(new Error("setup broke"));
      await flush();
      verify.terminateAnswer.resolve(CLEAN);
      await done;

      expect(endLines(sink)).toEqual([{ t: "end", end: "no-result" }]);
      expect(endLogs(h).at(-1)).toEqual({
        level: "error",
        message: expect.stringContaining("reason=internal"),
      });
    });
  });

  it("R-h6: terminates a verify exec whose start answers after the run ended", async () => {
    const h = hiddenHarness();
    const { sink, done } = await atVerifyStart(h);

    sink.closeByCaller();
    await flush();
    const verify = await adopt(h);
    const busyBeforeVerifyCleanup = h.runner.busySlots(ID);
    verify.terminateAnswer.resolve(CLEAN);
    await done;

    expect(verify.terminateCalls).toEqual([{ wait: true }]);
    expect(busyBeforeVerifyCleanup).toEqual([0]);
    expect(h.runner.busySlots(ID)).toEqual([]);
  });

  it("R-h7: hands an agent exit with an unknown container state to the follow-up", async () => {
    const h = hiddenHarness();
    const followUp = followUpOf("end");
    const { sink, done } = await begin(h, HIDDEN_CHECK, KEY, hiddenTarget(followUp));
    const agent = await adopt(h);
    agent.setupAnswer.resolve({ kind: "started" });
    await flush();
    agent.stdoutText = { text: AGENT_STDOUT, truncated: false };
    agent.endedAnswer.resolve("eof");
    await flush();

    await answerExit(agent, 0);
    await answerRunning(agent, new Error("inspect failed"));
    agent.terminateAnswer.resolve(CLEAN);
    await done;

    expect(followUp.firsts).toEqual([{ exitCode: 0, stdout: AGENT_STDOUT, truncated: false }]);
    expect(endLines(sink)).toEqual([
      { t: "end", end: "exit", exitCode: 0, stdout: "follow-up output", truncated: false },
    ]);
  });
});
