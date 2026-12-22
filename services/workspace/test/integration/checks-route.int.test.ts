import { once } from "node:events";
import { rm } from "node:fs/promises";
import type { Socket } from "node:net";
import { Writable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CheckRunner, checksTarReader } from "../../src/checks/runner.js";
import { readCourseById } from "../../src/course/lessons.js";
import { CLEANUP_EXIT_KINDS } from "../../src/docker/check-process.js";
import { DockerEngine } from "../../src/docker/engine.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import type { ExecInspect } from "../../src/docker/schemas.js";
import { buildApp } from "../../src/http/app.js";
import { checkUid, type WorkspaceKey, workspaceId, workspaceNames } from "../../src/identity.js";
import { IdleTracker } from "../../src/idle.js";
import { KeyedMutex } from "../../src/lock.js";
import { fanOutStopHooks, type ServiceLog, WorkspaceManager } from "../../src/manager.js";
import type { CheckProcess, CleanupResult, CleanupStepKind } from "../../src/runtime.js";
import { TerminalRegistry } from "../../src/terminal/registry.js";
import { deferred } from "../support/fake-check.js";
import { TEST_LABEL } from "../support/sweep-predicate.js";
import {
  type Capped,
  type CheckStream,
  CLEANUP_LINE_CAP_MS,
  checksCourseRoot,
  END_CAP_MS,
  GATE_CAP_MS,
  graderLeft,
  graderSeen,
  PUT_CAP_MS,
  pollUntil,
  RESPONSE_CAP_MS,
  readCheckStream,
  SLOT_FREE_CAP_MS,
  STARTED_CAP_MS,
  type StreamLine,
  slotOf,
  valueOrFail,
  withCap,
} from "./check-stream.js";
import { docker, inspectObject, TEST_IMAGE } from "./docker-cli.js";
import { TEST_LIMITS } from "./fixtures.js";
import { onCleanup, useTestInstance } from "./harness.js";

// Each test builds its own stack: its `startCheck` count, read gate and logs are its own, and a `stopAll` closes the
// runner for good.

const { instance } = useTestInstance("checks-route.int.test.ts");

const SECRET = "i-checks-secret-0123456789abcdef-0123";
const AUTHORIZED = { authorization: `Bearer ${SECRET}` };
const COURSE_ID = "sample-course";
const LESSON_ID = "with-workspace";
const LOG_POLL_MS = 100;
const SLOW_TIMEOUT_MS = 10_000;
const PAIR_SLEEP_MS = 10_000;
const PINO_WARN = 40;

const PASS_TIMEOUT_MS = 110_000;
const TIMEOUT_TEST_TIMEOUT_MS = 160_000;
const PAIR_TEST_TIMEOUT_MS = 160_000;
const ABORT_TEST_TIMEOUT_MS = 140_000;
const ABORT_READ_TEST_TIMEOUT_MS = 105_000;
const STOP_TEST_TIMEOUT_MS = 150_000;
const STOP_ALL_TEST_TIMEOUT_MS = 160_000;
const TRUST_RESTART_TEST_TIMEOUT_MS = 140_000;
// Sum of the caps the test waits on, plus 15 s: MARGIN 10 + PUT 30 + RESPONSE 5 + STARTED 20 + END 10
// + CLEANUP_LINE 35 + stop poll (PUT) 30 + RESPONSE 5 + END 10 = 155 s.
const TRUST_CLEANUP_TEST_TIMEOUT_MS = 170_000;
// Sum of the caps the test waits on, plus 15 s: MARGIN 10 + PUT 30 + RESPONSE 5 + STARTED 20 + END 10 + CLEANUP_LINE 35
// (the plant, at most one exec and 5 s, and the observer, about 5 s, run inside it) + stop poll (PUT) 30 + RESPONSE 5
// + END 10 = 155 s.
const TRUST_OBSERVER_TEST_TIMEOUT_MS = 170_000;

const pinoLineSchema = z.looseObject({ level: z.number(), msg: z.string().optional() });

interface LogEntry {
  level: number;
  msg: string;
}

interface ReadGate {
  isArmed: boolean;
  entered: Promise<void>;
  release: () => void;
  pass: () => Promise<void>;
}

