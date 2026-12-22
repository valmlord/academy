import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DockerApiError,
  DockerUnavailableError,
  WorkspaceIdentityMismatchError,
} from "../../../src/errors.js";
import {
  LABEL,
  type WorkspaceKey,
  workspaceId,
  workspaceLabels,
  workspaceNames,
} from "../../../src/identity.js";
import type { ServiceLog } from "../../../src/manager.js";
import type { ManagedContainer, ShellSweepResult } from "../../../src/runtime.js";
import {
  type SweepLogLine,
  sweepLine,
  sweepOrphanShells,
} from "../../../src/terminal/orphan-sweep.js";
import { settledOneTurnAfterAbort } from "../../support/fake-runtime.js";
import {
  ID,
  INSTANCE,
  KEY,
  OTHER_KEY,
  type TerminalSetup,
  terminalSetup,
  waitForAttached,
} from "../../support/terminal.js";

// U-sweep (#125): the startup pass over the real registry, sessions, manager and lock, with the in-memory runtime
// standing in for Docker. The ordering rows hold one side's runtime call open and check what the other side did
// meanwhile.

/** Long enough for any queued promise and socket callback to run, so "nothing happened yet" means something. */
const IO_BARRIER_MS = 100;
const THIRD_KEY: WorkspaceKey = { ...KEY, userId: "user-3" };

let setup: TerminalSetup | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  await setup?.close();
  setup = undefined;
});

async function start(): Promise<TerminalSetup> {
  setup = await terminalSetup();
  return setup;
}

function workspaceContainer(key: WorkspaceKey, state: string): ManagedContainer {
  const id = workspaceId(INSTANCE, key);
  return {
    containerId: `docker-${id}`,
    name: workspaceNames(INSTANCE, id).container,
    labels: workspaceLabels(INSTANCE, key, "container"),
    state,
  };
}

/** The pass as main.ts runs it, logging into `lines` with each line's level. */
function runPass(current: TerminalSetup, lines: SweepLogLine[] = []): Promise<void> {
  const log: ServiceLog = {
    info: (text) => lines.push({ level: "info", text }),
    warn: (text) => lines.push({ level: "warn", text }),
  };
  return sweepOrphanShells({
    runtime: current.runtime,
    terminals: current.registry,
    workspaces: current.manager,
    mutex: current.mutex,
    instance: INSTANCE,
    log,
  });
}

