import type { IncomingMessage, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import type { FastifyInstance } from "fastify";

/**
 * Node's close ends only the connections that are idle when the close begins; one that becomes idle
 * later, or that never sent a whole request head, would hold it. Connections of the second server
 * that Fastify opens for `WORKSPACE_HOST=localhost` are not covered.
 */
export function closeConnectionsOnceAnswered(app: FastifyInstance): void {
  const { server } = app;
  // The last response only, because the responses on one connection finish in order. Every
  // connection, because Node's own list drops a socket at an upgrade, also when the upgrade is then
  // refused.
  const connections = new Map<Socket, ServerResponse | null>();
  const closeIfAnswered = (): void => {
    if (server.listening) return;
    if ([...connections.values()].some((response) => response !== null)) return;
    const sockets = [...connections.keys()];
    connections.clear();
    for (const socket of sockets) {
      // A finished response is only handed to the kernel, and a container that stops drops what the
      // client has not received. So our side ends and the socket stays until the client ends its
      // own; a destroy here cuts a slow reader. `resume()`, because nothing reads a refused
      // upgrade's socket any more, and the client's end is seen only after what it sent before has
      // been read.
      socket.end();
      socket.resume();
    }
  };
  server.on("connection", (socket) => {
    connections.set(socket, null);
    // A response queued behind another gets no event of its own when the client leaves.
    socket.once("close", () => {
      connections.delete(socket);
      closeIfAnswered();
    });
  });
  server.on("request", (request, response) => {
    const { socket } = request;
    connections.set(socket, response);
    response.once("finish", () => {
      if (connections.get(socket) === response) connections.set(socket, null);
      closeIfAnswered();
    });
  });
  // Past the onRequest hooks the websocket plugin, or ws under it, closes an upgraded socket after
  // its answer or its session. One refused earlier is ended by `endRefusedUpgradesOnceAnswered`; its
  // answer is written in the turn of the upgrade as long as no onRequest hook does I/O, so the close
  // needs no entry for it.
  app.addHook("preParsing", async (request) => {
    if (request.ws) connections.delete(request.raw.socket);
  });
  // Fastify stops listening after its preClose hooks, and connections are accepted until then.
  app.addHook("preClose", async () => {
    setImmediate(closeIfAnswered);
  });
}

/**
 * How long the socket of a refused upgrade stays after the service ended its side. The answer is a
 * few hundred bytes that web, the only client (ADR-0010), reads over one host's Docker network in
 * well under a millisecond, so a client that ends its side has long done so; one that keeps it open
 * is cut. Below `TERMINAL_SHUTDOWN_CLOSE_MS` (2 s), so at a shutdown such a socket holds the close no
 * longer than the terminal grace that runs alongside.
 */
export const REFUSED_UPGRADE_LINGER_MS = 1_000;

// Module-level, because `frameworkErrors` is passed to the Fastify constructor and reaches no app's
// closure; weak, so it keeps no request alive.
const upgradeSockets = new WeakMap<IncomingMessage, Duplex>();

/**
 * Node hands an upgrade's socket to the websocket plugin, which closes it only when its own onRequest
 * hook ran. An upgrade refused before that, by the auth hook or before routing (`frameworkErrors`),
 * would keep its socket open for as long as the client does (#482).
 */
export function endRefusedUpgradesOnceAnswered(app: FastifyInstance): void {
  const { server } = app;
  const recordUpgrade = (request: IncomingMessage, socket: Duplex): void => {
    upgradeSockets.set(request, socket);
  };
  server.on("upgrade", recordUpgrade);
  app.addHook("onResponse", async (request) => {
    // `true` once the websocket plugin took the socket: its own onResponse hook destroys it.
    if (request.ws !== true) endIfRefusedUpgrade(request.raw);
  });
  // Removed together with the plugin's own: while any `upgrade` listener is left, Node hands an
  // upgrade read during the close to it instead of passing it on as a request, which Fastify answers
  // 503 during the close.
  app.addHook("preClose", async () => {
    server.off("upgrade", recordUpgrade);
  });
}

/**
 * Ends the socket of `request` if it is an upgrade the service refused before the websocket plugin took
 * it: call it once the answer is written. Our side ends at once, the client's end is read, and the
 * socket is destroyed `REFUSED_UPGRADE_LINGER_MS` later if the client keeps its side open.
 */
export function endIfRefusedUpgrade(request: IncomingMessage): void {
  const socket = upgradeSockets.get(request);
  if (socket === undefined) return;
  upgradeSockets.delete(request);
  if (socket.destroyed) return;
  socket.on("error", () => socket.destroy());
  socket.end();
  socket.resume();
  const lingerTimer = setTimeout(() => socket.destroy(), REFUSED_UPGRADE_LINGER_MS);
  lingerTimer.unref();
  socket.once("close", () => clearTimeout(lingerTimer));
}
