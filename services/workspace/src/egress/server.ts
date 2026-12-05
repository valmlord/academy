import { lookup as dnsLookup } from "node:dns/promises";
import { createServer, type IncomingMessage, type Server, STATUS_CODES } from "node:http";
import { connect, Socket } from "node:net";
import type { Duplex } from "node:stream";
import { errorCode, errorKindAndCode } from "../log-fields.js";
import { decideAddress } from "./address.js";
import { isAllowedTarget, parseConnectTarget } from "./policy.js";

/** A CONNECT request is about 100 bytes; Node's default limit is 16 KiB. */
export const MAX_HEADER_SIZE = 8192;
export const HEADERS_TIMEOUT_MS = 5_000;
export const REQUEST_TIMEOUT_MS = 10_000;
/** Node checks the two timeouts above only this often (default 30 s), so a slow sender goes within about 6 s. */
export const CONNECTIONS_CHECKING_INTERVAL_MS = 1_000;
/** Lookup plus TCP connect. Not measured; a CDN connect normally takes well under a second. */
export const SETUP_DEADLINE_MS = 10_000;
/** Reclaims dead tunnels; far above any expected quiet period of a model request, which is not measured. */
export const IDLE_TIMEOUT_MS = 900_000;
/** 100 times the slowest measured drain of the at most 64 KiB queued for a pausing reader; it also bounds the wait for the client's FIN after the proxy ended its side. */
export const DRAIN_DEADLINE_MS = 10_000;
export const MAX_SLOTS = 128;
/** The slots plus 64 sockets that hold none: header phase, a 400, 405, 408 or 431, or a 403 target or 503. Each of these answers waits for the client's FIN, at most until the drain deadline. */
export const MAX_CONNECTIONS = 192;

// The request-target of a non-CONNECT request is never logged (an absolute URL can carry a query secret); only a
// method that looks like one is.
const METHOD = /^[A-Z]{1,16}$/;

export interface EgressServerOptions {
  /** Resolves a name to its addresses; `dns.promises.lookup` with `all: true` by default. */
  readonly lookup?: (host: string) => Promise<readonly string[]>;
  /** Opens the upstream socket to an address the address rule has checked. */
  readonly connectUpstream?: (address: string, port: number) => Socket;
  readonly maxSlots?: number;
  readonly setupDeadlineMs?: number;
  readonly idleTimeoutMs?: number;
  readonly drainDeadlineMs?: number;
  readonly maxHeaderSize?: number;
  readonly headersTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
  readonly connectionsCheckingIntervalMs?: number;
}

type EndCause = "client" | "upstream" | "idle" | "error";

type ConnectOutcome =
  | { readonly isConnected: true }
  | { readonly isConnected: false; error: unknown };

async function lookupAll(host: string): Promise<readonly string[]> {
  const answers = await dnsLookup(host, { all: true });
  return answers.map((answer) => answer.address);
}

function connectTcp(address: string, port: number): Socket {
  return connect({ host: address, port, allowHalfOpen: false });
}

export function logLine(record: Readonly<Record<string, unknown>>): void {
  process.stdout.write(`${JSON.stringify(record)}\n`);
}

function responseHead(status: number): string {
  return `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ""}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`;
}

// A socket that the setup deadline destroys while it connects emits only `close`, so the wait settles on that too.
function connectSettled(socket: Socket): Promise<ConnectOutcome> {
  return new Promise((resolve) => {
    const settle = (outcome: ConnectOutcome): void => {
      socket.off("connect", onConnect);
      socket.off("error", onError);
      socket.off("close", onClose);
      resolve(outcome);
    };
    const onConnect = (): void => settle({ isConnected: true });
    const onError = (error: Error): void => settle({ isConnected: false, error });
    const onClose = (): void => settle({ isConnected: false, error: null });
    socket.once("connect", onConnect);
    socket.once("error", onError);
    socket.once("close", onClose);
  });
}

