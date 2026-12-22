import { describe, expect, it } from "vitest";
import { DockerEngine } from "../../../src/docker/engine.js";
import { DockerRuntime } from "../../../src/docker/runtime.js";
import type {
  ContainerInspect,
  ContainerSummary,
  ExecInspect,
  VolumeInspect,
} from "../../../src/docker/schemas.js";
import * as identity from "../../../src/identity.js";

// U-runtime-abort (#481): `DockerRuntime` hands the background passes' signal to every engine call each pass method
// makes, and none to a call without one. The engine is the dependency, stubbed to record each call's signal and to
// answer just enough for the method to reach all its calls; `DockerRuntime` is under test.

const INSTANCE = "local";
const KEY = { userId: "user-1", courseId: "sample-course", lessonId: "with-workspace" };
const NAMES = identity.workspaceNames(INSTANCE, identity.workspaceId(INSTANCE, KEY));
const HELPER = identity.captureHelperName(NAMES.container);
const CONTAINER_ID = "workspace-container";
const EXEC_ID = "exec-1";

interface RecordedCall {
  method: string;
  signal: AbortSignal | undefined;
}

function inspectOf(name: string, labels: identity.Labels, isRunning: boolean): ContainerInspect {
  return {
    Id: CONTAINER_ID,
    Name: `/${name}`,
    Image: "sha256:workspace-image",
    State: {
      Status: isRunning ? "running" : "exited",
      Running: isRunning,
      StartedAt: "",
      ExitCode: 0,
      OOMKilled: false,
    },
    Config: { Image: "workspace-image", Labels: { ...labels } },
    HostConfig: { Memory: 0, MemorySwap: 0 },
  };
}

const RUNNING_WORKSPACE = inspectOf(
  NAMES.container,
  identity.workspaceLabels(INSTANCE, KEY, "container"),
  true,
);
const STOPPED_WORKSPACE = {
  ...RUNNING_WORKSPACE,
  State: { ...RUNNING_WORKSPACE.State, Running: false },
};
const HELPER_CONTAINER = inspectOf(HELPER, identity.captureHelperLabels(INSTANCE, KEY), false);

/** Every inspect answers `container`; every other call succeeds, or rejects with `failure` for its method. */
class SignalRecorder extends DockerEngine {
  readonly calls: RecordedCall[] = [];
  failure: { method: string; error: Error } | null = null;

  constructor(readonly container: ContainerInspect) {
    super({ socketPath: "/nonexistent/u-runtime-abort.sock" });
  }

  #enter(method: string, signal: AbortSignal | undefined): void {
    this.calls.push({ method, signal });
    if (this.failure?.method === method) throw this.failure.error;
  }

  override async listContainers(
    _filter: identity.ListFilter,
    signal?: AbortSignal,
  ): Promise<ContainerSummary[]> {
    this.#enter("listContainers", signal);
    return [];
  }

  override async listVolumes(
    _filter: identity.ListFilter,
    signal?: AbortSignal,
  ): Promise<VolumeInspect[]> {
    this.#enter("listVolumes", signal);
    return [];
  }

  override async inspectContainer(
    _ref: string,
    signal?: AbortSignal,
  ): Promise<ContainerInspect | null> {
    this.#enter("inspectContainer", signal);
    return this.container;
  }

  override async inspectVolume(name: string, signal?: AbortSignal): Promise<VolumeInspect | null> {
    this.#enter("inspectVolume", signal);
    return { Name: name, Labels: identity.workspaceLabels(INSTANCE, KEY, "volume"), CreatedAt: "" };
  }

  override async stopContainer(
    _id: string,
    _timeoutSeconds: number,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#enter("stopContainer", signal);
  }

  override async removeContainer(
    _id: string,
    _options: { force: boolean; v?: boolean },
    signal?: AbortSignal,
  ): Promise<void> {
    this.#enter("removeContainer", signal);
  }

  override async createExec(
    _containerId: string,
    _body: Parameters<DockerEngine["createExec"]>[1],
    signal?: AbortSignal,
  ): Promise<string> {
    this.#enter("createExec", signal);
    return EXEC_ID;
  }

  override async startDetachedExec(_execId: string, signal?: AbortSignal): Promise<void> {
    this.#enter("startDetachedExec", signal);
  }

  override async inspectExec(_execId: string, signal?: AbortSignal): Promise<ExecInspect> {
    this.#enter("inspectExec", signal);
    return { Running: false, ExitCode: 0 };
  }
}

function runtimeOver(engine: SignalRecorder): DockerRuntime {
  return new DockerRuntime({
    engine,
    instance: INSTANCE,
    courseRoot: "/nonexistent",
    limits: { nanoCpus: 1e9, memoryBytes: 1024 ** 3, pidsLimit: 64 },
    agentApiKey: null,
  });
}

