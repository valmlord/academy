import { once } from "node:events";
import { PassThrough } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { ndjsonSink } from "../../../src/checks/route.js";
import { type CheckLineSink, CheckRunFailedError } from "../../../src/checks/runner.js";
import { workspaceId } from "../../../src/identity.js";
import type { CheckProcess, CheckStartSpec, CleanupResult } from "../../../src/runtime.js";
import {
  deferred,
  type FakeCheckProcess,
  fakeCheckProcess,
  flush,
} from "../../support/fake-check.js";
import {
  AUTHORIZED,
  INSTANCE,
  T0,
  TEST_COURSE,
  type TestApp,
  type TestAppOverrides,
  testApp,
} from "../../support/http.js";

// U-check-route: `POST W/checks/:checkId/run` over `testApp`, with a scripted startCheck, and `ndjsonSink` over a
// bare PassThrough.

const KEY = { userId: "user-1", courseId: "course-a", lessonId: "with-workspace" };
const W = `/v1/users/${KEY.userId}/courses/${KEY.courseId}/lessons/${KEY.lessonId}/workspace`;
const ID = workspaceId(INSTANCE, KEY);
const KEY2 = { ...KEY, userId: "user-2" };
const ID2 = workspaceId(INSTANCE, KEY2);
const MINUTE = 60_000;
/** The default idle window of `testApp`'s tracker. */
const IDLE_STOP_MINUTES = 30;
const opened: TestApp[] = [];
/** Real time for the backstop to destroy the stream; it does so within a few microtasks of the rejection. */
const STREAM_CLOSE_WAIT_MS = 1000;
const MAX_FLUSHES = 10;
const CLEAN: CleanupResult = { step: "observe", kind: "clean", exitCode: 0, httpStatus: null };
const FILES_LEFT: CleanupResult = {
  step: "cleanup",
  kind: "files-left",
  exitCode: 1,
  httpStatus: null,
};

function openApp(overrides: TestAppOverrides = {}): TestApp {
  const built = testApp(overrides);
  opened.push(built);
  return built;
}

afterEach(async () => {
  for (const built of opened.splice(0)) await built.app.close();
});

/** A check that prints its marker, ends its output and exits 0 at once. */
function passingProcess(): CheckProcess {
  const process = fakeCheckProcess();
  process.setupAnswer.resolve({ kind: "started" });
  process.endedAnswer.resolve("eof");
  process.terminateAnswer.resolve({
    step: "observe",
    kind: "clean",
    exitCode: 0,
    httpStatus: null,
  });
  process.stdoutText = { text: "ok", truncated: false };
  return { ...process, exitStatus: async () => 0, isContainerRunning: async () => true };
}

function logLines(app: TestApp): Array<Record<string, unknown>> {
  return app
    .logs()
    .split("\n")
    .filter((line) => line !== "")
    .map((line): Record<string, unknown> => JSON.parse(line));
}

async function flushUntil(condition: () => boolean): Promise<boolean> {
  for (let round = 0; round < MAX_FLUSHES && !condition(); round += 1) await flush();
  return condition();
}

function bodyLines(body: string): unknown[] {
  return body
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line));
}

function endLogMessages(app: TestApp): string[] {
  return logLines(app)
    .map((line) => String(line.msg))
    .filter((msg) => msg.includes(": end="));
}

async function readAll(stream: PassThrough): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

