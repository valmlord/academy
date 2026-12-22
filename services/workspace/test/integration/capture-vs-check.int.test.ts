import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import type { CheckEndLine, CheckLine } from "../../src/checks/lines.js";
import { CheckRunner, checksTarReader } from "../../src/checks/runner.js";
import { readCourseById } from "../../src/course/lessons.js";
import { DockerEngine } from "../../src/docker/engine.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import { type WorkspaceKey, workspaceId } from "../../src/identity.js";
import { IdleTracker } from "../../src/idle.js";
import { KeyedMutex } from "../../src/lock.js";
import { type ServiceLog, WorkspaceManager } from "../../src/manager.js";
import type { CheckProcess } from "../../src/runtime.js";
import { type CaptureResult, TranscriptCapture } from "../../src/transcripts/capture.js";
import { TranscriptStore } from "../../src/transcripts/store.js";
import { deferred } from "../support/fake-check.js";
import { heldFirstWrite } from "../support/held-write.js";
import {
  checksCourseRoot,
  END_CAP_MS,
  PUT_CAP_MS,
  pollUntil,
  STARTED_CAP_MS,
  valueOrFail,
  withCap,
} from "./check-stream.js";
import { docker, inspectObject, TEST_IMAGE } from "./docker-cli.js";
import { TEST_LIMITS } from "./fixtures.js";
import { onCleanup, useTestInstance } from "./harness.js";

// #462: a transcript capture must not hold the Docker lock a check of the same workspace needs. Each test holds a
// capture's archive read by holding its first file write, so Docker fills the socket and stops sending, and then
// lets a check reach one phase while the read is held. The wraps around the check process only order two real
// events (the read is held before the call is sent); the calls, the lock and the archive are real Docker.
// This file uses only APIs that exist before #462, so the same file runs red on the code before it.

const { instance } = useTestInstance("capture-vs-check.int.test.ts");

const COURSE_ID = "sample-course";
const LESSON_ID = "with-workspace";
const PROJECTS = "/workspace/home/.claude/projects";
const SESSION_ID = "7d1a3c5e-0f2b-4a6c-9e8d-1b3f5a7c9e01";
const SESSION_LINE = '{"type":"fixture","text":"kept before the bulk"}';
/**
 * Docker sends entries in name order, so the kept file under `a-proj` comes first and this file after it: 64 MiB
 * behind a held write is more than the socket and the daemon buffer, so the read holds Docker's lock.
 */
const BULK_MIB = 64;
/** After the first write was entered, the time Docker needs to fill the socket and stop sending. */
const FILL_MS = 1_000;
/** The capture's first write: its open, the helper's create and the first bytes. */
const ENTERED_CAP_MS = 15_000;
/** A call that does not wait for the held read answers well within this. */
const HELD_CAP_MS = 5_000;
/** I-462-control: a call that waits for the read is still pending after this. */
const CONTROL_WAIT_MS = 3_000;
/** I-462-control: once the read is destroyed, Docker releases the lock and the call answers. */
const AFTER_DESTROY_CAP_MS = 15_000;
/**
 * The settling after a hold is released: the read, the commit and the container removal. The caps of one test do
 * not fit in the 60 s test timeout together; this one is kept low enough that a red run whose PUT and entered wait
 * take what they did when measured (red runs 6.6-9.7 s in all) ends on a cap's failure text, not the timeout's.
 */
const SETTLE_CAP_MS = 20_000;
const SLOT_POLL_MS = 100;

interface Stack {
  runtime: DockerRuntime;
  engine: DockerEngine;
  manager: WorkspaceManager;
  runner: CheckRunner;
  courseRoot: string;
  managerLines: string[];
}

/** `wrap` gets each check process the runtime started and returns what the runner uses. */
async function buildStack(wrap: (checkProcess: CheckProcess) => CheckProcess): Promise<Stack> {
  const courseRoot = await checksCourseRoot();
  const engine = new DockerEngine();
  const runtime = new DockerRuntime({
    engine,
    instance,
    courseRoot,
    limits: TEST_LIMITS,
    agentApiKey: null,
  });
  const mutex = new KeyedMutex();
  const managerLines: string[] = [];
  const log: ServiceLog = {
    info: (line) => managerLines.push(line),
    warn: (line) => managerLines.push(line),
  };
  const manager = new WorkspaceManager({
    runtime,
    readCourse: (courseId) => readCourseById(courseRoot, courseId),
    instance,
    imageOverride: TEST_IMAGE,
    tracker: new IdleTracker({ stopMinutes: 30, warningMinutes: 5, now: Date.now }),
    mutex,
    log,
    now: Date.now,
  });
  const runner = new CheckRunner({
    startCheck: async (spec) => wrap(await runtime.startCheck(spec)),
    mutex,
    lockKey: (key) => manager.lockKey(key),
    touch: (key) => manager.touchFromCheck(key),
    readChecksTar: checksTarReader(courseRoot),
    instance,
    trust: manager,
  });
  onCleanup(async () => {
    runner.stopAll();
    await rm(courseRoot, { recursive: true, force: true });
  });
  return { runtime, engine, manager, runner, courseRoot, managerLines };
}

