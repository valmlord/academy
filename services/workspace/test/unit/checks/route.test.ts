import { once } from "node:events";
import { PassThrough } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { ndjsonSink } from "../../../src/checks/route.js";
import { type CheckLineSink, CheckRunFailedError } from "../../../src/checks/runner.js";
import { workspaceId } from "../../../src/identity.js";
import type { CheckProcess, CheckStartSpec, CleanupResult } from "../../../src/runtime.js";
import { deferred, fakeCheckProcess, flush, scriptedStartCheck } from "../../support/fake-check.js";
import {
  AUTHORIZED,
  INSTANCE,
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
const opened: TestApp[] = [];
/** Real time for the backstop to destroy the stream; it does so within a few microtasks of the rejection. */
const STREAM_CLOSE_WAIT_MS = 1000;
const MAX_FLUSHES = 10;
const CLEAN: CleanupResult = { kind: "clean", exitCode: 0, httpStatus: null };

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
  process.terminateAnswer.resolve({ kind: "clean", exitCode: 0, httpStatus: null });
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
    const starts = scriptedStartCheck();
    const built = openApp({ startCheck: starts.startCheck });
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