describe("POST W/checks/:checkId/run", () => {
  it.each(["canary-0d9e4b", "constructor", "__proto__"])(
    "answers 404 check-not-found for a check the lesson does not have, never echoing the id, with no slot and no startCheck call: %s",
    async (checkId) => {
      const specs: CheckStartSpec[] = [];
      const built = openApp({
        startCheck: async (spec) => {
          specs.push(spec);
          return passingProcess();
        },
      });

      const response = await built.app.inject({
        method: "POST",
        url: `${W}/checks/${checkId}/run`,
        headers: AUTHORIZED,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        error: { code: "check-not-found", message: "check not found" },
      });
      expect(response.body).not.toContain(checkId);
      expect(specs).toHaveLength(0);
      expect(built.runner.busySlots(ID)).toEqual([]);
    },
  );

  it("streams a keepalive, started and the end as NDJSON with content type application/x-ndjson", async () => {
    const { app } = openApp({ startCheck: async () => passingProcess() });

    const response = await app.inject({
      method: "POST",
      url: `${W}/checks/verify/run`,
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/x-ndjson");
    expect(
      response.body
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line)),
    ).toEqual([
      { t: "keepalive" },
      { t: "started" },
      { t: "end", end: "exit", exitCode: 0, stdout: "ok", truncated: false },
    ]);
  });

  it("the end and cleanup log lines carry the reqId of their request", async () => {
    const built = openApp({ startCheck: async () => passingProcess() });

    await built.app.inject({ method: "POST", url: `${W}/checks/verify/run`, headers: AUTHORIZED });
    const lines = logLines(built);
    const incoming = lines.find((line) => line.msg === "incoming request");
    const checkLines = lines.filter((line) => String(line.msg).startsWith("check "));

    expect(checkLines.map((line) => String(line.msg).split(": ")[1]?.split(" ")[0])).toEqual([
      "end=exit",
      "cleanup=clean",
    ]);
    expect(checkLines.map((line) => line.reqId)).toEqual([incoming?.reqId, incoming?.reqId]);
  });

  it("a run that rejects is logged failed=run at error and its stream is destroyed", async () => {
    const closed = deferred<"closed">();
    const sinks: CheckLineSink[] = [];
    const built = openApp({
      runner: {
        run: async (_target, sink) => {
          sinks.push(sink);
          sink.onClose(() => closed.resolve("closed"));
          throw new CheckRunFailedError(
            { workspaceId: ID, slot: 2, checkId: "verify" },
            new Error("defect"),
          );
        },
      },
    });

    const request = built.app.inject({
      method: "POST",
      url: `${W}/checks/verify/run`,
      headers: AUTHORIZED,
    });
    // Nothing but the route's backstop ends this stream, so only its destroy closes it.
    const outcome = await Promise.race([closed.promise, sleep(STREAM_CLOSE_WAIT_MS, "still open")]);
    // Ends a stream the backstop left open, so a failure here does not hang the request until the test timeout.
    for (const sink of sinks) sink.end();
    await request;

    expect(outcome).toBe("closed");
    expect(logLines(built).filter((line) => String(line.msg).includes("failed=run"))).toEqual([
      expect.objectContaining({
        level: 50,
        msg: `check ${ID} slot=2 check=verify: failed=run cause=Error`,
      }),
    ]);
  });
});

describe("stops and the check route", () => {
  it("a run whose course read outlasts stopAll answers 200 with service-stop as its whole body and calls no startCheck", async () => {
    const specs: CheckStartSpec[] = [];
    const read = deferred();
    let isEntered = false;
    const built = openApp({
      readCourse: async () => {
        isEntered = true;
        await read.promise;
        return TEST_COURSE;
      },
      startCheck: async (spec) => {
        specs.push(spec);
        return passingProcess();
      },
    });
    const response = built.app.inject({
      method: "POST",
      url: `${W}/checks/verify/run`,
      headers: AUTHORIZED,
    });
    expect(await flushUntil(() => isEntered), "the course read was entered").toBe(true);

    built.runner.stopAll();
    read.resolve();
    const answered = await response;

    expect(answered.statusCode).toBe(200);
    expect(bodyLines(answered.body)).toEqual([{ t: "end", end: "service-stop" }]);
    expect(specs).toEqual([]);
  });

  it("a stop queued behind a check's start ends the check after the start answered and before the runner adopted it, terminating it with wait true", async () => {
    const built = openApp({ scriptedStarts: true });
    const { starts } = built;
    await built.manager.ensure(KEY);
    const response = built.app.inject({
      method: "POST",
      url: `${W}/checks/verify/run`,
      headers: AUTHORIZED,
    });
    let isAnswered = false;
    void response.then(() => {
      isAnswered = true;
    });
    expect(await flushUntil(() => starts.calls.length === 1), "startCheck called").toBe(true);

    const stopping = built.manager.stop(KEY);
    await flush();

    expect(endLogMessages(built)).toEqual([]);
    expect(isAnswered).toBe(false);

    const process = fakeCheckProcess();
    starts.calls[0]?.resolve(process);
    await flush();
    await stopping;

    expect(endLogMessages(built)).toEqual([
      expect.stringContaining("reason=workspace-stop phase=starting"),
    ]);
    expect(process.terminateCalls).toEqual([{ wait: true }]);

    process.terminateAnswer.resolve(CLEAN);
    const answered = await response;

    expect(bodyLines(answered.body)).toEqual([
      { t: "keepalive" },
      { t: "end", end: "service-stop" },
    ]);
  });
});

interface InjectedRun {
  response: Promise<{ body: string }>;
  isAnswered: () => boolean;
}

function injectRun(built: TestApp): InjectedRun {
  let isAnswered = false;
  const response = built.app
    .inject({ method: "POST", url: `${W}/checks/verify/run`, headers: AUTHORIZED })
    .then((answer) => {
      isAnswered = true;
      return answer;
    });
  return { response, isAnswered: () => isAnswered };
}

