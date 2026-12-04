import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import type { Duplex } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DockerEngine } from "../../src/docker/engine.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import { type WorkspaceKey, workspaceId, workspaceNames } from "../../src/identity.js";
import { KeyedMutex } from "../../src/lock.js";
import type { ServiceLog } from "../../src/manager.js";
import type { ShellHandle } from "../../src/runtime.js";
import { sweepOrphanShells } from "../../src/terminal/orphan-sweep.js";
import { docker, inspectObject, processArgs } from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT, fixtureSpec, TEST_LIMITS } from "./fixtures.js";
import { onCleanup, useTestInstance } from "./harness.js";

// The startup sweep of orphan shells (#125) on the real daemon and busybox ash: a shell whose service went away
// without its #110 kill is ended with its jobs while the live shell survives, invalid pid files and a FIFO are
// removed without blocking the script, and the built entry point runs the sweep at startup. The registry's side
// (which tag is live) is U-sweep's; here the live tag comes from a stand-in.

const { instance } = useTestInstance("shell-sweep.int.test.ts");

const key: WorkspaceKey = {
  userId: "sweep-user",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const id = workspaceId(instance, key);
const SHELL = { shell: "/bin/sh" };
const OUTPUT_TIMEOUT_MS = 10_000;
/** How long the orphan's processes may take to be gone after the sweep, as I-term-end-kills allows the kill. */
const SWEEP_DEADLINE_MS = 10_000;
/** How long typed jobs may take to show up in `ps`. */
const JOBS_DEADLINE_MS = 10_000;
/** Below the integration `testTimeout` of 60 s, with room for the spawn and the SIGTERM. */
const MAIN_SWEEP_DEADLINE_MS = 30_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;
const POLL_MS = 250;
const SHELL_COMMAND = "/bin/sh -l";
const KEEPER_COMMAND = "sleep infinity";
const ORPHAN_SLEEP = "sleep 4242";
const ORPHAN_NOHUP_SLEEP = "sleep 4243";
const LIVE_SLEEP = "sleep 4244";
const PID_FILE = /^\.terminal-.*\.pid$/;
const MAIN = fileURLToPath(new URL("../../dist/main.js", import.meta.url));
const SECRET = "i-main-sweep-secret-0123456789abcdef";

interface ShellOutput {
  waitFor(pattern: RegExp): Promise<void>;
}

function collect(stream: Duplex): ShellOutput {
  let text = "";
  stream.on("data", (chunk: Buffer) => {
    text += chunk.toString("utf8");
  });
  return {
    async waitFor(pattern) {
      const deadline = Date.now() + OUTPUT_TIMEOUT_MS;
      while (!pattern.test(text)) {
        if (Date.now() > deadline) {
          throw new Error(
            `no ${pattern.source} in the shell output within ${OUTPUT_TIMEOUT_MS} ms`,
          );
        }
        await sleep(POLL_MS);
      }
    },
  };
}

/** A line that is exactly `value`, not the echoed command that printed it. */
function line(value: string): RegExp {
  return new RegExp(`(^|\\n)${value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\r?\\n`);
}

function count(listing: readonly string[], command: string): number {
  return listing.filter((entry) => entry === command).length;
}

/** A runtime of this file's instance: each one stands for a service process of its own. */
function newRuntime(): DockerRuntime {
  return new DockerRuntime({
    engine: new DockerEngine(),
    instance,
    courseRoot: FIXTURE_COURSE_ROOT,
    limits: TEST_LIMITS,
    agentApiKey: null,
  });
}

async function runningContainerId(runtime: DockerRuntime): Promise<string> {
  const containerId = (await runtime.ensureRunning(fixtureSpec(key))).workspace.containerId;
  if (containerId === null) throw new Error("ensureRunning returned no container");
  return containerId;
}

async function openShell(
  runtime: DockerRuntime,
): Promise<{ shell: ShellHandle; output: ShellOutput }> {
  const shell = await runtime.openShell(key, SHELL);
  onCleanup(() => {
    shell.stream.destroy();
  });
  return { shell, output: collect(shell.stream) };
}

/**
 * Types the jobs, then a marker that shows the shell read them, and drops the service's side of the stream without
 * `terminate`: Docker keeps a TTY exec running after its attach closes, so the shell is now an orphan.
 */
async function orphanShell(runtime: DockerRuntime, jobs: readonly string[]): Promise<void> {
  const { shell, output } = await openShell(runtime);
  for (const job of jobs) shell.stream.write(`${job}\r`);
  shell.stream.write("echo orphan-ready\r");
  await output.waitFor(line("orphan-ready"));
  shell.stream.destroy();
}

async function pidFiles(containerId: string): Promise<string[]> {
  const listing = await docker(["exec", containerId, "ls", "-a", "/tmp"]);
  return listing.split("\n").filter((entry) => PID_FILE.test(entry));
}

async function until<T>(
  read: () => Promise<T>,
  isDone: (value: T) => boolean,
  deadline: number,
): Promise<T> {
  let value = await read();
  while (!isDone(value) && Date.now() <= deadline) {
    await sleep(POLL_MS);
    value = await read();
  }
  return value;
}

/** The pass as main.ts runs it, with a stand-in for the registry that knows one live shell or none. */
async function sweep(runtime: DockerRuntime, liveTag: string | null): Promise<string[]> {
  const lines: string[] = [];
  const log: ServiceLog = {
    info: (message) => lines.push(message),
    warn: (message) => lines.push(message),
  };
  await sweepOrphanShells({
    runtime,
    terminals: { liveShellTag: (workspace) => (workspace === id ? liveTag : null) },
    workspaces: { lockKey: () => workspaceNames(instance, id).container },
    mutex: new KeyedMutex(),
    instance,
    log,
  });
  return lines;
}

/** A port nothing listens on at this moment, picked by the OS. */
async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  if (address === null || typeof address === "string") throw new Error("no port assigned");
  return address.port;
}

