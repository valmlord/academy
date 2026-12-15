import type { ServerResponse } from "node:http";
import type { Socket } from "node:net";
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
  // its answer or its session. One refused earlier has no owner; its answer is written in the turn
  // of the upgrade as long as no onRequest hook does I/O, so its answer needs no tracking.
  app.addHook("preParsing", async (request) => {
    if (request.ws) connections.delete(request.raw.socket);
  });
  // Fastify stops listening after its preClose hooks, and connections are accepted until then.
  app.addHook("preClose", async () => {
    setImmediate(closeIfAnswered);
  });
}
