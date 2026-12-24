import { once } from "node:events";
import type { Server as HttpServer } from "node:http";
import { type AddressInfo, connect, createServer, type Server, Socket } from "node:net";
import type { Duplex } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEgressServer, type EgressServerOptions } from "../../../src/egress/server.js";

// Real TCP sockets on 127.0.0.1. The two seams replace the network only: `lookup` answers from the script of each
// case and `connectUpstream` connects to a local server, while the policy and the address rule run for real.

const PUBLIC = "160.79.104.10";
const CONNECT_ALLOWED =
  "CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: api.anthropic.com:443\r\n\r\n";
const PIECE_BYTES = 16_384;
// Any byte that reaches a closed fd draws the reset, and at this size what a client sends in the cases below fits in the loopback buffers, so a proxy that stops reading shows as a missing close, not a stalled client.
const CLIENT_PIECE_BYTES = 1_024;
// An unread body stops the proxy's socket reading only once the request stream holds more than its high-water mark
// (the socket's, 65_536 on Node 22), so case 23 sends more than that and mutant M5 shows.
const BODY_PREFIX_BYTES = 80 * 1_024;

const cleanups: Array<() => Promise<void>> = [];
let logLines: string[] = [];

beforeEach(() => {
  logLines = [];
  const write = process.stdout.write.bind(process.stdout);
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array): boolean => {
    const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    if (!text.startsWith('{"event":"egress')) return write(chunk);
    logLines.push(...text.split("\n").filter((line) => line !== ""));
    return true;
  });
});

afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

function linesOf(event: string): unknown[] {
  return logLines
    .map((line): unknown => JSON.parse(line))
    .filter(
      (record) =>
        typeof record === "object" && record !== null && Reflect.get(record, "event") === event,
    );
}

async function waitFor(
  condition: () => boolean,
  timeoutMs: number,
  message: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`${message} (waited ${timeoutMs} ms)`);
    await delay(5);
  }
}

// Not events.once: it rejects on the stream's `error`, which several cases provoke on purpose.
function closeOf(stream: Duplex): Promise<void> {
  return new Promise((resolve) => stream.once("close", () => resolve()));
}

/**
 * Returns a closer that destroys the socket and waits for its `close`, so the proxy's close listeners have run
 * and a tunnel's egress-closed line lands in this test's capture, not in the next one's. The wait is registered
 * now: `closed` turns true before the `close` event is emitted, so it cannot tell whether the listeners ran.
 */
function closerOf(socket: Socket): () => Promise<void> {
  const closed = closeOf(socket);
  return async () => {
    socket.destroy();
    await closed;
  };
}

