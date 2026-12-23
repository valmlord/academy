import { Writable } from "node:stream";
import { CheckRunner } from "../../src/checks/runner.js";
import { CourseLessons } from "../../src/course/lessons.js";
import { type AppDeps, type BuiltApp, buildApp } from "../../src/http/app.js";
import { IdleTracker } from "../../src/idle.js";
import { KeyedMutex } from "../../src/lock.js";
import {
  fanOutStopHooks,
  type ManagerOptions,
  type ServiceLog,
  WorkspaceManager,
} from "../../src/manager.js";
import type { CheckProcess, CheckStartSpec } from "../../src/runtime.js";
import { TerminalRegistry } from "../../src/terminal/registry.js";
import { type ScriptedStartCheck, scriptedStartCheck } from "./fake-check.js";
import { FakeRuntime } from "./fake-runtime.js";

// `buildApp` over a manager on the in-memory runtime, with the pino output captured, for the HTTP unit tests.

export const TEST_SECRET = "s3cret-canary-0123456789abcdef-XYZ";
export const AUTHORIZED = { authorization: `Bearer ${TEST_SECRET}` };
export const INSTANCE = "local";
export const T0 = Date.parse("2026-11-03T10:00:00Z");
export const LESSON_IMAGE = "academy-workspace:dev";

export const TEST_COURSE = new CourseLessons([
  {
    courseId: "course-a",
    lessonId: "with-workspace",
    lessonDir: "course-a/01-basics/01-with-workspace",
    workspace: { image: LESSON_IMAGE, starter: "starter" },
    commandChecks: [{ id: "verify", run: "sh verify.sh", timeoutSec: 30 }],
    rubricChecks: [],
    hiddenTaskChecks: [],
  },
  {
    courseId: "course-a",
    lessonId: "theory-only",
    lessonDir: "course-a/01-basics/02-theory-only",
    workspace: null,
    commandChecks: [],
    rubricChecks: [],
    hiddenTaskChecks: [],
  },
]);

export interface TestApp extends BuiltApp {
  runtime: FakeRuntime;
  manager: WorkspaceManager;
  terminals: TerminalRegistry;
  /** The runner `testApp` built; with the `runner` override the route uses that one instead. */
  runner: CheckRunner;
  mutex: KeyedMutex;
  /** Every line the default manager logged. */
  managerLogs: string[];
  /** Scripted starts that inspect the in-memory runtime's current start; the runner's with `scriptedStarts`. */
  starts: ScriptedStartCheck;
  /** Every line the terminal registry and its sessions logged. */
  terminalLogs: string[];
  /** Everything pino wrote so far, as the sink received it. */
  logs: () => string;
}

export interface TestAppOverrides extends Partial<Pick<AppDeps, "manager">> {
  /** The default manager's course read; ignored with `manager`. */
  readCourse?: ManagerOptions["readCourse"];
  /** The runner's startCheck; the in-memory runtime starts no check. */
  startCheck?: (spec: CheckStartSpec) => Promise<CheckProcess>;
  /** The runner starts through `starts`; ignored with `startCheck`. */
  scriptedStarts?: boolean;
  readChecksTar?: (lessonDir: string) => Promise<Buffer>;
  runner?: AppDeps["checks"]["runner"];
  /** The clock of the default manager and its idle tracker. */
  now?: () => number;
  /** Registers the transcript routes over these deps; without them the routes answer 404. */
  transcripts?: AppDeps["transcripts"];
}

export function testApp(overrides: TestAppOverrides = {}): TestApp {
  const runtime = new FakeRuntime(INSTANCE);
  const now = overrides.now ?? ((): number => T0);
  const chunks: string[] = [];
  const logStream = new Writable({
    decodeStrings: false,
    write(chunk: unknown, _encoding, callback): void {
      chunks.push(Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk));
      callback();
    },
  });
  const mutex = new KeyedMutex();
  const readCourse = overrides.readCourse ?? (async () => TEST_COURSE);
  const managerLogs: string[] = [];
  const managerLog: ServiceLog = {
    info: (line) => managerLogs.push(line),
    warn: (line) => managerLogs.push(line),
  };
  // The manager, the registry and the runner know each other, as in the service; the hooks run only once a stop
  // does.
  const stopHooks = fanOutStopHooks(() => [terminals, runner], managerLog);
  const manager =
    overrides.manager ??
    new WorkspaceManager({
      runtime,
      readCourse,
      instance: INSTANCE,
      imageOverride: null,
      tracker: new IdleTracker({ stopMinutes: 30, warningMinutes: 5, now }),
      mutex,
      log: managerLog,
      now,
      stopHooks,
    });
  const terminalLogs: string[] = [];
  const terminals = new TerminalRegistry({
    runtime,
    workspaces: manager,
    mutex,
    instance: INSTANCE,
    shell: "/bin/sh",
    scrollbackLines: 1000,
    log: { info: (line) => terminalLogs.push(line), warn: (line) => terminalLogs.push(line) },
  });
  const starts = scriptedStartCheck({ startOf: (key) => runtime.currentStart(key) });
  const defaultStartCheck =
    overrides.scriptedStarts === true
      ? starts.startCheck
      : (spec: CheckStartSpec) => runtime.startCheck(spec);
  const runner = new CheckRunner({
    startCheck: overrides.startCheck ?? defaultStartCheck,
    mutex,
    lockKey: (key) => manager.lockKey(key),
    touch: (key) => manager.touchFromCheck(key),
    readChecksTar: overrides.readChecksTar ?? (async () => Buffer.alloc(0)),
    instance: INSTANCE,
    trust: manager,
  });
  const built = buildApp({
    secret: TEST_SECRET,
    manager,
    settings: {
      idleStopMinutes: 30,
      idleWarningMinutes: 5,
      startSlowSeconds: 10,
      hasAgentApiKey: false,
    },
    limits: { nanoCpus: 2_000_000_000, memoryBytes: 2 * 1024 ** 3, pidsLimit: 512 },
    terminals,
    checks: {
      runner: overrides.runner ?? runner,
      readCourse,
      agentApiKey: null,
      mentor: { model: "claude-sonnet-5-5", budgetUsd: "1.00" },
    },
    transcripts: overrides.transcripts,
    logStream,
  });
  return {
    ...built,
    runtime,
    manager,
    terminals,
    runner,
    mutex,
    managerLogs,
    starts,
    terminalLogs,
    logs: () => chunks.join(""),
  };
}