describe("sweepOrphanShells (U-sweep)", () => {
  it("passes the live session's shell tag to the sweep", async () => {
    const current = await start();
    current.runtime.setManaged([workspaceContainer(KEY, "running")]);
    await waitForAttached(await current.connect());

    await runPass(current);

    expect(current.runtime.sweeps).toEqual([{ id: ID, liveTags: [current.shell(0).tag] }]);
  });

  it("passes no tag when the workspace has no session", async () => {
    const current = await start();
    current.runtime.setManaged([workspaceContainer(KEY, "running")]);

    await runPass(current);

    expect(current.runtime.sweeps).toEqual([{ id: ID, liveTags: [] }]);
  });

  it("waits for a session being created and then passes its tag", async () => {
    const current = await start();
    current.runtime.setManaged([workspaceContainer(KEY, "running")]);
    current.runtime.holdOpenShells = true;
    const client = await current.connect();
    await vi.waitFor(() => expect(current.runtime.calls).toContain(`openShell ${ID}`));

    const pass = runPass(current);
    await sleep(IO_BARRIER_MS);
    expect(current.runtime.sweeps).toEqual([]);
    current.runtime.heldOpenShells[0]?.release();
    await pass;

    expect(current.runtime.sweeps).toEqual([{ id: ID, liveTags: [current.shell(0).tag] }]);
    await waitForAttached(client);
  });

  it("opens a shell only after a running sweep of its workspace settled", async () => {
    const current = await start();
    current.runtime.setManaged([workspaceContainer(KEY, "running")]);
    current.runtime.holdSweeps = true;
    const pass = runPass(current);
    await vi.waitFor(() => expect(current.runtime.heldSweeps).toHaveLength(1));

    const client = await current.connect();
    await sleep(IO_BARRIER_MS);
    expect(current.runtime.calls).not.toContain(`openShell ${ID}`);
    current.runtime.heldSweeps[0]?.release();
    await pass;
    await waitForAttached(client);

    const { calls } = current.runtime;
    expect(calls.indexOf(`sweepShells ${ID}`)).toBeLessThan(calls.indexOf(`openShell ${ID}`));
    expect(current.shell(0).terminations).toBe(0);
  });

  it("sweeps only the containers reconcile would adopt", async () => {
    const current = await start();
    const otherSchema = workspaceContainer(OTHER_KEY, "running");
    current.runtime.setManaged([
      workspaceContainer(KEY, "running"),
      {
        ...otherSchema,
        containerId: "docker-other-schema",
        labels: { ...otherSchema.labels, [LABEL.schema]: "2" },
      },
      {
        containerId: "docker-invalid",
        name: "wks-local-invalid",
        labels: { [LABEL.managed]: "true", [LABEL.instance]: INSTANCE, [LABEL.schema]: "1" },
        state: "running",
      },
      workspaceContainer(THIRD_KEY, "exited"),
    ]);
    const lines: SweepLogLine[] = [];

    await runPass(current, lines);

    expect(current.runtime.sweeps.map((sweep) => sweep.id)).toEqual([ID]);
    // Only the adopted container's line: a container of another kind has no key, so an attempt to sweep it would
    // show up as a failure line rather than as a sweep.
    expect(lines).toEqual([{ level: "info", text: `terminal sweep ${ID}: nothing owed` }]);
  });

  it("logs a failed container and still sweeps the ones after it", async () => {
    const current = await start();
    const keys = [KEY, OTHER_KEY, THIRD_KEY];
    const failingId = workspaceId(INSTANCE, OTHER_KEY);
    current.runtime.setManaged(keys.map((key) => workspaceContainer(key, "running")));
    current.runtime.sweepBehaviour.set(failingId, new DockerApiError("start detached exec", 500));
    const lines: SweepLogLine[] = [];

    await runPass(current, lines);

    expect(current.runtime.sweeps.map((sweep) => sweep.id)).toEqual(
      keys.map((key) => workspaceId(INSTANCE, key)),
    );
    expect(lines).toContainEqual({
      level: "warn",
      text: `terminal sweep ${failingId}: failed (DockerApiError start detached exec status 500)`,
    });
  });

  it("logs one warning and sweeps nothing when the listing fails", async () => {
    const current = await start();
    current.runtime.setManaged([workspaceContainer(KEY, "running")]);
    vi.spyOn(current.runtime, "listManaged").mockRejectedValue(
      new DockerUnavailableError("list containers", "ECONNREFUSED"),
    );
    const lines: SweepLogLine[] = [];

    await runPass(current, lines);

    expect(lines).toEqual([
      { level: "warn", text: "terminal sweep: listing containers failed: DockerUnavailableError" },
    ]);
    expect(current.runtime.sweeps).toEqual([]);
  });

  it.each<[ShellSweepResult, SweepLogLine]>([
    [{ kind: "nothing-owed" }, { level: "info", text: `terminal sweep ${ID}: nothing owed` }],
    [{ kind: "swept" }, { level: "info", text: `terminal sweep ${ID}: swept` }],
    [
      { kind: "container-not-running" },
      { level: "info", text: `terminal sweep ${ID}: container not running` },
    ],
    [
      { kind: "file-cap-reached" },
      {
        level: "warn",
        text: `terminal sweep ${ID}: file limit reached, the rest waits for the next start`,
      },
    ],
    [{ kind: "timed-out" }, { level: "warn", text: `terminal sweep ${ID}: timed out` }],
    [
      { kind: "unexpected-exit", exitCode: 128 },
      { level: "warn", text: `terminal sweep ${ID}: exit 128` },
    ],
    [
      { kind: "unexpected-exit", exitCode: null },
      { level: "warn", text: `terminal sweep ${ID}: exit unknown` },
    ],
  ])("logs the result %o as %o", async (result, expected) => {
    const current = await start();
    current.runtime.setManaged([workspaceContainer(KEY, "running")]);
    current.runtime.sweepBehaviour.set(ID, result);
    const lines: SweepLogLine[] = [];

    await runPass(current, lines);

    expect(lines).toEqual([expected]);
  });

  it.each([
    [new DockerApiError("inspect exec", 500), "DockerApiError inspect exec status 500"],
    [new DockerApiError("create exec", 0), "DockerApiError create exec"],
    [new WorkspaceIdentityMismatchError("wks-local-x"), "WorkspaceIdentityMismatchError"],
    [new DockerUnavailableError("create exec", "ECONNRESET"), "DockerUnavailableError"],
  ])("names the failure %s as %s", (error, detail) => {
    expect(sweepLine.failed(ID, error)).toBe(`terminal sweep ${ID}: failed (${detail})`);
  });
});