/** Delays `member` of every check process until `gate` resolves; everything else is delegated unchanged. */
function gatedAt(member: "isContainerRunning" | "terminate", gate: Promise<void>) {
  return (checkProcess: CheckProcess): CheckProcess => ({
    setup: checkProcess.setup,
    ended: checkProcess.ended,
    stdout: () => checkProcess.stdout(),
    exitStatus: () => checkProcess.exitStatus(),
    isContainerRunning: async () => {
      if (member === "isContainerRunning") await gate;
      return checkProcess.isContainerRunning();
    },
    terminate: async (options) => {
      if (member === "terminate") await gate;
      return checkProcess.terminate(options);
    },
  });
}

function keyFor(userId: string): WorkspaceKey {
  return { userId, courseId: COURSE_ID, lessonId: LESSON_ID };
}

/** A running workspace whose session tree holds one session file and then the bulk. */
async function workspaceWithTree(stack: Stack, key: WorkspaceKey): Promise<string> {
  const view = valueOrFail(await withCap(stack.manager.ensure(key), PUT_CAP_MS), "PUT");
  const containerId = view.workspace.containerId;
  if (containerId === null) return expect.unreachable("PUT gave no container");
  const tree = [
    `mkdir -p ${PROJECTS}/a-proj ${PROJECTS}/z-bulk`,
    `printf '%s\\n' '${SESSION_LINE}' > ${PROJECTS}/a-proj/${SESSION_ID}.jsonl`,
    `dd if=/dev/zero of=${PROJECTS}/z-bulk/big bs=1M count=${BULK_MIB} 2>/dev/null`,
  ].join(" && ");
  await docker(["exec", "-u", "1000:1000", containerId, "sh", "-c", tree]);
  return containerId;
}

interface HeldCapture {
  /** Resolves once the first write was entered and Docker had time to fill the socket. */
  streaming: Promise<void>;
  release: () => void;
  isReleased: () => boolean;
  answer: Promise<CaptureResult>;
  storeRoot: string;
  attemptId: string;
}

/** A capture through the runtime whose first write waits for `release()`. */
async function heldCapture(stack: Stack, key: WorkspaceKey): Promise<HeldCapture> {
  const storeRoot = await mkdtemp(join(tmpdir(), "t462-store-"));
  onCleanup(() => rm(storeRoot, { recursive: true, force: true }));
  const held = heldFirstWrite();
  const store = new TranscriptStore(storeRoot);
  const deps = { store, source: stack.runtime, agentApiKey: null, instance, write: held.write };
  const attemptId = randomUUID();
  const log: ServiceLog = { info: () => undefined, warn: () => undefined };
  const answer = new TranscriptCapture(deps).capture({ key, attemptId, since: new Date(0) }, log);
  const streaming = withCap(held.entered, ENTERED_CAP_MS).then(async (capped) => {
    valueOrFail(capped, "capture streaming");
    await sleep(FILL_MS);
  });
  return { ...held, streaming, answer, storeRoot, attemptId };
}

interface CheckRun {
  started: Promise<void>;
  end: Promise<CheckEndLine>;
  done: Promise<void>;
}

async function runCheck(stack: Stack, key: WorkspaceKey, checkId: string): Promise<CheckRun> {
  const course = await readCourseById(stack.courseRoot, COURSE_ID);
  if (course === null) return expect.unreachable("the fixture course is missing");
  const lesson = course.lesson(COURSE_ID, LESSON_ID);
  const check = lesson.commandChecks.find((candidate) => candidate.id === checkId);
  if (check === undefined) return expect.unreachable(`the fixture has no check ${checkId}`);
  let markStarted = (): void => undefined;
  let markEnd = (_line: CheckEndLine): void => undefined;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const end = new Promise<CheckEndLine>((resolve) => {
    markEnd = resolve;
  });
  const sink = {
    write: (line: CheckLine): void => {
      if (line.t === "started") markStarted();
      if (line.t === "end") markEnd(line);
    },
    end: (): void => undefined,
    onClose: (): void => undefined,
  };
  const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const done = stack.runner.run(
    {
      key,
      lessonDir: lesson.lessonDir,
      check,
      withAgentKey: false,
      checksOnly: null,
      followUp: null,
    },
    sink,
    log,
  );
  return { started, end, done };
}

/** The end as one comparable text: `exit <code>`, or the end kind and `-`. */
function endText(line: CheckEndLine): string {
  return `${line.end} ${line.end === "exit" ? line.exitCode : "-"}`;
}

/** Releases the held write and waits, capped and not asserted, for what is still in flight to settle. */
async function settle(held: HeldCapture | null, ...pending: Promise<unknown>[]): Promise<void> {
  held?.release();
  const all = Promise.allSettled([...(held === null ? [] : [held.answer]), ...pending]);
  await withCap(all, SETTLE_CAP_MS);
}

async function capturedFile(held: HeldCapture, key: WorkspaceKey): Promise<string> {
  const path = join(held.storeRoot, `user-${key.userId}`, `attempt-${held.attemptId}`);
  return readFile(join(path, `${SESSION_ID}.jsonl`), "utf8");
}