/** Holds the workspace's lock until the returned function is called. */
function holdLock(built: TestApp): () => void {
  const gate = deferred();
  void built.mutex.run(built.manager.lockKey(KEY), () => gate.promise);
  return () => gate.resolve();
}

function stopCalls(built: TestApp): string[] {
  return built.runtime.calls.filter((call) => call.startsWith("stop "));
}

function trustStopLines(built: TestApp): string[] {
  return built.managerLogs.filter((line) => line.startsWith("slot-trust stop: "));
}

/** A check that prints its marker, ends its output and exits 0, and whose cleanup waits for the test. */
function exitingProcess(): FakeCheckProcess {
  const process = fakeCheckProcess();
  process.setupAnswer.resolve({ kind: "started" });
  process.endedAnswer.resolve("eof");
  return { ...process, exitStatus: async () => 0, isContainerRunning: async () => true };
}

/** Answers the pending scripted start at `index` with `process`, after its exec start, as the runtime does. */
function answerStart(built: TestApp, index: number, process: FakeCheckProcess): void {
  const pending = built.starts.calls[index];
  pending?.sendExecStart();
  pending?.resolve(process);
}

/** Run A: admitted, exited 0, its cleanup waiting for the test. */
async function exitedRun(built: TestApp): Promise<FakeCheckProcess> {
  injectRun(built);
  expect(await flushUntil(() => built.starts.calls.length === 1), "A started").toBe(true);
  const process = exitingProcess();
  answerStart(built, 0, process);
  expect(await flushUntil(() => process.terminateCalls.length === 1), "A exited").toBe(true);
  return process;
}

const NOT_RUNNING_BODY = [
  { t: "keepalive" },
  { t: "end", end: "not-started", stage: "container-not-running" },
];

