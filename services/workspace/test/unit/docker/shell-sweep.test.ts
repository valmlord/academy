import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExecInspect } from "../../../src/docker/schemas.js";
import { runShellSweep, type ShellSweepEngine } from "../../../src/docker/shell-sweep.js";
import { shellSweepExecCreateBody } from "../../../src/docker/spec.js";
import { DockerApiError } from "../../../src/errors.js";

// U-sweep-exec: runShellSweep against a plain-object engine that records its calls and answers each one from a
// script, so the exec flow, the exit mapping and the wait's timers are checked without a daemon. The poll period is
// the real one; the cap rows pass a short `timeoutMs`.

const CONTAINER_ID = "container-1";
const EXEC_ID = "sweep-exec-1";
const TAGS = ["0123456789abcdef"];
/** A cap shorter than two poll periods, so the cap row ends while a poll is pending. */
const SHORT_TIMEOUT_MS = 300;

interface EngineScript {
  createFailure?: Error;
  startFailure?: Error;
  /** One answer per inspect, in order; the last one repeats. */
  inspects: (ExecInspect | Error)[];
}

interface ScriptedEngine {
  engine: ShellSweepEngine;
  calls: string[];
  createBodies: unknown[];
}

function scriptedEngine(script: EngineScript): ScriptedEngine {
  const calls: string[] = [];
  const createBodies: unknown[] = [];
  const answers = [...script.inspects];
  const engine: ShellSweepEngine = {
    createExec: async (containerId, body) => {
      calls.push(`createExec ${containerId}`);
      createBodies.push(body);
      if (script.createFailure !== undefined) throw script.createFailure;
      return EXEC_ID;
    },
    startDetachedExec: async (execId) => {
      calls.push(`startDetachedExec ${execId}`);
      if (script.startFailure !== undefined) throw script.startFailure;
    },
    inspectExec: async (execId) => {
      calls.push(`inspectExec ${execId}`);
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer === undefined) throw new Error("the script has no inspect answer");
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { engine, calls, createBodies };
}

const ended = (exitCode: number | null): ExecInspect => ({ Running: false, ExitCode: exitCode });
const RUNNING: ExecInspect = { Running: true, ExitCode: null };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runShellSweep (U-sweep-exec)", () => {
  it("creates the sweep exec on the given container and starts that exec detached", async () => {
    const { engine, calls, createBodies } = scriptedEngine({ inspects: [ended(0)] });

    await runShellSweep(engine, CONTAINER_ID, TAGS);

    expect(calls.slice(0, 2)).toEqual([
      `createExec ${CONTAINER_ID}`,
      `startDetachedExec ${EXEC_ID}`,
    ]);
    expect(createBodies).toStrictEqual([shellSweepExecCreateBody(TAGS)]);
  });

  it.each([
    [0, { kind: "nothing-owed" }],
    [10, { kind: "swept" }],
    [11, { kind: "file-cap-reached" }],
    [126, { kind: "unexpected-exit", exitCode: 126 }],
    [127, { kind: "unexpected-exit", exitCode: 127 }],
    [128, { kind: "unexpected-exit", exitCode: 128 }],
    [137, { kind: "unexpected-exit", exitCode: 137 }],
    [null, { kind: "unexpected-exit", exitCode: null }],
  ])("maps the exit code %s to its result", async (exitCode, expected) => {
    const { engine } = scriptedEngine({ inspects: [ended(exitCode)] });

    const result = await runShellSweep(engine, CONTAINER_ID, TAGS);

    expect(result).toStrictEqual(expected);
  });

  it("polls while the exec runs and resolves at the first ended answer", async () => {
    const { engine, calls } = scriptedEngine({ inspects: [RUNNING, RUNNING, ended(10)] });

    const result = await runShellSweep(engine, CONTAINER_ID, TAGS);

    expect(result).toStrictEqual({ kind: "swept" });
    expect(calls.filter((call) => call.startsWith("inspectExec"))).toHaveLength(3);
  });

  it.each([
    ["create", 404, { createFailure: new DockerApiError("create exec", 404) }],
    ["create", 409, { createFailure: new DockerApiError("create exec", 409) }],
    ["start", 404, { startFailure: new DockerApiError("start detached exec", 404) }],
    ["start", 409, { startFailure: new DockerApiError("start detached exec", 409) }],
  ])(
    "reports a container that is not running when the %s answers %s",
    async (_call, _status, failure) => {
      const { engine } = scriptedEngine({ ...failure, inspects: [ended(0)] });

      const result = await runShellSweep(engine, CONTAINER_ID, TAGS);

      expect(result).toStrictEqual({ kind: "container-not-running" });
    },
  );

  it("reports a container that is not running when the exec inspect answers 404", async () => {
    const { engine } = scriptedEngine({ inspects: [new DockerApiError("inspect exec", 404)] });

    const result = await runShellSweep(engine, CONTAINER_ID, TAGS);

    expect(result).toStrictEqual({ kind: "container-not-running" });
  });

  const createError = new DockerApiError("create exec", 500);
  const startError = new DockerApiError("start detached exec", 500);
  it.each([
    ["create", createError, { createFailure: createError }],
    ["start", startError, { startFailure: startError }],
  ])("rejects with the DockerApiError when the %s answers 500", async (_call, error, failure) => {
    const { engine } = scriptedEngine({ ...failure, inspects: [ended(0)] });

    await expect(runShellSweep(engine, CONTAINER_ID, TAGS)).rejects.toBe(error);
  });

  it("rejects with the inspect's error and clears every timer it set when the exec inspect answers 500", async () => {
    const inspectError = new DockerApiError("inspect exec", 500);
    const { engine } = scriptedEngine({ inspects: [inspectError] });
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    await expect(runShellSweep(engine, CONTAINER_ID, TAGS)).rejects.toBe(inspectError);

    const created = setTimeoutSpy.mock.results.map((result) => result.value);
    const cleared = clearTimeoutSpy.mock.calls.map(([handle]) => handle);
    expect(created.length).toBeGreaterThan(0);
    for (const handle of created) expect(cleared).toContain(handle);
  });

  it("times out at the cap while the exec still runs, with no timer keeping the process alive", async () => {
    const { engine } = scriptedEngine({ inspects: [RUNNING] });
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");

    const result = await runShellSweep(engine, CONTAINER_ID, TAGS, SHORT_TIMEOUT_MS);

    expect(result).toStrictEqual({ kind: "timed-out" });
    const created: NodeJS.Timeout[] = setTimeoutSpy.mock.results.map((entry) => entry.value);
    expect(created.length).toBeGreaterThan(1);
    expect(created.filter((handle) => handle.hasRef())).toEqual([]);
  });
});