/** Holds the route's course read while armed, so a test can abort a run before it took a slot (#196 F10). */
function readGate(): ReadGate {
  const entered = deferred();
  const released = deferred();
  const gate: ReadGate = {
    isArmed: false,
    entered: entered.promise,
    release: () => released.resolve(),
    pass: async () => {
      if (!gate.isArmed) return;
      entered.resolve();
      await released.promise;
    },
  };
  return gate;
}

interface Stack {
  app: FastifyInstance;
  base: string;
  runner: CheckRunner;
  gate: ReadGate;
  startCalls: () => number;
  checkLogs: () => LogEntry[];
  /** Every line the manager, the registry and the stop hooks logged. */
  managerLogs: () => string[];
  /**
   * Every pino chunk and manager line in the order written. The service writes both through one logger (main.ts), the
   * test through two sinks; this keeps their order.
   */
  timeline: () => string[];
  socketsClosed: Promise<void>[];
  controllers: AbortController[];
}

function keyFor(userId: string): WorkspaceKey {
  return { userId, courseId: COURSE_ID, lessonId: LESSON_ID };
}

function workspacePath(key: WorkspaceKey): string {
  return `/v1/users/${key.userId}/courses/${key.courseId}/lessons/${key.lessonId}/workspace`;
}

function idOf(key: WorkspaceKey): string {
  return workspaceId(instance, key);
}

/**
 * Each member is delegated by name, not spread: the CheckProcess contract does not promise its methods are own
 * properties, and a spread copies only own ones. Only the result is replaced, by the cleanup-step result the real code
 * gives for the script exit that names the kind, because no measured way makes the real cleanup script exit non-zero
 * deterministically (I-trust-observer makes the observer's result non-clean with a plant, which gives no cleanup-step
 * kind); the kinds themselves are #199's and tested there.
 */
function withCleanupKind(checkProcess: CheckProcess, kind: CleanupStepKind): CheckProcess {
  const exitCode = scriptExitCodeOf(kind);
  let relabelled: Promise<CleanupResult> | undefined;
  return {
    setup: checkProcess.setup,
    ended: checkProcess.ended,
    stdout: () => checkProcess.stdout(),
    exitStatus: () => checkProcess.exitStatus(),
    isContainerRunning: () => checkProcess.isContainerRunning(),
    terminate: (options) =>
      (relabelled ??= checkProcess.terminate(options).then(
        (): CleanupResult => ({
          step: "cleanup",
          kind,
          exitCode,
          httpStatus: null,
        }),
      )),
  };
}

/**
 * The cleanup script's exit code for `kind` in `CLEANUP_EXIT_KINDS`. A kind no exit names is refused rather than given
 * a guessed exit code and status.
 */
function scriptExitCodeOf(kind: CleanupStepKind): number {
  for (const [exitCode, named] of CLEANUP_EXIT_KINDS) {
    if (named === kind) return exitCode;
  }
  throw new Error(`withCleanupKind: no cleanup script exit names the kind ${kind}`);
}

type PlantOutcome = "not fired" | "started" | "seen" | "not seen" | `failed: ${string}`;

/**
 * Runs `plant` once, when the cleanup exec is seen exited 0, before `terminate` goes on. The observer's create comes
 * after that answer, and a terminate with no observer step still gets the plant, so a test fails on what the observer
 * finds, not on a plant that never ran. The plant's outcome is kept, never thrown: a throw here would turn into a
 * cleanup inspect failure.
 */
class PlantAfterCleanupEngine extends DockerEngine {
  /** Resolves true when the planted process was listed. */
  plant: (() => Promise<boolean>) | null = null;
  /**
   * `not fired`: no cleanup exec was seen exited 0. `started`: the plant is still running; if it hangs, the product's
   * 30 s cleanup wait gives up first. Any other value: the plant finished.
   */
  plantOutcome: PlantOutcome = "not fired";
  #cleanupExecId: string | null = null;

  override async createExec(
    containerId: string,
    body: Parameters<DockerEngine["createExec"]>[1],
  ): Promise<string> {
    const execId = await super.createExec(containerId, body);
    if (body.Cmd[3] === "academy-cleanup") this.#cleanupExecId = execId;
    return execId;
  }