describe("a capture and a check of one workspace on the real daemon", () => {
  it("I-462-control: a held read of the workspace container's own archive holds its inspect on this daemon", async () => {
    const stack = await buildStack((checkProcess) => checkProcess);
    const containerId = await workspaceWithTree(stack, keyFor("i462-control"));
    const archive = await stack.engine.getArchive(containerId, PROJECTS);
    if (archive === null) return expect.unreachable("the session tree is missing");
    try {
      await sleep(FILL_MS);

      const inspect = stack.engine.inspectContainer(containerId);
      const whileHeld = await withCap(inspect, CONTROL_WAIT_MS);
      archive.stream.destroy();
      const afterDestroy = await withCap(inspect, AFTER_DESTROY_CAP_MS);

      expect(whileHeld).toBe("timed-out");
      expect(valueOrFail(afterDestroy, "inspect after the destroy")?.Id).toBe(containerId);
    } finally {
      archive.stream.destroy();
    }
  });

  it("I-462-decide: a grader that exited 0 ends exit 0 when its decide meets a capture's held read", async () => {
    // Opened once the capture streams, whether or not it got there, so a call behind it never waits for good.
    const gate = deferred();
    const stack = await buildStack(gatedAt("isContainerRunning", gate.promise));
    const key = keyFor("i462-decide");
    await workspaceWithTree(stack, key);
    const run = await runCheck(stack, key, "pass");
    let held: HeldCapture | null = null;
    try {
      valueOrFail(await withCap(run.started, STARTED_CAP_MS), "started line");
      held = await heldCapture(stack, key);
      held.streaming.then(gate.resolve, gate.resolve);

      const end = valueOrFail(await withCap(run.end, HELD_CAP_MS + END_CAP_MS), "end line");
      const endedWhileHeld = !held.isReleased();
      held.release();
      const answer = valueOrFail(await withCap(held.answer, SETTLE_CAP_MS), "capture");

      expect(endText(end)).toBe("exit 0");
      expect(endedWhileHeld).toBe(true);
      expect(answer.outcome).toBe("captured");
    } finally {
      gate.resolve();
      await settle(held, run.done);
    }
  });

  it("I-462-cleanup: a check's cleanup releases its slot while a capture's read is held", async () => {
    // Opened once the capture streams, whether or not it got there, so a call behind it never waits for good.
    const gate = deferred();
    const stack = await buildStack(gatedAt("terminate", gate.promise));
    const key = keyFor("i462-cleanup");
    const containerId = await workspaceWithTree(stack, key);
    const run = await runCheck(stack, key, "pass");
    let held: HeldCapture | null = null;
    try {
      valueOrFail(await withCap(run.end, STARTED_CAP_MS + END_CAP_MS), "end line");
      held = await heldCapture(stack, key);
      held.streaming.then(gate.resolve, gate.resolve);

      const id = workspaceId(instance, key);
      const slotsFree = pollUntil(
        () => stack.runner.busySlots(id),
        (slots) => slots.length === 0,
        SLOT_POLL_MS,
        2 * HELD_CAP_MS,
      );
      const freed = valueOrFail(await withCap(slotsFree, HELD_CAP_MS), "slot release");
      const freedWhileHeld = !held.isReleased();
      held.release();
      valueOrFail(await withCap(held.answer, SETTLE_CAP_MS), "capture");
      const container = await inspectObject("container", containerId);

      expect(freed).toEqual([]);
      expect(freedWhileHeld).toBe(true);
      expect(stack.managerLines.filter((line) => line.includes("slot-trust stop"))).toEqual([]);
      expect(container?.state).toBe("running");
    } finally {
      gate.resolve();
      await settle(held, run.done);
    }
  });

  it("I-462-start: a check starts while a capture's read is held, and the capture survives the container's removal", async () => {
    const stack = await buildStack((checkProcess) => checkProcess);
    const key = keyFor("i462-start");
    const containerId = await workspaceWithTree(stack, key);
    const held = await heldCapture(stack, key);
    let run: CheckRun | null = null;
    let removal: Promise<string> | null = null;
    try {
      await held.streaming;

      run = await runCheck(stack, key, "pass");
      valueOrFail(await withCap(run.started, HELD_CAP_MS), "started line");
      const end = valueOrFail(await withCap(run.end, END_CAP_MS), "end line");
      removal = docker(["rm", "-f", containerId]);
      valueOrFail(await withCap(removal, HELD_CAP_MS), "container remove");
      const removedWhileHeld = !held.isReleased();
      held.release();
      const answer = valueOrFail(await withCap(held.answer, SETTLE_CAP_MS), "capture");

      expect(endText(end)).toBe("exit 0");
      expect(removedWhileHeld).toBe(true);
      expect(answer.outcome).toBe("captured");
      expect(await capturedFile(held, key)).toBe(`${SESSION_LINE}\n`);
    } finally {
      await settle(
        held,
        ...(run === null ? [] : [run.done]),
        ...(removal === null ? [] : [removal]),
      );
    }
  });
});