/** Listens on an ephemeral port and registers a cleanup that closes every socket the server accepted. */
async function listen(server: Server | HttpServer): Promise<number> {
  const closers: Array<() => Promise<void>> = [];
  server.on("connection", (socket: Socket) => closers.push(closerOf(socket)));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanups.push(async () => {
    await Promise.all(closers.map((close) => close()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("server has no TCP address");
  return address.port;
}

interface Upstream {
  readonly port: number;
  /** Server-side sockets, in accept order. */
  readonly accepted: Socket[];
}

/** An echo server, or with `isKeeping` one that keeps each socket it accepts and writes nothing. */
async function startUpstream(isKeeping = false): Promise<Upstream> {
  const accepted: Socket[] = [];
  const server = createServer((socket) => {
    accepted.push(socket);
    // A reset from the proxy side is expected in several cases; it must not fail the run.
    socket.on("error", () => undefined);
    if (!isKeeping) socket.pipe(socket);
  });
  return { port: await listen(server), accepted };
}

interface Seams {
  readonly lookupCalls: string[];
  readonly connectCalls: Array<[string, number]>;
  readonly upstreamSockets: Socket[];
  readonly options: EgressServerOptions;
}

function seams(answer: (host: string) => Promise<readonly string[]>, upstreamPort: number): Seams {
  const lookupCalls: string[] = [];
  const connectCalls: Array<[string, number]> = [];
  const upstreamSockets: Socket[] = [];
  return {
    lookupCalls,
    connectCalls,
    upstreamSockets,
    options: {
      lookup: (host) => {
        lookupCalls.push(host);
        return answer(host);
      },
      connectUpstream: (address, port) => {
        connectCalls.push([address, port]);
        const socket = connect(upstreamPort, "127.0.0.1");
        upstreamSockets.push(socket);
        cleanups.push(closerOf(socket));
        return socket;
      },
    },
  };
}

interface Proxy {
  readonly port: number;
  /** The proxy's own client sockets, in the order their CONNECTs arrived. */
  readonly connectSockets: Duplex[];
  /** The proxy's accepted sockets, in accept order. */
  readonly accepted: Socket[];
}

async function startProxy(options: EgressServerOptions): Promise<Proxy> {
  const server = createEgressServer(options);
  const connectSockets: Duplex[] = [];
  server.on("connect", (_request, socket) => connectSockets.push(socket));
  const accepted: Socket[] = [];
  server.on("connection", (socket: Socket) => accepted.push(socket));
  return { port: await listen(server), connectSockets, accepted };
}

interface Client {
  readonly socket: Socket;
  readonly errors: unknown[];
  text(): string;
  isClosed(): boolean;
}

async function openClient(port: number, request?: string): Promise<Client> {
  const socket = connect(port, "127.0.0.1");
  const errors: unknown[] = [];
  let received = Buffer.alloc(0);
  let isClosed = false;
  socket.on("error", (error) => errors.push(error));
  socket.on("data", (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
  });
  socket.on("close", () => {
    isClosed = true;
  });
  cleanups.push(async () => {
    socket.destroy();
  });
  await once(socket, "connect");
  if (request !== undefined) socket.write(request);
  return { socket, errors, text: () => received.toString("latin1"), isClosed: () => isClosed };
}

async function statusOf(client: Client, timeoutMs = 2_000): Promise<number> {
  const statusLine = /^HTTP\/1\.1 (\d{3}) /;
  await waitFor(() => statusLine.test(client.text()), timeoutMs, "no status line");
  return Number(statusLine.exec(client.text())?.[1]);
}

async function connectStatus(port: number, request = CONNECT_ALLOWED): Promise<number> {
  return statusOf(await openClient(port, request));
}

const answering = (addresses: readonly string[]) => async (): Promise<readonly string[]> =>
  addresses;

interface Filled {
  readonly client: Socket;
  readonly proxyClient: Duplex;
  readonly written: Buffer;
  readonly upstreamClosed: Promise<void>;
  readonly proxy: Proxy;
}

/**
 * Fills the path toward a paused client until bytes queue in the proxy's client socket, then writes one more
 * piece and ends the upstream side. Resolves once the end is written.
 */
async function fillThenEnd(options: EgressServerOptions): Promise<Filled> {
  const upstream = await startUpstream(true);
  const seam = seams(answering([PUBLIC]), upstream.port);
  const proxy = await startProxy({ ...seam.options, ...options });

  const client = connect(proxy.port, "127.0.0.1");
  client.on("error", () => undefined);
  cleanups.push(async () => {
    client.destroy();
  });
  await once(client, "connect");
  client.write(CONNECT_ALLOWED);
  await waitFor(() => upstream.accepted.length === 1, 2_000, "no upstream connection");
  const server = upstream.accepted[0];
  const proxyClient = proxy.connectSockets[0];
  const proxyUpstream = seam.upstreamSockets[0];
  if (server === undefined || proxyClient === undefined || proxyUpstream === undefined) {
    throw new Error("tunnel sockets missing");
  }
  expect(2 * PIECE_BYTES).toBeLessThan(proxyClient.writableHighWaterMark);
  const upstreamClosed = closeOf(proxyUpstream);

  const pieces: Buffer[] = [];
  const writePiece = (): void => {
    const piece = Buffer.alloc(PIECE_BYTES, pieces.length % 251);
    pieces.push(piece);
    server.write(piece);
  };
  const fillDeadline = Date.now() + 2_000;
  while (proxyClient.writableLength === 0) {
    if (Date.now() > fillDeadline) {
      throw new Error("the proxy's client socket queued nothing within 2000 ms of writing");
    }
    writePiece();
    await delay(5);
  }
  writePiece();
  server.end();
  return { client, proxyClient, written: Buffer.concat(pieces), upstreamClosed, proxy };
}

const ZEROS = (): Buffer => Buffer.alloc(CLIENT_PIECE_BYTES);

const TIMEOUT_408 = {
  headersTimeoutMs: 300,
  requestTimeoutMs: 600,
  connectionsCheckingIntervalMs: 100,
};

const GET_ABS = "GET http://api.anthropic.com/ HTTP/1.1\r\nHost: api.anthropic.com\r\n\r\n";
const EXPECT_GET =
  "GET http://api.anthropic.com/ HTTP/1.1\r\nHost: api.anthropic.com\r\nExpect: x-unknown\r\n\r\n";
const CONNECT_BEHIND_405 = `${GET_ABS}CONNECT api.anthropic.com:443 HTTP/1.1\r\n\r\n`;

interface AnsweredReadLate {
  readonly client: Client;
  readonly proxy: Proxy;
  readonly seam: Seams;
}

/**
 * Sends `request` from a paused client, keeps sending `nextPiece` every 5 ms, reads only 300 ms after the proxy
 * finished writing its answer, and waits for both sides to close.
 */
async function answerReadLate(
  options: EgressServerOptions,
  request: string,
  nextPiece: (isAnswered: boolean) => string | Buffer | null,
): Promise<AnsweredReadLate> {
  const upstream = await startUpstream();
  const seam = seams(answering([PUBLIC]), upstream.port);
  const proxy = await startProxy({ ...seam.options, drainDeadlineMs: 5_000, ...options });
  const client = await openClient(proxy.port, request);
  client.socket.pause();
  const sender = setInterval(() => {
    if (!client.socket.writable) return;
    const piece = nextPiece(proxy.accepted[0]?.writableFinished === true);
    if (piece !== null) client.socket.write(piece);
  }, 5);
  cleanups.push(async () => clearInterval(sender));

  await waitFor(
    () => proxy.accepted[0]?.writableFinished === true,
    2_000,
    "the proxy did not finish writing its answer",
  );
  await delay(300);
  client.socket.resume();
  await waitFor(() => client.isClosed(), 5_000, "client not closed");
  clearInterval(sender);
  await waitFor(
    () => proxy.accepted[0]?.destroyed === true,
    1_000,
    "the proxy's socket did not close after the client's FIN",
  );
  return { client, proxy, seam };
}

describe("I-egress", () => {
  it("case 1: tunnels to exactly the checked address, head bytes first", async () => {
    const upstream = await startUpstream();
    const seam = seams(answering([PUBLIC]), upstream.port);
    const proxy = await startProxy(seam.options);

    const client = await openClient(proxy.port, `${CONNECT_ALLOWED}early-`);
    const status = await statusOf(client);
    await waitFor(() => client.text().endsWith("early-"), 2_000, "head bytes not echoed");
    client.socket.write("hello");
    await waitFor(() => client.text().endsWith("early-hello"), 2_000, "tunnel bytes not echoed");

    expect(status).toBe(200);
    expect(client.text()).toMatch(/\r\n\r\nearly-hello$/);
    expect(seam.lookupCalls).toEqual(["api.anthropic.com"]);
    expect(seam.connectCalls).toEqual([[PUBLIC, 443]]);
  });

  it("case 2: refuses an answer that mixes a public and a private address", async () => {
    const upstream = await startUpstream();
    const seam = seams(answering([PUBLIC, "10.0.0.1"]), upstream.port);
    const proxy = await startProxy(seam.options);

    const status = await connectStatus(proxy.port);

    expect(status).toBe(403);
    expect(seam.connectCalls).toEqual([]);
  });

  it.each(["127.0.0.1", "::1", "169.254.169.254", "::ffff:10.0.0.1", "fd00::1", "100.64.0.1"])(
    "case 3: refuses an allowed name that resolves to %s",
    async (address) => {
      const upstream = await startUpstream();
      const seam = seams(answering([address]), upstream.port);
      const proxy = await startProxy(seam.options);

      const status = await connectStatus(proxy.port);

      expect(status).toBe(403);
      expect(seam.connectCalls).toEqual([]);
    },
  );

  it.each(["example.com:443", "api.anthropic.com:80"])(
    "case 4: refuses %s without a lookup",
    async (target) => {
      const upstream = await startUpstream();
      const seam = seams(answering([PUBLIC]), upstream.port);
      const proxy = await startProxy(seam.options);

      const status = await connectStatus(proxy.port, `CONNECT ${target} HTTP/1.1\r\n\r\n`);

      expect(status).toBe(403);
      expect(seam.lookupCalls).toEqual([]);
      expect(linesOf("egress")).toEqual([expect.objectContaining({ reason: "target", target })]);
    },
  );

  it("case 5: answers 502 to a failed lookup and 504 to a lookup that never settles", async () => {
    const upstream = await startUpstream();
    const failing = seams(
      () => Promise.reject(Object.assign(new Error("not found"), { code: "ENOTFOUND" })),
      upstream.port,
    );
    const hanging = seams(() => new Promise<readonly string[]>(() => undefined), upstream.port);
    const failingProxy = await startProxy(failing.options);
    const hangingProxy = await startProxy({ ...hanging.options, setupDeadlineMs: 300 });

    const failedStatus = await connectStatus(failingProxy.port);
    const startedAt = Date.now();
    const hungStatus = await connectStatus(hangingProxy.port);
    const elapsedMs = Date.now() - startedAt;

    expect(failedStatus).toBe(502);
    expect(hungStatus).toBe(504);
    expect(elapsedMs).toBeLessThan(300 + 500);
  });

  it("case 6: answers 502 when the upstream connect is refused", async () => {
    const closed = createServer();
    const closedPort = await listen(closed);
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const seam = seams(answering([PUBLIC]), closedPort);
    const proxy = await startProxy(seam.options);

    const status = await connectStatus(proxy.port);

    expect(status).toBe(502);
    expect(seam.connectCalls).toEqual([[PUBLIC, 443]]);
  });

  it("case 7: answers 405 to any other method and closes the connection", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy(seams(answering([PUBLIC]), upstream.port).options);

    const client = await openClient(
      proxy.port,
      "GET http://api.anthropic.com/ HTTP/1.1\r\nHost: api.anthropic.com\r\n\r\n",
    );
    const status = await statusOf(client);
    await waitFor(() => client.isClosed(), 2_000, "connection not closed");

    expect(status).toBe(405);
  });

  it("case 8: answers 431 to an oversized header and 408 to a slow sender", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      maxHeaderSize: 1_024,
      headersTimeoutMs: 300,
      requestTimeoutMs: 600,
      connectionsCheckingIntervalMs: 100,
    });

    const oversized = await openClient(
      proxy.port,
      `CONNECT api.anthropic.com:443 HTTP/1.1\r\nX-Pad: ${"a".repeat(2_048)}\r\n\r\n`,
    );
    const oversizedStatus = await statusOf(oversized);
    const startedAt = Date.now();
    const slow = await openClient(proxy.port, "CONNECT api.anthropic.com:443 HT");
    const slowStatus = await statusOf(slow, 3_000);
    await waitFor(() => slow.isClosed(), 3_000, "slow sender not closed");
    const elapsedMs = Date.now() - startedAt;

    expect(oversizedStatus).toBe(431);
    expect(slowStatus).toBe(408);
    expect(elapsedMs).toBeLessThanOrEqual(300 + 2 * 100);
  });

  it("case 9: answers 503 above capacity and frees the slot when a tunnel closes", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      maxSlots: 2,
    });

    const first = await openClient(proxy.port, CONNECT_ALLOWED);
    const second = await openClient(proxy.port, CONNECT_ALLOWED);
    const openStatuses = [await statusOf(first), await statusOf(second)];
    const fullStatus = await connectStatus(proxy.port);
    first.socket.end();
    await waitFor(() => linesOf("egress-closed").length === 1, 2_000, "tunnel not closed");
    const freedStatus = await connectStatus(proxy.port);

    expect(openStatuses).toEqual([200, 200]);
    expect(fullStatus).toBe(503);
    expect(freedStatus).toBe(200);
  });

  it("case 10: closes an idle tunnel and keeps a busy one past the request timeout", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      idleTimeoutMs: 300,
      headersTimeoutMs: 200,
      requestTimeoutMs: 400,
      connectionsCheckingIntervalMs: 100,
    });

    const idle = await openClient(proxy.port, CONNECT_ALLOWED);
    const idleStatus = await statusOf(idle);
    const busy = await openClient(proxy.port, CONNECT_ALLOWED);
    const busyStatus = await statusOf(busy);
    for (let tick = 0; tick < 10; tick += 1) {
      busy.socket.write(`${tick}`);
      await delay(100);
    }
    await waitFor(() => idle.isClosed(), 2_000, "idle tunnel not closed");
    const idleUpstream = upstream.accepted[0];
    await waitFor(() => idleUpstream?.destroyed === true, 2_000, "idle upstream not closed");

    expect([idleStatus, busyStatus]).toEqual([200, 200]);
    expect(busy.isClosed()).toBe(false);
    expect(busy.text()).toMatch(/0123456789$/);
    expect(linesOf("egress-closed")).toEqual([expect.objectContaining({ end: "idle" })]);
  });

  it("case 11: a client reset mid-tunnel closes the upstream and frees the slot", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      maxSlots: 1,
      idleTimeoutMs: 10_000,
    });

    const client = await openClient(proxy.port, CONNECT_ALLOWED);
    const status = await statusOf(client);
    await waitFor(() => upstream.accepted.length === 1, 2_000, "no upstream connection");
    const upstreamSide = upstream.accepted[0];
    if (upstreamSide === undefined) throw new Error("no upstream socket");
    const upstreamClosed = closeOf(upstreamSide);
    client.socket.resetAndDestroy();
    const closedWithin = await Promise.race([
      upstreamClosed.then(() => true),
      delay(1_000).then(() => false),
    ]);
    await waitFor(() => linesOf("egress-closed").length > 0, 1_000, "no egress-closed line");
    const nextStatus = await connectStatus(proxy.port);

    expect(status).toBe(200);
    expect(closedWithin).toBe(true);
    expect(linesOf("egress-closed")).toHaveLength(1);
    expect(nextStatus).toBe(200);
  });

  it("case 12: logs no header value", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy(seams(answering([PUBLIC]), upstream.port).options);

    const client = await openClient(
      proxy.port,
      "CONNECT api.anthropic.com:443 HTTP/1.1\r\nProxy-Authorization: Basic c2VjcmV0LXZhbHVl\r\n" +
        "X-Note: c2VjcmV0LXZhbHVl\r\n\r\n",
    );
    const status = await statusOf(client);
    client.socket.end();
    await waitFor(() => linesOf("egress-closed").length === 1, 2_000, "tunnel not closed");

    expect(status).toBe(200);
    expect(logLines.filter((line) => line.includes("c2VjcmV0LXZhbHVl"))).toEqual([]);
    expect(linesOf("egress")).toEqual([
      {
        event: "egress",
        decision: "allow",
        reason: null,
        target: "api.anthropic.com:443",
        address: PUBLIC,
        client: "127.0.0.1",
      },
    ]);
  });

  it("case 13: refuses an empty lookup answer with no address", async () => {
    const upstream = await startUpstream();
    const seam = seams(answering([]), upstream.port);
    const proxy = await startProxy(seam.options);

    const status = await connectStatus(proxy.port);

    expect(status).toBe(403);
    expect(seam.connectCalls).toEqual([]);
    expect(linesOf("egress")).toEqual([
      expect.objectContaining({ decision: "deny", reason: "address", address: null }),
    ]);
  });

  it.each([
    ["14a", "a reset", (socket: Socket) => void socket.resetAndDestroy()],
    ["14b", "a FIN", (socket: Socket) => void socket.end()],
  ])(
    "case %s: a client that leaves with %s during the lookup keeps its slot until the lookup returns",
    async (_id, _how, leave) => {
      const upstream = await startUpstream();
      let releaseLookup: (addresses: readonly string[]) => void = () => undefined;
      const held = new Promise<readonly string[]>((resolve) => {
        releaseLookup = resolve;
      });
      const seam = seams(
        (): Promise<readonly string[]> =>
          seam.lookupCalls.length === 1 ? held : answering([PUBLIC])(),
        upstream.port,
      );
      const proxy = await startProxy({ ...seam.options, maxSlots: 1 });

      const leaving = await openClient(proxy.port, CONNECT_ALLOWED);
      await waitFor(() => seam.lookupCalls.length === 1, 2_000, "lookup not called");
      leave(leaving.socket);
      await delay(100);
      const heldStatus = await connectStatus(proxy.port);
      releaseLookup([PUBLIC]);
      await delay(200);
      const connectsAfterRelease = [...seam.connectCalls];
      const nextStatus = await connectStatus(proxy.port);

      expect(heldStatus).toBe(503);
      expect(connectsAfterRelease).toEqual([]);
      expect(nextStatus).toBe(200);
    },
  );

  it("case 15: delivers the whole tail after a clean upstream end", async () => {
    const filled = await fillThenEnd({ idleTimeoutMs: 10_000 });
    const errors: unknown[] = [];
    filled.client.on("error", (error) => errors.push(error));

    await filled.upstreamClosed;
    const chunks: Buffer[] = [];
    filled.client.on("data", (chunk: Buffer) => chunks.push(chunk));
    await once(filled.client, "end");
    const received = Buffer.concat(chunks);
    const body = received.subarray(received.indexOf("\r\n\r\n") + 4);

    expect(received.toString("latin1", 0, 12)).toBe("HTTP/1.1 200");
    expect(body.equals(filled.written)).toBe(true);
    expect(errors).toEqual([]);
  }, 10_000);

  it("case 16: destroys a socket left draining at the drain deadline and frees its slot", async () => {
    // On the real clock a slow host can reach the deadline before the probe, which then finds the slot already free.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const drainDeadlineMs = 500;
    const trickleAtMs = 250;
    const filled = await fillThenEnd({ maxSlots: 1, idleTimeoutMs: 10_000, drainDeadlineMs });
    const drainingSocket = filled.proxy.accepted[0];
    if (drainingSocket === undefined) throw new Error("the proxy accepted no socket");

    await filled.upstreamClosed;
    const queuedAtUpstreamClose = filled.proxyClient.writableLength;
    vi.advanceTimersByTime(trickleAtMs);
    const bytesReadBeforeTrickle = drainingSocket.bytesRead;
    filled.client.write("x");
    await waitFor(
      () => drainingSocket.bytesRead > bytesReadBeforeTrickle,
      2_000,
      "the draining socket read no byte",
    );
    vi.advanceTimersByTime(drainDeadlineMs - trickleAtMs - 1);
    const whileDrainingStatus = await connectStatus(filled.proxy.port);
    const isDestroyedBeforeDeadline = drainingSocket.destroyed;
    const closedLinesWhileDraining = linesOf("egress-closed").length;
    vi.advanceTimersByTime(1);
    const isDestroyedAtDeadline = drainingSocket.destroyed;

    expect(queuedAtUpstreamClose).toBeGreaterThan(0);
    expect(whileDrainingStatus).toBe(503);
    expect(isDestroyedBeforeDeadline, "destroyed 1 ms before the drain deadline").toBe(false);
    expect(closedLinesWhileDraining).toBe(0);
    expect(isDestroyedAtDeadline, "not destroyed at the drain deadline").toBe(true);

    await waitFor(() => linesOf("egress-closed").length > 0, 1_000, "no egress-closed line");
    const nextStatus = await connectStatus(filled.proxy.port);

    expect(linesOf("egress-closed")).toHaveLength(1);
    expect(nextStatus).toBe(200);
  }, 10_000);

  it("case 17: delivers a 512 KiB tail to a client that keeps sending after the upstream's clean end", async () => {
    const tail = Buffer.alloc(512 * 1024, 0x61);
    const upstream = await startUpstream(true);
    const seam = seams(answering([PUBLIC]), upstream.port);
    const proxy = await startProxy({
      ...seam.options,
      idleTimeoutMs: 10_000,
      drainDeadlineMs: 5_000,
    });
    const client = await openClient(proxy.port, CONNECT_ALLOWED);
    const status = await statusOf(client);
    await waitFor(() => upstream.accepted.length === 1, 2_000, "no upstream connection");
    const server = upstream.accepted[0];
    const proxyUpstream = seam.upstreamSockets[0];
    if (server === undefined || proxyUpstream === undefined)
      throw new Error("tunnel sockets missing");
    const upstreamClosed = closeOf(proxyUpstream);
    const headLength = client.text().length;
    client.socket.pause();
    const sender = setInterval(() => {
      if (client.socket.writable) client.socket.write(Buffer.alloc(CLIENT_PIECE_BYTES));
    }, 5);
    cleanups.push(async () => clearInterval(sender));

    server.end(tail);
    const isUpstreamClosedInTime = await Promise.race([
      upstreamClosed.then(() => true),
      delay(2_000).then(() => false),
    ]);
    if (!isUpstreamClosedInTime) {
      throw new Error(
        "the proxy's upstream did not close within 2000 ms: the tail did not fit in the socket buffers",
      );
    }
    await delay(300);
    client.socket.resume();
    await waitFor(() => client.isClosed(), 5_000, "client not closed");
    clearInterval(sender);
    await waitFor(
      () => linesOf("egress-closed").length === 1,
      1_000,
      "no egress-closed line after the client closed",
    );

    expect(status).toBe(200);
    expect(client.text().length - headLength).toBe(tail.length);
    expect(client.errors).toEqual([]);
    expect(linesOf("egress-closed")).toEqual([
      expect.objectContaining({ end: "upstream", bytesDown: tail.length }),
    ]);
    const durations = linesOf("egress-closed").map((line): unknown =>
      typeof line === "object" && line !== null && "durationMs" in line ? line.durationMs : null,
    );
    expect(durations[0]).toBeGreaterThanOrEqual(300);
  }, 15_000);

  it("case 18: delivers the 403 to a client that keeps sending and reads late", async () => {
    const upstream = await startUpstream();
    const seam = seams(answering([PUBLIC]), upstream.port);
    const proxy = await startProxy({ ...seam.options, drainDeadlineMs: 5_000 });
    const client = await openClient(proxy.port, "CONNECT example.com:443 HTTP/1.1\r\n\r\n");
    client.socket.pause();
    const sender = setInterval(() => {
      if (client.socket.writable) client.socket.write(Buffer.alloc(CLIENT_PIECE_BYTES));
    }, 5);
    cleanups.push(async () => clearInterval(sender));

    await waitFor(
      () => proxy.connectSockets[0]?.writableFinished === true,
      2_000,
      "the proxy did not finish writing the 403",
    );
    await delay(300);
    client.socket.resume();
    await waitFor(() => client.isClosed(), 5_000, "client not closed");
    clearInterval(sender);
    await waitFor(
      () => proxy.connectSockets[0]?.destroyed === true,
      1_000,
      "the proxy's socket did not close after the client's FIN",
    );

    expect(client.text()).toMatch(/^HTTP\/1\.1 403 /);
    expect(client.errors).toEqual([]);
  }, 10_000);

  it("case 19: logs one decision for a lookup refusal whose client stays open past the setup deadline", async () => {
    const upstream = await startUpstream();
    const seam = seams(
      () => Promise.reject(Object.assign(new Error("not found"), { code: "ENOTFOUND" })),
      upstream.port,
    );
    const proxy = await startProxy({
      ...seam.options,
      setupDeadlineMs: 300,
      drainDeadlineMs: 3_000,
    });
    const client = await openClient(proxy.port, CONNECT_ALLOWED);
    client.socket.pause();

    await waitFor(() => linesOf("egress").length === 1, 2_000, "no lookup decision");
    await delay(800);

    expect(linesOf("egress")).toEqual([
      expect.objectContaining({ decision: "deny", reason: "lookup" }),
    ]);
  }, 5_000);

  it("case 20: delivers the 400 to a client that keeps sending and reads late", async () => {
    const { client } = await answerReadLate({}, "HELLO\r\n\r\n", ZEROS);

    expect(client.text()).toMatch(/^HTTP\/1\.1 400 /);
    expect(client.errors).toEqual([]);
    expect(linesOf("egress")).toEqual([]);
  }, 10_000);

  it("case 21: delivers the 431 to a client that keeps sending and reads late", async () => {
    const request = `CONNECT api.anthropic.com:443 HTTP/1.1\r\nX-Pad: ${"a".repeat(2_048)}\r\n\r\n`;

    const { client } = await answerReadLate({ maxHeaderSize: 1_024 }, request, ZEROS);

    expect(client.text()).toMatch(/^HTTP\/1\.1 431 /);
    expect(client.errors).toEqual([]);
    expect(linesOf("egress")).toEqual([]);
  }, 10_000);

  it("case 22: delivers the 408 to a client that was sending when it fired and reads late", async () => {
    const trickleThenZeros = (isAnswered: boolean): string | Buffer => (isAnswered ? ZEROS() : "a");

    const { client } = await answerReadLate(
      TIMEOUT_408,
      "CONNECT api.anthropic.com:443 HTTP/1.1\r\nX-Slow: ",
      trickleThenZeros,
    );

    expect(client.text()).toMatch(/^HTTP\/1\.1 408 /);
    expect(client.errors).toEqual([]);
    expect(linesOf("egress")).toEqual([]);
  }, 10_000);

  it("case 23: delivers the 405 to a client that keeps sending a request body and reads late", async () => {
    const request =
      "POST http://api.anthropic.com/ HTTP/1.1\r\nHost: api.anthropic.com\r\nContent-Length: 100000000\r\n\r\n" +
      "\0".repeat(BODY_PREFIX_BYTES);

    const { client, proxy } = await answerReadLate({}, request, ZEROS);

    expect(client.text()).toMatch(/^HTTP\/1\.1 405 /);
    expect(client.errors).toEqual([]);
    expect(linesOf("egress")).toEqual([
      expect.objectContaining({ reason: "method", method: "POST" }),
    ]);
    const answered = proxy.accepted[0];
    if (answered === undefined) throw new Error("the proxy accepted no socket");
    expect(BODY_PREFIX_BYTES).toBeGreaterThan(answered.readableHighWaterMark);
  }, 10_000);

  it.each([
    ["24a", "an absolute-form GET", GET_ABS],
    ["24b", "a GET without Host", "GET http://api.anthropic.com/ HTTP/1.1\r\n\r\n"],
    ["24c", "a GET with an unknown Expect", EXPECT_GET],
  ])(
    "case %s: delivers the 405 for %s to a client that keeps sending and reads late",
    async (_id, _what, request) => {
      const { client } = await answerReadLate({}, request, ZEROS);

      expect(client.text()).toMatch(/^HTTP\/1\.1 405 /);
      expect(client.errors).toEqual([]);
      expect(linesOf("egress")).toEqual([
        expect.objectContaining({ reason: "method", method: "GET" }),
      ]);
    },
    10_000,
  );

  it("case 25: logs one decision and closes a connection that pipelines a request behind its 405", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      drainDeadlineMs: 5_000,
    });
    // A paused client does not answer the FIN, so only the proxy's own destroy can close the connection.
    const client = await openClient(proxy.port, `${GET_ABS}${GET_ABS}`);
    client.socket.pause();

    await waitFor(() => linesOf("egress").length >= 1, 2_000, "no method decision");
    const isDestroyedInTime = await waitFor(
      () => proxy.accepted[0]?.destroyed === true,
      1_000,
      "the proxy did not close the connection",
    ).then(
      () => true,
      () => false,
    );

    expect(linesOf("egress")).toEqual([expect.objectContaining({ reason: "method" })]);
    expect(isDestroyedInTime).toBe(true);
  }, 5_000);

  it("case 25b: closes a connection that completes a request after its 408, with no decision", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      drainDeadlineMs: 5_000,
      ...TIMEOUT_408,
    });
    // A paused client neither reads the 408 nor answers the FIN, so only the proxy's own destroy can close the
    // connection.
    const client = await openClient(
      proxy.port,
      "GET http://api.anthropic.com/ HTTP/1.1\r\nHost: api.anthropic.com\r\nX-Slow: a",
    );
    client.socket.pause();
    await waitFor(
      () => proxy.accepted[0]?.writableFinished === true,
      2_000,
      "the proxy did not finish writing its 408",
    );
    const answered = proxy.accepted[0];
    if (answered === undefined) throw new Error("the proxy accepted no socket");
    // Open before the request completes, so the destroy that follows is the cut and not an earlier close.
    expect(answered.destroyed).toBe(false);

    client.socket.write("\r\n\r\n");
    const isDestroyedInTime = await waitFor(
      () => answered.destroyed,
      1_000,
      "the proxy did not close the connection",
    ).then(
      () => true,
      () => false,
    );

    expect(linesOf("egress")).toEqual([]);
    expect(isDestroyedInTime).toBe(true);
  }, 5_000);

  it("case 25c: logs one decision and closes a connection that pipelines a request with an unknown Expect behind its 405", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      drainDeadlineMs: 5_000,
    });
    const client = await openClient(proxy.port, `${GET_ABS}${EXPECT_GET}`);
    client.socket.pause();

    await waitFor(() => linesOf("egress").length >= 1, 2_000, "no method decision");
    const isDestroyedInTime = await waitFor(
      () => proxy.accepted[0]?.destroyed === true,
      1_000,
      "the proxy did not close the connection",
    ).then(
      () => true,
      () => false,
    );

    expect(linesOf("egress")).toEqual([expect.objectContaining({ reason: "method" })]);
    expect(isDestroyedInTime).toBe(true);
  }, 5_000);

  it("case 25d: closes a connection that completes a request with an unknown Expect after its 408, with no decision", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      drainDeadlineMs: 5_000,
      ...TIMEOUT_408,
    });
    const client = await openClient(
      proxy.port,
      "GET http://api.anthropic.com/ HTTP/1.1\r\nHost: api.anthropic.com\r\nExpect: x-unknown\r\nX-Slow: a",
    );
    client.socket.pause();
    await waitFor(
      () => proxy.accepted[0]?.writableFinished === true,
      2_000,
      "the proxy did not finish writing its 408",
    );
    const answered = proxy.accepted[0];
    if (answered === undefined) throw new Error("the proxy accepted no socket");
    expect(answered.destroyed).toBe(false);

    client.socket.write("\r\n\r\n");
    const isDestroyedInTime = await waitFor(
      () => answered.destroyed,
      1_000,
      "the proxy did not close the connection",
    ).then(
      () => true,
      () => false,
    );

    expect(linesOf("egress")).toEqual([]);
    expect(isDestroyedInTime).toBe(true);
  }, 5_000);

  const connectAfterAnswerRows: ReadonlyArray<
    readonly [string, string, string, EgressServerOptions, number, readonly string[]]
  > = [
    [
      "26a",
      "finished after a 408",
      "CONNECT api.anthropic.com:443 HTTP/1.1\r\nX-Slow: a",
      TIMEOUT_408,
      408,
      [],
    ],
    ["26b", "pipelined behind a 405", CONNECT_BEHIND_405, {}, 405, ["method"]],
  ];
  it.each(connectAfterAnswerRows)(
    "case %s: a CONNECT %s gets no decision and no lookup, and the status reaches a client that reads late",
    async (id, _what, request, options, status, reasons) => {
      // 26a completes its CONNECT once, right after the 408; both then keep sending garbage.
      let hasCompletedConnect = id !== "26a";
      const nextPiece = (isAnswered: boolean): string | Buffer | null => {
        if (hasCompletedConnect) return ZEROS();
        if (!isAnswered) return null;
        hasCompletedConnect = true;
        return "\r\n\r\n";
      };

      const { client, proxy, seam } = await answerReadLate(options, request, nextPiece);

      expect(client.text()).toMatch(new RegExp(`^HTTP/1\\.1 ${status} `));
      expect(client.errors).toEqual([]);
      expect(proxy.connectSockets).toHaveLength(1);
      expect(seam.lookupCalls).toEqual([]);
      const loggedReasons = linesOf("egress").map((line) =>
        typeof line === "object" && line !== null ? Reflect.get(line, "reason") : undefined,
      );
      expect(loggedReasons).toEqual(reasons);
    },
    10_000,
  );

  it("case 27: survives a client reset after a CONNECT pipelined behind a 405", async () => {
    const upstream = await startUpstream();
    const proxy = await startProxy({
      ...seams(answering([PUBLIC]), upstream.port).options,
      drainDeadlineMs: 5_000,
    });
    // Unpaused, the client would read the 405 and the FIN and end at once, and the reset would reach no live proxy
    // socket.
    const client = await openClient(proxy.port, CONNECT_BEHIND_405);
    client.socket.pause();
    await waitFor(
      () =>
        proxy.connectSockets.length === 1 &&
        (proxy.accepted[0]?.writableFinished === true || proxy.accepted[0]?.destroyed === true),
      2_000,
      "the CONNECT did not reach the server, or the 405 did not finish",
    );
    expect(proxy.accepted[0]?.destroyed).toBe(false);

    client.socket.resetAndDestroy();
    await waitFor(
      () => proxy.accepted[0]?.destroyed === true,
      1_000,
      "the proxy's socket did not close after the client's reset",
    );
    const nextStatus = await connectStatus(proxy.port, "CONNECT example.com:443 HTTP/1.1\r\n\r\n");

    expect(nextStatus).toBe(403);
  }, 10_000);
});