  override async inspectExec(execId: string): Promise<ExecInspect> {
    const answer = await super.inspectExec(execId);
    const plant = this.plant;
    const isCleanupExit0 =
      execId === this.#cleanupExecId && !answer.Running && answer.ExitCode === 0;
    if (plant === null || !isCleanupExit0) return answer;
    this.plant = null;
    this.plantOutcome = "started";
    try {
      this.plantOutcome = (await plant()) ? "seen" : "not seen";
    } catch (error: unknown) {
      this.plantOutcome = `failed: ${String(error)}`;
    }
    return answer;
  }
}

async function buildStack(
  options: { cleanupKind?: CleanupStepKind; engine?: DockerEngine } = {},
): Promise<Stack> {
  const root = await checksCourseRoot();
  const runtime = new DockerRuntime({
    engine: options.engine ?? new DockerEngine(),
    instance,
    courseRoot: root,
    limits: TEST_LIMITS,
    agentApiKey: null,
  });
  const mutex = new KeyedMutex();
  const managerLines: string[] = [];
  const timeline: string[] = [];
  const log: ServiceLog = {
    info: (line) => {
      managerLines.push(line);
      timeline.push(line);
    },
    warn: (line) => {
      managerLines.push(line);
      timeline.push(line);
    },
  };
  const readCourse = (courseId: string) => readCourseById(root, courseId);
  const manager = new WorkspaceManager({
    runtime,
    readCourse,
    instance,
    imageOverride: TEST_IMAGE,
    tracker: new IdleTracker({ stopMinutes: 30, warningMinutes: 5, now: Date.now }),
    mutex,
    log,
    now: Date.now,
    stopHooks: fanOutStopHooks(() => [terminals, runner], log),
  });
  const terminals = new TerminalRegistry({
    runtime,
    workspaces: manager,
    mutex,
    instance,
    shell: "/bin/sh",
    scrollbackLines: 1000,
    log,
  });
  let startCalls = 0;
  const runner = new CheckRunner({
    startCheck: async (spec) => {
      startCalls += 1;
      const checkProcess = await runtime.startCheck(spec);
      const { cleanupKind } = options;
      return cleanupKind === undefined ? checkProcess : withCleanupKind(checkProcess, cleanupKind);
    },
    mutex,
    lockKey: (key) => manager.lockKey(key),
    touch: (key) => manager.touchFromCheck(key),
    readChecksTar: checksTarReader(root),
    instance,
    trust: manager,
  });
  const gate = readGate();
  const chunks: string[] = [];
  const logStream = new Writable({
    decodeStrings: false,
    write(chunk: unknown, _encoding, callback): void {
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      chunks.push(text);
      timeline.push(text);
      callback();
    },
  });
  const { app } = buildApp({
    secret: SECRET,
    manager,
    settings: {
      idleStopMinutes: 30,
      idleWarningMinutes: 5,
      startSlowSeconds: 10,
      hasAgentApiKey: false,
    },
    limits: TEST_LIMITS,
    terminals,
    checks: {
      runner,
      readCourse: async (courseId) => {
        await gate.pass();
        return readCourse(courseId);
      },
      agentApiKey: null,
      mentor: { model: "claude-sonnet-5-5", budgetUsd: "1.00" },
    },
    logStream,
  });
  const socketsClosed: Promise<void>[] = [];
  app.server.on("connection", (socket: Socket) => {
    socketsClosed.push(once(socket, "close").then(() => undefined));
  });
  const controllers: AbortController[] = [];
  onCleanup(async () => {
    // Abort first: a red test's open stream would hold `app.close()` until the hook timeout.
    for (const controller of controllers) controller.abort();
    runner.stopAll();
    terminals.closeAll();
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  return {
    app,
    base,
    runner,
    gate,
    startCalls: () => startCalls,
    checkLogs: () =>
      chunks
        .join("")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => pinoLineSchema.parse(JSON.parse(line)))
        .flatMap((line) =>
          line.msg?.startsWith("check ") === true ? [{ level: line.level, msg: line.msg }] : [],
        ),
    managerLogs: () => [...managerLines],
    timeline: () => [...timeline],
    socketsClosed,
    controllers,
  };
}

async function put(stack: Stack, key: WorkspaceKey): Promise<string> {
  const answer = valueOrFail(
    await withCap(
      stack.app.inject({ method: "PUT", url: workspacePath(key), headers: AUTHORIZED }),
      PUT_CAP_MS,
    ),
    "PUT",
  );
  expect(answer.statusCode, "PUT status").toBe(200);
  const name = workspaceNames(instance, idOf(key)).container;
  const inspected = await inspectObject("container", name);
  expect(inspected?.labels[TEST_LABEL.instance], "the container's instance label").toBe(instance);
  return inspected?.id ?? name;
}

interface Run {
  response: Promise<Capped<Response>>;
  controller: AbortController;
}

function startRun(stack: Stack, key: WorkspaceKey, checkId: string): Run {
  const controller = new AbortController();
  stack.controllers.push(controller);
  const response = withCap(
    fetch(`${stack.base}${workspacePath(key)}/checks/${checkId}/run`, {
      method: "POST",
      headers: AUTHORIZED,
      signal: controller.signal,
    }),
    RESPONSE_CAP_MS,
  );
  return { response, controller };
}

async function openRun(
  stack: Stack,
  key: WorkspaceKey,
  checkId: string,
): Promise<{ stream: CheckStream; controller: AbortController }> {
  const run = startRun(stack, key, checkId);
  const response = valueOrFail(await run.response, `${checkId}: response headers`);
  expect(response.status, `${checkId}: response status`).toBe(200);
  return { stream: readCheckStream(response), controller: run.controller };
}

function isStarted(line: StreamLine): boolean {
  return line.t === "started";
}

function isEnd(line: StreamLine): boolean {
  return line.t === "end";
}

function withoutKeepalives(lines: readonly StreamLine[]): StreamLine[] {
  return lines.filter((line) => line.t !== "keepalive");
}

function endLogs(logs: readonly LogEntry[]): LogEntry[] {
  return logs.filter((entry) => entry.msg.includes(": end="));
}

function cleanupLogs(logs: readonly LogEntry[]): LogEntry[] {
  return logs.filter((entry) => entry.msg.includes(": cleanup="));
}

function logsWithCleanups(stack: Stack, count: number): Promise<LogEntry[]> {
  return pollUntil(
    () => stack.checkLogs(),
    (logs) => cleanupLogs(logs).length >= count,
    LOG_POLL_MS,
    CLEANUP_LINE_CAP_MS,
  );
}

function freeSlots(stack: Stack, key: WorkspaceKey): Promise<number[]> {
  return pollUntil(
    () => stack.runner.busySlots(idOf(key)),
    (slots) => slots.length === 0,
    LOG_POLL_MS,
    SLOT_FREE_CAP_MS,
  );
}

function trustStopLines(stack: Stack): string[] {
  return stack.managerLogs().filter((line) => line.startsWith("slot-trust stop: "));
}

function stoppedLines(stack: Stack): Promise<string[]> {
  return pollUntil(
    () => trustStopLines(stack).filter((line) => line.endsWith(": stopped")),
    (lines) => lines.length > 0,
    LOG_POLL_MS,
    PUT_CAP_MS,
  );
}

async function startedRun(
  stack: Stack,
  key: WorkspaceKey,
  checkId: string,
): Promise<{ stream: CheckStream; controller: AbortController }> {
  const run = await openRun(stack, key, checkId);
  expect(await run.stream.until(isStarted, STARTED_CAP_MS), `${checkId}: started`).toBe(true);
  return run;
}

describe("the check route on the real daemon", () => {
  it(
    "I-r-pass: a passing check answers started and its exit with the output, then a clean cleanup",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-pass");
      await put(stack, key);

      const { stream } = await startedRun(stack, key, "pass");
      expect(await stream.until(isEnd, END_CAP_MS), "end line").toBe(true);
      const logs = await logsWithCleanups(stack, 1);

      expect(withoutKeepalives(stream.lines())).toEqual([
        { t: "started" },
        { t: "end", end: "exit", exitCode: 0, stdout: "route-ok\n", truncated: false },
      ]);
      const messages = logs.map((entry) => entry.msg);
      const endAt = messages.findIndex((msg) => msg.includes(": end=exit "));
      const cleanupAt = messages.findIndex((msg) => msg.includes(": cleanup=clean "));
      expect(endAt, "end=exit logged").toBeGreaterThanOrEqual(0);
      expect(cleanupAt, "cleanup=clean logged after end=exit").toBeGreaterThan(endAt);
    },
    PASS_TIMEOUT_MS,
  );

  it(
    "I-r-exit: a failing check answers its exit code and output, and logs one cleanup",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-exit");
      await put(stack, key);

      const { stream } = await startedRun(stack, key, "fail");
      expect(await stream.until(isEnd, END_CAP_MS), "end line").toBe(true);
      const logs = await logsWithCleanups(stack, 1);

      expect(stream.lines().filter(isEnd)).toEqual([
        { t: "end", end: "exit", exitCode: 3, stdout: "three\n", truncated: false },
      ]);
      expect(cleanupLogs(logs)).toHaveLength(1);
    },
    PASS_TIMEOUT_MS,
  );

  it(
    "I-r-timeout: a check past its timeoutSec ends timeout-kill, frees its slot and leaves no grader",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-timeout");
      const containerId = await put(stack, key);

      const { stream } = await startedRun(stack, key, "slow");
      const isSeen = await graderSeen(containerId, checkUid(0), "sleep 4271");
      expect(isSeen, "the probe saw the grader").toBe(true);
      expect(stack.runner.busySlots(idOf(key))).toEqual([0]);
      expect(await stream.until(isEnd, SLOW_TIMEOUT_MS + END_CAP_MS), "end line").toBe(true);
      expect(withoutKeepalives(stream.lines())).toEqual([
        { t: "started" },
        { t: "end", end: "timeout-kill" },
      ]);
      const logs = await logsWithCleanups(stack, 1);
      expect(cleanupLogs(logs).map((entry) => entry.msg)).toEqual([
        expect.stringContaining(": cleanup=clean "),
      ]);
      expect(await freeSlots(stack, key)).toEqual([]);
      const slot = slotOf(endLogs(logs)[0]?.msg ?? "");
      expect(slot, "the end log line's slot").toBe(0);
      expect(await graderLeft(containerId, checkUid(slot ?? 0))).toEqual([]);
    },
    TIMEOUT_TEST_TIMEOUT_MS,
  );

  it(
    "I-r-pair: two runs of one workspace take two slots, both exit and leave no grader in either",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-pair");
      const containerId = await put(stack, key);

      const runs = await Promise.all([openRun(stack, key, "pair"), openRun(stack, key, "pair")]);
      const started = await Promise.all(
        runs.map(({ stream }) => stream.until(isStarted, STARTED_CAP_MS)),
      );
      expect(started, "both started").toEqual([true, true]);
      const seen = await Promise.all([
        graderSeen(containerId, checkUid(0), "sleep 10"),
        graderSeen(containerId, checkUid(1), "sleep 10"),
      ]);
      expect(seen, "the probes saw both graders").toEqual([true, true]);
      expect(stack.runner.busySlots(idOf(key))).toEqual([0, 1]);
      const ended = await Promise.all(
        runs.map(({ stream }) => stream.until(isEnd, PAIR_SLEEP_MS + END_CAP_MS)),
      );
      expect(ended, "both ended").toEqual([true, true]);
      for (const { stream } of runs) {
        expect(stream.lines().filter(isEnd)).toEqual([
          { t: "end", end: "exit", exitCode: 0, stdout: "pair-ok\n", truncated: false },
        ]);
      }
      const logs = await logsWithCleanups(stack, 2);
      const slots = endLogs(logs)
        .filter((entry) => entry.msg.includes(": end=exit "))
        .map((entry) => slotOf(entry.msg))
        .sort();
      expect(slots, "the end=exit log lines' slots").toEqual([0, 1]);
      expect(await freeSlots(stack, key)).toEqual([]);
      const left = await Promise.all(
        slots.map((slot) => graderLeft(containerId, checkUid(slot ?? 0))),
      );
      expect(left).toEqual([[], []]);
    },
    PAIR_TEST_TIMEOUT_MS,
  );

  it.each([
    { name: "POST W/stop", method: "POST", suffix: "/stop", status: 200, state: "exited" },
    { name: "DELETE W", method: "DELETE", suffix: "", status: 204, state: null },
  ] as const)(
    "I-r-stop, I-r-delete: a $name during a running check ends it service-stop and leaves the container $state",
    async ({ method, suffix, status, state }) => {
      const stack = await buildStack();
      const key = keyFor(`route-stop-${method.toLowerCase()}`);
      const containerId = await put(stack, key);

      const { stream } = await startedRun(stack, key, "long");
      const isSeen = await graderSeen(containerId, checkUid(0), "sleep 4272");
      expect(isSeen, "the probe saw the grader").toBe(true);
      expect(stack.runner.busySlots(idOf(key))).toEqual([0]);
      const stopped = valueOrFail(
        await withCap(
          stack.app.inject({ method, url: `${workspacePath(key)}${suffix}`, headers: AUTHORIZED }),
          PUT_CAP_MS,
        ),
        method,
      );
      expect(await stream.until(isEnd, END_CAP_MS), "end line").toBe(true);

      expect(stream.lines().at(-1)).toEqual({ t: "end", end: "service-stop" });
      expect(stopped.statusCode).toBe(status);
      const logs = await logsWithCleanups(stack, 1);
      expect(endLogs(logs).map((entry) => entry.msg)).toEqual([
        expect.stringContaining(
          "end=service-stop stage=none exit=none reason=workspace-stop phase=running",
        ),
      ]);
      expect(cleanupLogs(logs)).toHaveLength(1);
      expect(await freeSlots(stack, key)).toEqual([]);
      expect((await inspectObject("container", containerId))?.state ?? null).toBe(state);
    },
    STOP_TEST_TIMEOUT_MS,
  );

  it(
    "I-r-stopall: stopAll ends a running check service-stop, starts its cleanup, leaves the workspace running and closes the runner",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-stopall");
      const containerId = await put(stack, key);

      const { stream } = await startedRun(stack, key, "long");
      const isSeen = await graderSeen(containerId, checkUid(0), "sleep 4272");
      expect(isSeen, "the probe saw the grader").toBe(true);
      expect(stack.runner.busySlots(idOf(key))).toEqual([0]);
      expect(stack.startCalls()).toBe(1);
      stack.runner.stopAll();
      expect(await stream.until(isEnd, END_CAP_MS), "end line").toBe(true);
      const hasEnded = await pollUntil(
        () => stream.hasEnded(),
        (value) => value,
        LOG_POLL_MS,
        END_CAP_MS,
      );

      expect(stream.lines().at(-1)).toEqual({ t: "end", end: "service-stop" });
      expect(hasEnded, "the stream ended").toBe(true);
      const logs = await logsWithCleanups(stack, 1);
      const [end] = endLogs(logs);
      expect(end?.msg).toContain(
        "end=service-stop stage=none exit=none reason=shutdown phase=running",
      );
      const slot = slotOf(end?.msg ?? "");
      expect(slot, "the end log line's slot").toBe(0);
      expect(cleanupLogs(logs)).toEqual([
        { level: PINO_WARN, msg: expect.stringContaining(": cleanup=cleanup-started ") },
      ]);
      expect((await inspectObject("container", containerId))?.state).toBe("running");
      expect(await graderLeft(containerId, checkUid(slot ?? 0))).toEqual([]);

      const second = await openRun(stack, key, "pass");
      expect(await second.stream.until(isEnd, END_CAP_MS), "the second run's end line").toBe(true);
      expect(second.stream.lines()).toEqual([{ t: "end", end: "service-stop" }]);
      expect(stack.startCalls()).toBe(1);
    },
    STOP_ALL_TEST_TIMEOUT_MS,
  );

  it(
    "I-r-abort: a caller that goes away ends the run aborted, cleans its slot and leaves no grader",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-abort");
      const containerId = await put(stack, key);

      const { controller } = await startedRun(stack, key, "long");
      const isSeen = await graderSeen(containerId, checkUid(0), "sleep 4272");
      expect(isSeen, "the probe saw the grader").toBe(true);
      expect(stack.runner.busySlots(idOf(key))).toEqual([0]);
      controller.abort();
      const logs = await logsWithCleanups(stack, 1);

      const [end] = endLogs(logs);
      expect(end?.msg).toContain("end=aborted stage=none exit=none reason=caller-close");
      const slot = slotOf(end?.msg ?? "");
      expect(slot, "the end log line's slot").toBe(0);
      expect(cleanupLogs(logs).map((entry) => entry.msg)).toEqual([
        expect.stringContaining(": cleanup=clean "),
      ]);
      expect(await freeSlots(stack, key)).toEqual([]);
      expect(await graderLeft(containerId, checkUid(slot ?? 0))).toEqual([]);
    },
    ABORT_TEST_TIMEOUT_MS,
  );

  it(
    "I-r-abort-read: a caller gone during the course read ends the run aborted before any startCheck",
    async () => {
      const stack = await buildStack();
      const key = keyFor("route-abort-read");
      await put(stack, key);
      stack.gate.isArmed = true;

      const run = startRun(stack, key, "long");
      const entered = await withCap(stack.gate.entered, GATE_CAP_MS);
      expect(entered, "the course read was entered").toEqual({ ok: true, value: undefined });
      run.controller.abort();
      const closed = await withCap(Promise.all(stack.socketsClosed), GATE_CAP_MS);
      expect(closed, "the server socket closed").not.toBe("timed-out");
      stack.gate.release();
      const logs = await pollUntil(
        () => stack.checkLogs(),
        (entries) => endLogs(entries).length > 0,
        LOG_POLL_MS,
        END_CAP_MS,
      );

      expect(endLogs(logs).map((entry) => entry.msg)).toEqual([
        expect.stringContaining("end=aborted stage=none exit=none reason=caller-close"),
      ]);
      expect(cleanupLogs(logs)).toEqual([]);
      expect(stack.startCalls()).toBe(0);

      stack.gate.isArmed = false;
      const { stream } = await startedRun(stack, key, "pass");
      expect(await stream.until(isEnd, END_CAP_MS), "the pass run's end line").toBe(true);
      const after = await pollUntil(
        () => stack.checkLogs(),
        (entries) => endLogs(entries).length > 1,
        LOG_POLL_MS,
        END_CAP_MS,
      );
      expect(stream.lines().filter(isEnd)).toMatchObject([{ end: "exit", exitCode: 0 }]);
      expect(slotOf(endLogs(after)[1]?.msg ?? ""), "the pass run's slot").toBe(0);
      expect(stack.startCalls()).toBe(1);
    },
    ABORT_READ_TEST_TIMEOUT_MS,
  );
});