describe("slot trust on the check route", () => {
  it("T3: two concurrent runs after a service restart stop the container once", async () => {
    const built = openApp({ scriptedStarts: true });
    built.runtime.seed({
      id: ID,
      key: KEY,
      state: "running",
      containerId: "container-seeded",
      image: "academy-workspace:dev",
      exit: null,
    });
    const release = holdLock(built);
    const runs = [injectRun(built), injectRun(built)];
    expect(
      await flushUntil(() => built.runner.busySlots(ID).length === 2),
      "both runs hold a slot",
    ).toBe(true);

    release();
    expect(
      await flushUntil(() => runs.every((run) => run.isAnswered())),
      "both runs answered",
    ).toBe(true);

    expect(stopCalls(built)).toEqual([`stop ${ID}`]);
    expect(bodyLines((await runs[0]?.response)?.body ?? "")).toEqual(NOT_RUNNING_BODY);
    expect(bodyLines((await runs[1]?.response)?.body ?? "")).toEqual([
      { t: "keepalive" },
      { t: "end", end: "service-stop" },
    ]);
    expect(built.starts.calls).toHaveLength(1);
    expect(built.mutex.size).toBe(0);
    const third = injectRun(built);
    expect(await flushUntil(third.isAnswered), "the third run answered").toBe(true);
    expect(bodyLines((await third.response).body)).toEqual(NOT_RUNNING_BODY);
    expect(stopCalls(built)).toEqual([`stop ${ID}`]);
  });

  it("T1: a menu restart that takes the lock ahead of a queued cleanup stop keeps its new start running and trusted", async () => {
    const built = openApp({ scriptedStarts: true });
    await built.manager.ensure(KEY);
    const process = await exitedRun(built);
    const release = holdLock(built);
    const queued = [built.manager.stop(KEY), built.manager.ensure(KEY)];
    process.terminateAnswer.resolve(FILES_LEFT);
    expect(
      await flushUntil(() => built.runner.busySlots(ID).length === 0),
      "A released its slot",
    ).toBe(true);
    const callsBefore = built.runtime.calls.length;

    release();
    expect(await flushUntil(() => built.mutex.size === 0), "the queued calls settled").toBe(true);
    await Promise.all(queued);

    expect(built.runtime.calls.slice(callsBefore)).toEqual([`stop ${ID}`, `ensureRunning ${ID}`]);
    expect((await built.manager.get(KEY)).state).toBe("running");
    expect(built.managerLogs.at(-1)).toBe(
      `slot-trust stop: ${ID} (cleanup): skipped: start-changed`,
    );
    const c = injectRun(built);
    expect(await flushUntil(() => built.starts.calls.length === 2), "C reached startCheck").toBe(
      true,
    );
    expect(await flushUntil(c.isAnswered), "C admitted and still running").toBe(false);
  });

  it("T2: a run request queued ahead of the cleanup stop stops the container and ends container-not-running, and the cleanup stop then stops nothing", async () => {
    const built = openApp({ scriptedStarts: true });
    await built.manager.ensure(KEY);
    const process = await exitedRun(built);
    const release = holdLock(built);
    const b = injectRun(built);
    expect(await flushUntil(() => built.runner.busySlots(ID).length === 2), "B holds slot 1").toBe(
      true,
    );
    process.terminateAnswer.resolve(FILES_LEFT);
    expect(
      await flushUntil(() => built.runner.busySlots(ID).length === 1),
      "A released its slot",
    ).toBe(true);

    release();
    expect(await flushUntil(b.isAnswered), "B answered").toBe(true);

    expect(bodyLines((await b.response).body)).toEqual(NOT_RUNNING_BODY);
    expect(stopCalls(built)).toEqual([`stop ${ID}`]);
    expect(trustStopLines(built)).toEqual([
      `slot-trust stop: ${ID} (start-untrusted): stopped`,
      `slot-trust stop: ${ID} (cleanup): skipped: not-running`,
    ]);
    expect(built.mutex.size).toBe(0);
  });

  it("U-trust-clean: a recorded start with a clean cleanup reads no start and stops nothing", async () => {
    const built = openApp({ scriptedStarts: true });
    await built.manager.ensure(KEY);
    const process = await exitedRun(built);

    process.terminateAnswer.resolve(CLEAN);
    expect(
      await flushUntil(() => built.runner.busySlots(ID).length === 0 && built.mutex.size === 0),
      "the run released its slot",
    ).toBe(true);

    expect(
      built.runtime.calls.filter(
        (call) => call.startsWith("inspectStart ") || call.startsWith("stop "),
      ),
    ).toEqual([]);
  });

  it("U-trust-idle: an idle stop of a workspace with a running check settles, and the check cleanup stop finds it not running", async () => {
    const clock = { now: T0 };
    const built = openApp({ scriptedStarts: true, now: () => clock.now });
    await built.manager.ensure(KEY);
    await built.manager.ensure(KEY2);
    injectRun(built);
    expect(await flushUntil(() => built.starts.calls.length === 1), "A started").toBe(true);
    const process = fakeCheckProcess();
    process.setupAnswer.resolve({ kind: "started" });
    answerStart(built, 0, process);
    await flush();
    clock.now = T0 + IDLE_STOP_MINUTES * MINUTE;

    let isSwept = false;
    void built.manager.sweepIdle().then(() => {
      isSwept = true;
    });
    expect(await flushUntil(() => isSwept), "the sweep settled").toBe(true);
    process.terminateAnswer.resolve({
      step: "cleanup",
      kind: "container-stopped",
      exitCode: null,
      httpStatus: 404,
    });
    expect(
      await flushUntil(() => built.runner.busySlots(ID).length === 0 && built.mutex.size === 0),
      "A released its slot",
    ).toBe(true);

    expect(stopCalls(built)).toEqual([`stop ${ID}`, `stop ${ID2}`]);
    expect(trustStopLines(built)).toEqual([
      `slot-trust stop: ${ID} (cleanup): skipped: not-running`,
    ]);
  });

  it("U-trust-external: a container started outside this process is refused and stopped", async () => {
    const built = openApp({ scriptedStarts: true });
    await built.manager.ensure(KEY);
    built.runtime.restartOutside(KEY);

    const run = injectRun(built);
    expect(await flushUntil(run.isAnswered), "answered").toBe(true);

    expect(bodyLines((await run.response).body)).toEqual(NOT_RUNNING_BODY);
    expect(stopCalls(built)).toEqual([`stop ${ID}`]);
    expect(trustStopLines(built)).toEqual([`slot-trust stop: ${ID} (start-unrecorded): stopped`]);
    expect(built.managerLogs.filter((line) => line.includes(": failed: "))).toEqual([]);
  });
});

describe("ndjsonSink", () => {
  it("a destroyed response stream reaches the sink's close listener", async () => {
    const stream = new PassThrough();
    let closes = 0;
    ndjsonSink(stream).onClose(() => {
      closes += 1;
    });

    stream.destroy();
    await once(stream, "close");

    expect(closes).toBe(1);
  });

  it("one line per object, whatever the stdout holds", async () => {
    const stream = new PassThrough();
    const sink = ndjsonSink(stream);
    const stdout = 'a\n{"t":"end","end":"exit","exitCode":0}\r\nb\u2028\u2029';

    sink.write({ t: "end", end: "exit", exitCode: 1, stdout, truncated: false });
    sink.end();
    const text = await readAll(stream);
    const lines = text.split("\n").filter((line) => line !== "");

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/[\r\u2028\u2029]/);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ stdout });
  });
});
