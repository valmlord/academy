import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { DockerEngine } from "../../../src/docker/engine.js";
import { shellSweepExecCreateBody } from "../../../src/docker/spec.js";
import { listFilter } from "../../../src/identity.js";

// U-engine-abort (#481): a call given a signal is cut when the signal aborts and reports the abort, not a Docker
// failure; one whose signal already aborted never opens a connection; and the signal never reaches a request URL.
// Temp unix sockets stand in for the daemon, so `pnpm test` stays Docker-free.

/** The engine's inactivity timeout here: an uncut call to the silent daemon ends after it. */
const ENGINE_TIMEOUT_MS = 1_000;
const ABORT_AFTER_MS = 50;
/** Far below the inactivity timeout, so only a cut call settles in time. */
const CUT_DEADLINE_MS = 500;
/** Long enough for a connection Node opened to reach the daemon's `connection` event. */
const CONNECTION_BARRIER_MS = 100;

let server: Server | undefined;
let directory: string | undefined;
const sockets = new Set<Socket>();

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  const open = server;
  server = undefined;
  if (open !== undefined) await new Promise<void>((resolve) => open.close(() => resolve()));
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

/** A daemon that accepts every connection, counts it and never answers. */
async function silentDaemon(): Promise<{ socketPath: string; connections: () => number }> {
  directory = await mkdtemp(join(tmpdir(), "wks-abort-"));
  const socketPath = join(directory, "docker.sock");
  let connections = 0;
  const silent = createServer((socket) => {
    connections += 1;
    sockets.add(socket);
  });
  server = silent;
  await new Promise<void>((resolve) => silent.listen(socketPath, resolve));
  return { socketPath, connections: () => connections };
}

/** Settles with the rejection, or `null` when the call resolved. */
function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => null,
    (error: unknown) => error,
  );
}

interface EngineRow {
  method: string;
  operation: string;
  call: (engine: DockerEngine, signal: AbortSignal) => Promise<unknown>;
}

const ENGINE_ROWS: EngineRow[] = [
  {
    method: "listContainers",
    operation: "list containers",
    call: (engine, signal) => engine.listContainers(listFilter("t"), signal),
  },
  {
    method: "listVolumes",
    operation: "list volumes",
    call: (engine, signal) => engine.listVolumes(listFilter("t", "volume"), signal),
  },
  {
    method: "inspectContainer",
    operation: "inspect container",
    call: (engine, signal) => engine.inspectContainer("c", signal),
  },
  {
    method: "inspectVolume",
    operation: "inspect volume",
    call: (engine, signal) => engine.inspectVolume("v", signal),
  },
  {
    method: "stopContainer",
    operation: "stop container",
    call: (engine, signal) => engine.stopContainer("c", 10, signal),
  },
  {
    method: "removeContainer",
    operation: "remove container",
    call: (engine, signal) => engine.removeContainer("c", { force: false }, signal),
  },
  {
    method: "createExec",
    operation: "create exec",
    call: (engine, signal) => engine.createExec("c", shellSweepExecCreateBody([]), signal),
  },
  {
    method: "startDetachedExec",
    operation: "start detached exec",
    call: (engine, signal) => engine.startDetachedExec("e", signal),
  },
  {
    method: "inspectExec",
    operation: "inspect exec",
    call: (engine, signal) => engine.inspectExec("e", signal),
  },
];

describe("DockerEngine with a signal (#481)", () => {
  it.each(ENGINE_ROWS)(
    "U-engine-abort: $method to a silent daemon rejects as aborted at $operation within 500 ms of an abort 50 ms in",
    async ({ operation, call }) => {
      const { socketPath } = await silentDaemon();
      const engine = new DockerEngine({ socketPath, timeoutMs: ENGINE_TIMEOUT_MS });
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), ABORT_AFTER_MS);
      const started = Date.now();

      const failure = await failureOf(call(engine, controller.signal)).finally(() =>
        clearTimeout(abortTimer),
      );

      expect(failure).toMatchObject({ name: "OperationAbortedError", operation });
      expect(Date.now() - started).toBeLessThan(CUT_DEADLINE_MS);
    },
  );

  it("U-engine-abort-pre: a call whose signal already aborted is refused without a connection", async () => {
    const daemon = await silentDaemon();
    const engine = new DockerEngine({
      socketPath: daemon.socketPath,
      timeoutMs: ENGINE_TIMEOUT_MS,
    });
    const controller = new AbortController();
    controller.abort();

    const failure = await failureOf(engine.listContainers(listFilter("t"), controller.signal));
    await sleep(CONNECTION_BARRIER_MS);

    expect(failure).toMatchObject({ name: "OperationAbortedError", operation: "list containers" });
    expect(daemon.connections()).toBe(0);
  });
});

/** The status and body the answering daemon sends for each kind of request the URL rows make. */
function answerOf(method: string | undefined, url: string): { status: number; body: string } {
  if (method === "GET" && url.includes("/containers/json")) return { status: 200, body: "[]" };
  if (method === "GET" && url.includes("/volumes")) {
    return { status: 200, body: '{"Volumes":[],"Warnings":[]}' };
  }
  if (method === "GET") return { status: 404, body: '{"message":"no such container"}' };
  return { status: 204, body: "" };
}

/** Runs `call` once without a signal and once with a live one against an answering daemon; returns the URLs. */
async function urlsOf(
  call: (engine: DockerEngine, signal: AbortSignal | undefined) => Promise<unknown>,
): Promise<string[]> {
  const temp = await mkdtemp(join(tmpdir(), "wks-abort-url-"));
  const urls: string[] = [];
  const http = createHttpServer((request, response) => {
    const url = request.url ?? "";
    urls.push(url);
    const { status, body } = answerOf(request.method, url);
    response.writeHead(status, { "Content-Type": "application/json", Connection: "close" });
    response.end(body);
  });
  try {
    const socketPath = join(temp, "docker.sock");
    await new Promise<void>((resolve) => http.listen(socketPath, resolve));
    const engine = new DockerEngine({ socketPath });
    await call(engine, undefined);
    await call(engine, new AbortController().signal);
    return urls;
  } finally {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    await rm(temp, { recursive: true, force: true });
  }
}

describe("DockerEngine request URLs with and without a signal (#481, pin)", () => {
  it.each<{
    method: string;
    call: (engine: DockerEngine, signal: AbortSignal | undefined) => Promise<unknown>;
  }>([
    {
      method: "listContainers",
      call: (engine, signal) => engine.listContainers(listFilter("t"), signal),
    },
    {
      method: "listVolumes",
      call: (engine, signal) => engine.listVolumes(listFilter("t", "volume"), signal),
    },
    {
      method: "inspectContainer (404)",
      call: (engine, signal) => engine.inspectContainer("c", signal),
    },
    {
      method: "stopContainer (204)",
      call: (engine, signal) => engine.stopContainer("c", 10, signal),
    },
    {
      method: "removeContainer (204)",
      call: (engine, signal) => engine.removeContainer("c", { force: false }, signal),
    },
  ])(
    "U-engine-url: $method sends no abortSignal in its URL, with or without a signal",
    async ({ call }) => {
      const urls = await urlsOf(call);

      expect(urls).toHaveLength(2);
      expect(urls.filter((url) => url.includes("abortSignal"))).toEqual([]);
    },
  );
});
