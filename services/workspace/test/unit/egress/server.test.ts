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
}

async function startProxy(options: EgressServerOptions): Promise<Proxy> {
  const server = createEgressServer(options);
  const connectSockets: Duplex[] = [];
  server.on("connect", (_request, socket) => connectSockets.push(socket));
  return { port: await listen(server), connectSockets };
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
    const filled = await fillThenEnd({ maxSlots: 1, idleTimeoutMs: 10_000, drainDeadlineMs: 500 });

    await filled.upstreamClosed;
    const upstreamClosedAt = Date.now();
    const queuedAtUpstreamClose = filled.proxyClient.writableLength;
    const proxyClientClosed = closeOf(filled.proxyClient);
    const trickle = setInterval(() => filled.client.write("x"), 50);
    cleanups.push(async () => clearInterval(trickle));
    const whileDrainingStatus = await connectStatus(filled.proxy.port);
    const closedLinesWhileDraining = linesOf("egress-closed").length;
    await proxyClientClosed;
    const drainedAfterMs = Date.now() - upstreamClosedAt;
    clearInterval(trickle);
    await waitFor(() => linesOf("egress-closed").length > 0, 1_000, "no egress-closed line");
    const nextStatus = await connectStatus(filled.proxy.port);

    expect(queuedAtUpstreamClose).toBeGreaterThan(0);
    expect(whileDrainingStatus).toBe(503);
    expect(closedLinesWhileDraining).toBe(0);
    expect(drainedAfterMs).toBeLessThanOrEqual(500 + 500);
    expect(linesOf("egress-closed")).toHaveLength(1);
    expect(nextStatus).toBe(200);
  }, 10_000);
});
