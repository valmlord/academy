import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import Docker from "dockerode";
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyDockerError } from "../../../src/docker/classify.js";
import { DockerEngine, ENGINE_API_VERSION } from "../../../src/docker/engine.js";
import {
  DockerApiError,
  DockerResponseShapeError,
  DockerUnavailableError,
} from "../../../src/errors.js";
import { bytesOf } from "../../support/tar-fixture.js";

// A daemon on a temp unix socket whose handler each test sets, so `pnpm test` stays Docker-free.
const PROJECTS = "/workspace/home/.claude/projects";
const CONTAINER = "c0ffee";
const TIMEOUT_MS = 200;
const DEADLINE_MS = 2_000;
const OK = 200;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
/** Larger than one read, so part of the ended body still waits in buffers while the first write stalls. */
const COMPLETE_BODY_BYTES = 137_890;
const FIRST_WRITE_STALL_MS = 800;

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

let server: Server | undefined;
let directory: string | undefined;
const sockets = new Set<Socket>();

afterEach(async () => {
  vi.restoreAllMocks();
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  const open = server;
  server = undefined;
  if (open !== undefined) await new Promise<void>((resolve) => open.close(() => resolve()));
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

function json(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(body));
}

async function daemon(handler: Handler): Promise<string> {
  directory = await mkdtemp(join(tmpdir(), "wks-archive-"));
  const socketPath = join(directory, "docker.sock");
  const http = createServer(handler);
  http.on("connection", (socket: Socket) => sockets.add(socket));
  server = http;
  await new Promise<void>((resolve) => http.listen(socketPath, resolve));
  return socketPath;
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

/** Resolves with whether the stream closed before the deadline. */
async function closesWithin(stream: NodeJS.ReadableStream, deadlineMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), deadlineMs);
    stream.once("close", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

describe("engine archive read", () => {
  it("streams the daemon's bytes unchanged for a GET of the path", async () => {
    const body = randomBytes(70 * 1024);
    const seen: { method?: string; pathname?: string; path?: string | null } = {};
    const engine = new DockerEngine({
      socketPath: await daemon((request, response) => {
        const url = new URL(request.url ?? "/", "http://daemon");
        seen.method = request.method;
        seen.pathname = url.pathname;
        seen.path = url.searchParams.get("path");
        response.statusCode = OK;
        response.setHeader("Content-Type", "application/x-tar");
        response.end(body);
      }),
    });

    const archive = await engine.getArchive(CONTAINER, PROJECTS);

    if (archive === null) throw new Error("fixture daemon answered 404");
    expect(await bytesOf(archive.stream)).toEqual(body);
    expect(seen).toEqual({
      method: "GET",
      pathname: `/${ENGINE_API_VERSION}/containers/${CONTAINER}/archive`,
      path: PROJECTS,
    });
    expect(archive.error()).toBeUndefined();
  });

  it("answers null when Docker answers 404", async () => {
    const engine = new DockerEngine({
      socketPath: await daemon((_, response) => json(response, NOT_FOUND, { message: "fixture" })),
    });

    expect(await engine.getArchive(CONTAINER, PROJECTS)).toBeNull();
  });

  it("rejects any other error status instead of reading it as absent", async () => {
    const engine = new DockerEngine({
      socketPath: await daemon((_, response) =>
        json(response, SERVER_ERROR, { message: "fixture" }),
      ),
    });

    const failure = await rejectionOf(engine.getArchive(CONTAINER, PROJECTS));

    expect(failure).toBeInstanceOf(DockerApiError);
    expect(failure).toMatchObject({ operation: "get archive", statusCode: SERVER_ERROR });
  });

  it("refuses a result that is not a stream", async () => {
    const original = Docker.prototype.getContainer;
    vi.spyOn(Docker.prototype, "getContainer").mockImplementation(function (this: Docker, id) {
      const handle = original.call(this, id);
      handle.getArchive = async () => "not a stream";
      return handle;
    });
    const engine = new DockerEngine({ socketPath: await daemon((_, response) => response.end()) });

    const failure = await rejectionOf(engine.getArchive(CONTAINER, PROJECTS));

    expect(failure).toBeInstanceOf(DockerResponseShapeError);
    expect(failure).toMatchObject({ operation: "get archive", issuePath: "stream" });
  });

  it.each([
    {
      stalled: "the daemon",
      handler: ((_, response) => {
        response.writeHead(OK, { "Content-Type": "application/x-tar" });
        response.write(randomBytes(1024));
      }) satisfies Handler,
      isRead: true,
    },
    {
      stalled: "the consumer",
      handler: ((_, response) => {
        response.writeHead(OK, { "Content-Type": "application/x-tar" });
        response.write(randomBytes(8 * 1024 * 1024));
      }) satisfies Handler,
      isRead: false,
    },
  ])(
    "ends an idle archive with an unavailable error, never with a short clean end: $stalled stalls",
    async ({ handler, isRead }) => {
      const engine = new DockerEngine({ socketPath: await daemon(handler), timeoutMs: TIMEOUT_MS });
      const archive = await engine.getArchive(CONTAINER, PROJECTS);
      if (archive === null) throw new Error("fixture daemon answered 404");
      if (isRead) archive.stream.resume();

      const isClosed = await closesWithin(archive.stream, DEADLINE_MS);

      expect(isClosed).toBe(true);
      const classified = classifyDockerError("get archive", archive.error());
      expect(classified).toBeInstanceOf(DockerUnavailableError);
      expect(classified).toMatchObject({ errnoCode: "ECONNRESET" });
    },
  );

  it("ends an idle archive with an unavailable error, never with a short clean end: the reader stalls after the whole response arrived", async () => {
    const body = randomBytes(COMPLETE_BODY_BYTES);
    const engine = new DockerEngine({
      socketPath: await daemon((_, response) => {
        response.writeHead(OK, { "Content-Type": "application/x-tar" });
        response.end(body);
      }),
      timeoutMs: TIMEOUT_MS,
    });
    const archive = await engine.getArchive(CONTAINER, PROJECTS);
    if (archive === null) throw new Error("fixture daemon answered 404");
    const written: Buffer[] = [];
    let isFirstWrite = true;
    const slowReader = new Writable({
      write(chunk: Buffer, _encoding, done) {
        written.push(chunk);
        const delayMs = isFirstWrite ? FIRST_WRITE_STALL_MS : 0;
        isFirstWrite = false;
        setTimeout(done, delayMs);
      },
    });

    const isResolved = await pipeline(archive.stream, slowReader).then(
      () => true,
      () => false,
    );

    if (isResolved) {
      expect(Buffer.concat(written)).toEqual(body);
    } else {
      const classified = classifyDockerError("get archive", archive.error());
      expect(classified).toBeInstanceOf(DockerUnavailableError);
      expect(classified).toMatchObject({ errnoCode: "ECONNRESET" });
    }
  });
});