/** The pass with the shutdown's signal, its log split by level. */
function runAbortablePass(
  current: TerminalSetup,
  signal: AbortSignal,
): { pass: Promise<void>; info: string[]; warn: string[] } {
  const info: string[] = [];
  const warn: string[] = [];
  // The setup's own ensure is not the pass's call.
  current.runtime.calls.splice(0);
  const pass = sweepOrphanShells({
    runtime: current.runtime,
    terminals: current.registry,
    workspaces: current.manager,
    mutex: current.mutex,
    instance: INSTANCE,
    log: { info: (text) => info.push(text), warn: (text) => warn.push(text) },
    signal,
  });
  return { pass, info, warn };
}

describe("sweepOrphanShells after its signal aborted (#481)", () => {
  it("U-sweep-abort-1: a sweep started after the abort sends nothing and logs one info line", async () => {
    const current = await start();
    current.runtime.setManaged([
      workspaceContainer(KEY, "running"),
      workspaceContainer(OTHER_KEY, "running"),
    ]);
    const controller = new AbortController();
    controller.abort();

    const { pass, info, warn } = runAbortablePass(current, controller.signal);
    await pass;

    expect(current.runtime.calls).toEqual([]);
    expect(warn).toEqual([]);
    expect(info).toEqual(["terminal sweep: aborted at list containers"]);
  });

  it("U-sweep-abort-2: an abort during a workspace's sweep ends the pass naming it, and the next one is not swept", async () => {
    const current = await start();
    current.runtime.setManaged([
      workspaceContainer(KEY, "running"),
      workspaceContainer(OTHER_KEY, "running"),
    ]);
    current.runtime.holdCalls.add("sweepShells");
    const controller = new AbortController();

    const { pass, info, warn } = runAbortablePass(current, controller.signal);
    const isSettled = await settledOneTurnAfterAbort(current.runtime, controller, pass);

    expect(isSettled).toBe(true);
    expect(current.runtime.calls).toEqual(["listManaged", `sweepShells ${ID}`]);
    expect(current.mutex.size).toBe(0);
    expect(warn).toEqual([]);
    expect(info).toEqual([`terminal sweep: aborted at sweepShells for ${ID}`]);
  });

  it("U-sweep-abort-3: an abort while the sweep waits for a workspace's lock ends it without a sweep once the lock is free", async () => {
    const current = await start();
    current.runtime.setManaged([
      workspaceContainer(KEY, "running"),
      workspaceContainer(OTHER_KEY, "running"),
    ]);
    let releaseLock = (): void => {};
    const lockFree = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const held = current.mutex.run(current.manager.lockKey(KEY), () => lockFree);
    const controller = new AbortController();

    const { pass, info, warn } = runAbortablePass(current, controller.signal);
    await vi.waitFor(() => expect(current.runtime.calls).toEqual(["listManaged"]));
    // One turn more, so the sweep has queued its task behind the test's.
    await new Promise<void>((resolve) => setImmediate(resolve));
    controller.abort();
    releaseLock();
    await held;
    await pass;

    expect(current.runtime.calls).toEqual(["listManaged"]);
    expect(current.mutex.size).toBe(0);
    expect(warn).toEqual([]);
    expect(info).toEqual([`terminal sweep: aborted at lock for ${ID}`]);
  });
});