interface Started {
  child: ChildProcess;
  stdout: () => string;
  exit: Promise<number | null>;
}

/**
 * The built entry point with an explicit environment, as main.int.test.ts starts it: only the Docker endpoint is
 * taken from the runner, so nothing of its own environment (or the root .env) reaches the service.
 */
function startMain(port: number): Started {
  const dockerHost = process.env.DOCKER_HOST;
  const env: Record<string, string> = {
    WORKSPACE_SERVICE_SECRET: SECRET,
    WORKSPACE_INSTANCE: instance,
    WORKSPACE_HOST: "127.0.0.1",
    WORKSPACE_PORT: String(port),
    COURSE_ROOT: FIXTURE_COURSE_ROOT,
    TRANSCRIPT_STORE_ROOT: "/transcript-store-unused",
    ...(dockerHost === undefined ? {} : { DOCKER_HOST: dockerHost }),
  };
  const child = spawn(process.execPath, [MAIN], { env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  // Drained so a chatty stderr cannot fill its pipe and stall the service.
  child.stderr?.resume();
  const exit = once(child, "exit").then(([code]: unknown[]) =>
    typeof code === "number" ? code : null,
  );
  onCleanup(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  });
  return { child, stdout: () => stdout, exit };
}

describe("startup shell sweep on the real daemon", () => {
  it("I-sweep-orphan: ends the orphan shell and its jobs, keeps the live shell and its file", async () => {
    const runtimeA = newRuntime();
    const containerId = await runningContainerId(runtimeA);
    await orphanShell(runtimeA, [
      `${ORPHAN_SLEEP} &`,
      `nohup ${ORPHAN_NOHUP_SLEEP} >/dev/null 2>&1 &`,
    ]);
    const runtimeB = newRuntime();
    const live = await openShell(runtimeB);
    live.shell.stream.write(`${LIVE_SLEEP} &\r`);
    live.shell.stream.write("echo live-ready\r");
    await live.output.waitFor(line("live-ready"));
    const before = await until(
      () => processArgs(containerId),
      (listing) =>
        count(listing, SHELL_COMMAND) === 2 &&
        listing.includes(ORPHAN_SLEEP) &&
        listing.includes(ORPHAN_NOHUP_SLEEP),
      Date.now() + JOBS_DEADLINE_MS,
    );
    if (
      count(before, SHELL_COMMAND) !== 2 ||
      !before.includes(ORPHAN_SLEEP) ||
      !before.includes(ORPHAN_NOHUP_SLEEP)
    ) {
      throw new Error(`the orphan is not running:\n${before.join("\n")}`);
    }
    const filesBefore = await pidFiles(containerId);
    if (filesBefore.length !== 2) throw new Error(`pid files before: ${filesBefore.join(", ")}`);

    const lines = await sweep(runtimeB, live.shell.tag);

    const isSwept = (listing: readonly string[]): boolean =>
      !listing.includes(ORPHAN_SLEEP) &&
      !listing.includes(ORPHAN_NOHUP_SLEEP) &&
      count(listing, SHELL_COMMAND) === 1;
    const after = await until(
      () => processArgs(containerId),
      isSwept,
      Date.now() + SWEEP_DEADLINE_MS,
    );
    expect(isSwept(after), after.join("\n")).toBe(true);
    expect(after, after.join("\n")).toContain(LIVE_SLEEP);
    live.shell.stream.write("echo alive\r");
    await live.output.waitFor(line("alive"));
    expect(await pidFiles(containerId)).toEqual([`.terminal-${live.shell.tag}.pid`]);
    expect(lines).toContain(`terminal sweep ${id}: swept`);
  });

  it("I-sweep-invalid: removes invalid pid files and a FIFO without signalling session 1", async () => {
    const runtime = newRuntime();
    const containerId = await runningContainerId(runtime);
    await docker([
      "exec",
      containerId,
      "sh",
      "-c",
      "echo 1 > /tmp/.terminal-a1.pid; echo abc > /tmp/.terminal-b2.pid; mkfifo /tmp/.terminal-c3.pid",
    ]);
    const filesBefore = await pidFiles(containerId);
    if (filesBefore.length !== 3) throw new Error(`pid files before: ${filesBefore.join(", ")}`);

    const lines = await sweep(runtime, null);

    expect(await pidFiles(containerId)).toEqual([]);
    expect((await inspectObject("container", containerId))?.state).toBe("running");
    expect(await processArgs(containerId)).toContain(KEEPER_COMMAND);
    expect(lines).toContain(`terminal sweep ${id}: swept`);
  });

  it("I-main-sweep: the built service sweeps an orphan shell at startup and exits 0 on SIGTERM", async () => {
    const runtime = newRuntime();
    const containerId = await runningContainerId(runtime);
    await orphanShell(runtime, [`${ORPHAN_SLEEP} &`]);
    const before = await until(
      () => processArgs(containerId),
      (listing) => listing.includes(SHELL_COMMAND) && listing.includes(ORPHAN_SLEEP),
      Date.now() + JOBS_DEADLINE_MS,
    );
    if (!before.includes(SHELL_COMMAND) || !before.includes(ORPHAN_SLEEP)) {
      throw new Error(`the orphan is not running:\n${before.join("\n")}`);
    }
    const filesBefore = await pidFiles(containerId);
    if (filesBefore.length !== 1) throw new Error(`pid files before: ${filesBefore.join(", ")}`);

    const started = startMain(await freePort());
    const sweptLine = `terminal sweep ${id}: swept`;
    const isSwept = async (): Promise<boolean> => {
      const listing = await processArgs(containerId);
      return (
        !listing.includes(SHELL_COMMAND) &&
        !listing.includes(ORPHAN_SLEEP) &&
        (await pidFiles(containerId)).length === 0 &&
        started.stdout().includes(sweptLine)
      );
    };
    const swept = await until(isSwept, (done) => done, Date.now() + MAIN_SWEEP_DEADLINE_MS);
    started.child.kill("SIGTERM");
    const code = await Promise.race([started.exit, sleep(SHUTDOWN_TIMEOUT_MS, "timeout")]);

    expect(swept, `not swept within ${MAIN_SWEEP_DEADLINE_MS} ms:\n${started.stdout()}`).toBe(true);
    expect(code).toBe(0);
  });
});