interface ThreadRow {
  method: string;
  container: ContainerInspect;
  expected: string[];
  run: (runtime: DockerRuntime, signal: AbortSignal | undefined) => Promise<unknown>;
}

const THREAD_ROWS: ThreadRow[] = [
  {
    method: "listManaged",
    container: RUNNING_WORKSPACE,
    expected: ["listContainers"],
    run: (runtime, signal) => runtime.listManaged(signal),
  },
  {
    method: "listManagedVolumes",
    container: RUNNING_WORKSPACE,
    expected: ["listVolumes"],
    run: (runtime, signal) => runtime.listManagedVolumes(signal),
  },
  {
    method: "stopContainer",
    container: RUNNING_WORKSPACE,
    expected: ["inspectContainer", "stopContainer"],
    run: (runtime, signal) => runtime.stopContainer(CONTAINER_ID, signal),
  },
  {
    method: "removeContainer",
    container: STOPPED_WORKSPACE,
    expected: ["inspectContainer", "removeContainer"],
    run: (runtime, signal) => runtime.removeContainer(CONTAINER_ID, signal),
  },
  {
    method: "removeCaptureHelper",
    container: HELPER_CONTAINER,
    expected: ["inspectContainer", "removeContainer"],
    run: (runtime, signal) => runtime.removeCaptureHelper(CONTAINER_ID, signal),
  },
  {
    method: "stop",
    container: RUNNING_WORKSPACE,
    expected: ["inspectContainer", "inspectVolume", "stopContainer", "inspectContainer"],
    run: (runtime, signal) => runtime.stop(KEY, signal),
  },
  {
    method: "sweepShells",
    container: RUNNING_WORKSPACE,
    expected: [
      "inspectContainer",
      "inspectVolume",
      "createExec",
      "startDetachedExec",
      "inspectExec",
    ],
    run: (runtime, signal) => runtime.sweepShells(KEY, [], signal),
  },
];

/** The calls `run` made on a fresh engine and runtime. */
async function callsOf(row: ThreadRow, signal: AbortSignal | undefined): Promise<RecordedCall[]> {
  const engine = new SignalRecorder(row.container);
  await row.run(runtimeOver(engine), signal);
  return engine.calls;
}

describe("DockerRuntime signal threading (#481)", () => {
  it.each(THREAD_ROWS)(
    "U-runtime-abort-thread: $method passes the caller's signal to every engine call, and none without one",
    async (row) => {
      const signal = new AbortController().signal;

      const withSignal = await callsOf(row, signal);
      const withoutSignal = await callsOf(row, undefined);

      expect(withSignal.map((call) => call.method)).toEqual(row.expected);
      expect(withSignal.filter((call) => call.signal !== signal)).toEqual([]);
      expect(withoutSignal.map((call) => call.method)).toEqual(row.expected);
      expect(withoutSignal.filter((call) => call.signal !== undefined)).toEqual([]);
    },
  );
});

// A pin, green before #481 too: a GC primitive's branches read only Docker's own errors, so an abort the engine
// reports passes through unchanged and is never taken for "gone" or "state-changed". The error is built here rather
// than imported, so the pin runs against sources that lack the class.
describe("DockerRuntime GC primitives with an aborted engine call (#481, pin)", () => {
  it.each<{
    method: string;
    container: ContainerInspect;
    run: (runtime: DockerRuntime) => Promise<unknown>;
  }>([
    {
      method: "stopContainer",
      container: RUNNING_WORKSPACE,
      run: (runtime) => runtime.stopContainer(CONTAINER_ID),
    },
    {
      method: "removeContainer",
      container: STOPPED_WORKSPACE,
      run: (runtime) => runtime.removeContainer(CONTAINER_ID),
    },
    {
      method: "removeCaptureHelper",
      container: HELPER_CONTAINER,
      run: (runtime) => runtime.removeCaptureHelper(CONTAINER_ID),
    },
  ])(
    "U-runtime-abort-pin: $method rejects with the engine's abort error itself",
    async ({ method, container, run }) => {
      const engine = new SignalRecorder(container);
      const engineMethod = method === "stopContainer" ? "stopContainer" : "removeContainer";
      const operation = method === "stopContainer" ? "stop container" : "remove container";
      const error = Object.assign(new Error(`aborted at ${operation}`), {
        name: "OperationAbortedError",
        operation,
      });
      engine.failure = { method: engineMethod, error };

      await expect(run(runtimeOver(engine))).rejects.toBe(error);
    },
  );
});