export function createEgressServer(options: EgressServerOptions = {}): Server {
  const lookup = options.lookup ?? lookupAll;
  const connectUpstream = options.connectUpstream ?? connectTcp;
  const maxSlots = options.maxSlots ?? MAX_SLOTS;
  const setupDeadlineMs = options.setupDeadlineMs ?? SETUP_DEADLINE_MS;
  const idleTimeoutMs = options.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
  const drainDeadlineMs = options.drainDeadlineMs ?? DRAIN_DEADLINE_MS;
  let slotsUsed = 0;
  // Node keeps parsing a connection the proxy has answered: each later chunk raises clientError again (a parse error
  // is sticky), a timeout or a request can follow, and a CONNECT can still complete. Later events write and log
  // nothing; a further request other than a CONNECT cuts the connection (answerMethod).
  const answeredSockets = new WeakSet<Duplex>();

  const flushOrCut = (socket: Socket): void => {
    if (socket.destroyed) return;
    socket.destroySoon();
    const drainDeadlineTimer = setTimeout(() => socket.destroy(), drainDeadlineMs);
    socket.once("close", () => clearTimeout(drainDeadlineTimer));
  };

  // Ends our side and reads (and drops) what the peer still sends until its FIN: closing the fd
  // while the peer sends draws a reset that discards whatever the peer had not read yet. The drain deadline bounds
  // the wait; a peer still sending then gets a reset.
  const halfCloseClient = (socket: Socket): void => {
    if (socket.destroyed) return;
    socket.resume();
    socket.end();
    const drainDeadlineTimer = setTimeout(() => socket.destroy(), drainDeadlineMs);
    socket.once("close", () => clearTimeout(drainDeadlineTimer));
  };

  const attachCloseLines = (client: Socket, upstream: Socket): void => {
    client.on("close", (hadError) => (hadError ? upstream.destroy() : flushOrCut(upstream)));
    upstream.on("close", (hadError) => (hadError ? client.destroy() : halfCloseClient(client)));
  };

  const refuse = (client: Socket, status: number): void => {
    if (client.writable) client.write(responseHead(status));
    halfCloseClient(client);
  };

  function handleConnect(request: IncomingMessage, client: Duplex, head: Buffer): void {
    let endCause: EndCause | undefined;
    // Node drops its own `error` listener when it emits `connect`, and the socket keeps reading during the
    // lookup: without this one a client reset then is an unhandled error that ends the process.
    client.on("error", () => {
      endCause ??= "error";
    });
    if (!(client instanceof Socket)) {
      client.destroy();
      return;
    }

    const target = parseConnectTarget(request.url ?? "");
    const decision = (
      verdict: "allow" | "deny",
      reason: string | null,
      fields: Readonly<Record<string, unknown>> = {},
    ): void =>
      logLine({
        event: "egress",
        decision: verdict,
        reason,
        target: target === null ? "invalid" : `${target.host}:${target.port}`,
        address: null,
        client: client.remoteAddress ?? null,
        ...fields,
      });

    if (target === null || !isAllowedTarget(target)) {
      decision("deny", "target");
      refuse(client, 403);
      return;
    }
    if (slotsUsed >= maxSlots) {
      decision("deny", "capacity");
      refuse(client, 503);
      return;
    }

    let setupSettled = false;
    let upstream: Socket | undefined;
    let checkedAddress: string | null = null;
    let tunnelStartedAt: number | undefined;
    let isFinished = false;
    let hasSetupDeadlinePassed = false;

    const finish = (): void => {
      if (isFinished) return;
      isFinished = true;
      slotsUsed -= 1;
      clearTimeout(setupDeadlineTimer);
      if (tunnelStartedAt === undefined) return;
      logLine({
        event: "egress-closed",
        target: `${target.host}:${target.port}`,
        address: checkedAddress,
        bytesUp: upstream?.bytesWritten ?? 0,
        bytesDown: upstream?.bytesRead ?? 0,
        durationMs: Date.now() - tunnelStartedAt,
        end: endCause ?? "client",
      });
    };
    const finishIfDone = (): void => {
      if (!setupSettled) return;
      if (client.destroyed && (upstream === undefined || upstream.destroyed)) finish();
    };

    slotsUsed += 1;
    client.on("close", () => {
      endCause ??= "client";
      finishIfDone();
    });

    const setupDeadlineTimer = setTimeout(() => {
      hasSetupDeadlinePassed = true;
      decision("deny", "deadline", { address: checkedAddress });
      upstream?.destroy();
      refuse(client, 504);
    }, setupDeadlineMs);

    // After each await: a client RST destroys the socket, but after a client FIN an http.Server socket stays
    // undestroyed with its readable side ended. After the deadline the 504 already ends the client socket.
    const isAbandoned = (): boolean => {
      const isClientGone = client.destroyed || client.readableEnded;
      if (!isClientGone && !hasSetupDeadlinePassed) return false;
      if (isClientGone) client.destroy();
      upstream?.destroy();
      return true;
    };

    const setup = async (): Promise<void> => {
      try {
        let addresses: readonly string[];
        try {
          addresses = await lookup(target.host);
        } catch (error: unknown) {
          if (isAbandoned()) return;
          decision("deny", "lookup", { error: errorKindAndCode(error) });
          refuse(client, 502);
          return;
        }
        if (isAbandoned()) return;

        const addressDecision = decideAddress(addresses);
        if (!addressDecision.isAllowed) {
          decision("deny", "address", { address: addressDecision.address });
          refuse(client, 403);
          return;
        }
        checkedAddress = addressDecision.address;

        upstream = connectUpstream(checkedAddress, target.port);
        upstream.on("error", () => {
          endCause ??= "error";
        });
        upstream.on("close", () => {
          endCause ??= "upstream";
          finishIfDone();
        });
        const outcome = await connectSettled(upstream);
        if (isAbandoned()) return;
        if (!outcome.isConnected) {
          decision("deny", "connect", {
            address: checkedAddress,
            error: errorKindAndCode(outcome.error),
          });
          upstream.destroy();
          refuse(client, 502);
          return;
        }

        clearTimeout(setupDeadlineTimer);
        tunnelStartedAt = Date.now();
        decision("allow", null, { address: checkedAddress });
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        attachCloseLines(client, upstream);
        const onIdle = (): void => {
          endCause ??= "idle";
          client.destroy();
          upstream?.destroy();
        };
        client.setTimeout(idleTimeoutMs, onIdle);
        upstream.setTimeout(idleTimeoutMs, onIdle);
        if (head.length > 0) upstream.write(head);
        client.pipe(upstream);
        upstream.pipe(client);
      } finally {
        setupSettled = true;
        // The deadline guards setup only. A refused client stays open until
        // its FIN, and the timer firing then would log a second decision for it.
        clearTimeout(setupDeadlineTimer);
        finishIfDone();
      }
    };
    setup().catch(() => {
      client.destroy();
      upstream?.destroy();
    });
  }

  const answerMethod = (request: IncomingMessage): void => {
    const socket = request.socket;
    if (answeredSockets.has(socket)) {
      // A request on an answered connection, pipelined behind a 405 or completed after a 408. No response there ever
      // finishes, and Node keeps every request it parses until one does, so the connection is cut. A client that sent
      // it and reads late may lose the answer.
      socket.destroy();
      return;
    }
    // Drops a body: unread, it stops the socket reading, and the client's FIN is not seen.
    request.resume();
    answeredSockets.add(socket);
    const method = request.method ?? "";
    logLine({
      event: "egress",
      decision: "deny",
      reason: "method",
      method: METHOD.test(method) ? method : "invalid",
    });
    // Not through the response: one ended with Connection: close makes Node close the socket at once, which resets a
    // client that is still sending.
    refuse(socket, 405);
  };

  const server = createServer({
    // Without Host, Node would answer 400 itself and close at once; such a request gets the 405 instead.
    requireHostHeader: false,
    maxHeaderSize: options.maxHeaderSize ?? MAX_HEADER_SIZE,
    headersTimeout: options.headersTimeoutMs ?? HEADERS_TIMEOUT_MS,
    requestTimeout: options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS,
    connectionsCheckingInterval:
      options.connectionsCheckingIntervalMs ?? CONNECTIONS_CHECKING_INTERVAL_MS,
  });
  server.maxConnections = MAX_CONNECTIONS;

  // A CONNECT completed after the answer (behind a 405, or finished after a 408) gets no decision and no slot. It is
  // not cut: Node freed the parser at the upgrade, so nothing after it is parsed. Before emitting connect Node reset
  // the flow and removed its own error listener, on a 405-answered socket the only one, so both are put back.
  server.on("connect", (request, socket, head) => {
    if (answeredSockets.has(socket)) {
      socket.on("error", () => undefined);
      socket.resume();
      return;
    }
    handleConnect(request, socket, head);
  });

  server.on("request", answerMethod);
  // A request with an Expect other than 100-continue is emitted here instead of as request. Left to Node it gets a
  // 417 that on an answered connection is never sent, and Node keeps the request until the drain deadline.
  server.on("checkExpectation", answerMethod);

  // With a `clientError` listener Node answers nothing itself, the request timeout included.
  server.on("clientError", (error, socket) => {
    const code = errorCode(error);
    if (answeredSockets.has(socket)) return;
    if (code === "ECONNRESET" || !socket.writable || !(socket instanceof Socket)) {
      socket.destroy();
      return;
    }
    const status =
      code === "HPE_HEADER_OVERFLOW" ? 431 : code === "ERR_HTTP_REQUEST_TIMEOUT" ? 408 : 400;
    answeredSockets.add(socket);
    refuse(socket, status);
  });

  return server;
}