const CONTAINER_NOT_RUNNING: StreamLine = {
  t: "end",
  end: "not-started",
  stage: "container-not-running",
};

describe("slot trust on the real daemon", () => {
  it(
    "I-trust-restart: two concurrent runs after a service restart stop the container once and end without starting",
    async () => {
      const first = await buildStack();
      const key = keyFor("trust-restart");
      const containerId = await put(first, key);
      const restarted = await buildStack();

      const runs = await Promise.all([
        openRun(restarted, key, "pass"),
        openRun(restarted, key, "pass"),
      ]);
      const ended = await Promise.all(runs.map(({ stream }) => stream.until(isEnd, END_CAP_MS)));
      expect(ended, "both end lines").toEqual([true, true]);
      const ends = runs.map(({ stream }) => stream.lines().filter(isEnd));
      expect(ends).toContainEqual([CONTAINER_NOT_RUNNING]);
      for (const lines of ends) {
        expect([[CONTAINER_NOT_RUNNING], [{ t: "end", end: "service-stop" }]]).toContainEqual(
          lines,
        );
      }
      expect(await stoppedLines(restarted), "a stopped line").not.toEqual([]);
      expect(trustStopLines(restarted)).toEqual([
        `slot-trust stop: ${idOf(key)} (start-unrecorded): stopped`,
      ]);
      expect((await inspectObject("container", containerId))?.state).toBe("exited");
      const third = await openRun(restarted, key, "pass");
      expect(await third.stream.until(isEnd, END_CAP_MS), "the third run's end line").toBe(true);
      expect(third.stream.lines().filter(isEnd)).toEqual([CONTAINER_NOT_RUNNING]);
      expect(trustStopLines(restarted)).toHaveLength(1);
    },
    TRUST_RESTART_TEST_TIMEOUT_MS,
  );

  it(
    "I-trust-cleanup: a cleanup result other than clean stops the container, and the next run ends container-not-running",
    async () => {
      const stack = await buildStack({ cleanupKind: "files-left" });
      const key = keyFor("trust-cleanup");
      const containerId = await put(stack, key);

      const { stream } = await startedRun(stack, key, "pass");
      expect(await stream.until(isEnd, END_CAP_MS), "end line").toBe(true);
      expect(stream.lines().filter(isEnd)).toMatchObject([{ end: "exit", exitCode: 0 }]);
      const logs = await logsWithCleanups(stack, 1);

      expect(cleanupLogs(logs)).toEqual([
        { level: PINO_WARN, msg: expect.stringContaining(": cleanup=files-left ") },
      ]);
      expect(await stoppedLines(stack), "a stopped line").toEqual([
        `slot-trust stop: ${idOf(key)} (cleanup): stopped`,
      ]);
      expect((await inspectObject("container", containerId))?.state).toBe("exited");
      const second = await openRun(stack, key, "pass");
      expect(await second.stream.until(isEnd, END_CAP_MS), "the second run's end line").toBe(true);
      expect(second.stream.lines().filter(isEnd)).toEqual([CONTAINER_NOT_RUNNING]);
    },
    TRUST_CLEANUP_TEST_TIMEOUT_MS,
  );

  it(
    "I-trust-observer: a slot-uid process planted after a cleanup exit 0 is found by the observer, stops the container, and the next run ends container-not-running",
    async () => {
      const engine = new PlantAfterCleanupEngine();
      const stack = await buildStack({ engine });
      const key = keyFor("trust-observer");
      const containerId = await put(stack, key);
      const uid = checkUid(0);
      engine.plant = async () => {
        await docker(["exec", "-d", "-u", `${uid}:${uid}`, containerId, "sleep", "300"]);
        return graderSeen(containerId, uid, "sleep 300");
      };
      const cleanupLine = `check ${idOf(key)} slot=0 check=pass: cleanup=processes-left step=observe http=none exit=4`;
      const stopLine = `slot-trust stop: ${idOf(key)} (cleanup): stopped`;

      const { stream } = await startedRun(stack, key, "pass");
      expect(await stream.until(isEnd, END_CAP_MS), "end line").toBe(true);
      expect(withoutKeepalives(stream.lines()), "the planted run's stream").toEqual([
        { t: "started" },
        { t: "end", end: "exit", exitCode: 0, stdout: "route-ok\n", truncated: false },
      ]);
      const logs = await logsWithCleanups(stack, 1);

      expect(engine.plantOutcome, "the plant's outcome after the cleanup exit 0").toBe("seen");
      expect(cleanupLogs(logs), "the observer's cleanup line").toEqual([
        { level: PINO_WARN, msg: cleanupLine },
      ]);
      expect(await stoppedLines(stack), "the cleanup stop line").toEqual([stopLine]);
      const order = stack.timeline().flatMap((entry) => {
        if (entry.includes(cleanupLine)) return ["cleanup"];
        if (entry === stopLine) return ["stop"];
        return [];
      });
      expect(order, "the stop after the cleanup line").toEqual(["cleanup", "stop"]);
      const next = await openRun(stack, key, "pass");
      expect(await next.stream.until(isEnd, END_CAP_MS), "the next run's end line").toBe(true);
      expect(next.stream.lines().filter(isEnd), "the next run ends container-not-running").toEqual([
        CONTAINER_NOT_RUNNING,
      ]);
    },
    TRUST_OBSERVER_TEST_TIMEOUT_MS,
  );
});
