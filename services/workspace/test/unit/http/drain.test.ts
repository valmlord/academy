import { connect, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckLine } from "../../../src/checks/lines.js";
import type { CheckRouteDeps } from "../../../src/checks/route.js";
import type { CourseLessons } from "../../../src/course/lessons.js";
import { REFUSED_UPGRADE_LINGER_MS } from "../../../src/http/drain.js";
import {
  TERMINAL_SHUTDOWN_CLOSE_MS,
  terminateSocketsAfterShutdownGrace,
} from "../../../src/terminal/route.js";
import { type Deferred, deferred, flush } from "../../support/fake-check.js";
import {
  TEST_COURSE,
  TEST_SECRET,
  type TestApp,
  type TestAppOverrides,
  testApp,
} from "../../support/http.js";

// The close of a listening app (http/drain.ts), seen by raw `node:net` clients: which bytes each
// connection received and whether the close and the connection ended.

const W = "/v1/users/user-1/courses/course-a/lessons/with-workspace/workspace";
const HOST = "127.0.0.1";
/** Turns a close that is held into a failed assertion; below vitest's 5 s test timeout. */
const RACE_CAP_MS = 2_000;
const HELD = "held";
const CLOSED = "closed";
const AUTH_HEADER = `authorization: Bearer ${TEST_SECRET}\r\n`;
const UPGRADE_HEADERS =
  "connection: Upgrade\r\nupgrade: websocket\r\nsec-websocket-version: 13\r\n" +
  "sec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n";
/** A userId one character over find-my-way's default `maxParamLength` of 100. */
const MAX_PARAM_URL = `/v1/users/${"a".repeat(101)}/courses/course-a/lessons/with-workspace/workspace/terminal`;
const STARTED_LINE: CheckLine = { t: "started" };
const SERVICE_STOP_LINE: CheckLine = { t: "end", end: "service-stop" };
/** The last chunk of a chunked body: the response is complete. */
const LAST_CHUNK = "0\r\n\r\n";

interface RawClient {
  socket: Socket;
  /** The server's side of the same connection. */
  serverSocket: Socket;
  /** The server's side closed. */
  serverClosed: Promise<void>;
  /** Everything received so far, one character per byte. */
  received: () => string;
  ended: Promise<void>;
  closed: Promise<void>;
}

interface ReceivedResponse {
  status: number;
  /** Whether the body has every byte its content-length announced. */
  isComplete: boolean;
}

interface HeldCourseReads {
  readCourse: (courseId: string) => Promise<CourseLessons | null>;
  /** The gate of each call, in call order; a call past the last gate is not held. */
  gates: Deferred<void>[];
  callCount: () => number;
}

const clients: RawClient[] = [];
const opened: TestApp[] = [];

afterEach(async () => {
  // Clients first: a connection a red test left open would otherwise hold the close below.
  for (const client of clients.splice(0)) client.socket.destroy();
  for (const built of opened.splice(0)) await built.app.close();
});

async function listeningApp(overrides: TestAppOverrides = {}): Promise<TestApp> {
  const built = testApp(overrides);
  opened.push(built);
  await built.app.listen({ host: HOST, port: 0 });
  return built;
}

function portOf(built: TestApp): number {
  const address = built.app.server.address();
  if (address === null || typeof address === "string") {
    throw new TypeError(`the app listens on ${String(address)}, not on a TCP port`);
  }
  return address.port;
}

async function rawClient(built: TestApp, allowHalfOpen = false): Promise<RawClient> {
  const accepted = new Promise<Socket>((resolve) => built.app.server.once("connection", resolve));
  const socket = connect({ host: HOST, port: portOf(built), allowHalfOpen });
  let text = "";
  // A reset is an ordinary end here; without a listener it would fail the run.
  socket.on("error", () => undefined);
  socket.on("data", (chunk: Buffer) => {
    text += chunk.toString("latin1");
  });
  const ended = new Promise<void>((resolve) => socket.once("end", () => resolve()));
  const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
  const serverSocket = await accepted;
  const serverClosed = new Promise<void>((resolve) => serverSocket.once("close", () => resolve()));
  const client = { socket, serverSocket, serverClosed, received: () => text, ended, closed };
  clients.push(client);
  return client;
}

function requestHead(method: string, url: string, headers = AUTH_HEADER): string {
  return `${method} ${url} HTTP/1.1\r\nhost: localhost\r\n${headers}\r\n`;
}

/** The responses in `text`; one without a content-length, or with a cut head, is incomplete. */
function responsesIn(text: string): ReceivedResponse[] {
  const responses: ReceivedResponse[] = [];
  let rest = text;
  while (rest.length > 0) {
    const headEnd = rest.indexOf("\r\n\r\n");
    if (headEnd === -1) return [...responses, { status: Number.NaN, isComplete: false }];
    const head = rest.slice(0, headEnd);
    const status = Number(head.split(" ")[1]);
    const declaredLength = Number(/\r\ncontent-length: (\d+)/i.exec(head)?.[1] ?? Number.NaN);
    const body = rest.slice(headEnd + 4, headEnd + 4 + declaredLength);
    responses.push({ status, isComplete: body.length === declaredLength });
    rest = rest.slice(headEnd + 4 + body.length);
  }
  return responses;
}

function heldCourseReads(gateCount: number): HeldCourseReads {
  const gates = Array.from({ length: gateCount }, () => deferred());
  let calls = 0;
  return {
    readCourse: async () => {
      const gate = gates[calls];
      calls += 1;
      await gate?.promise;
      return TEST_COURSE;
    },
    gates,
    callCount: () => calls,
  };
}

/**
 * Starts the close, waits until the server stopped listening, then one macrotask more, so that an
 * immediate the close queued has run before the test releases a held request.
 */
async function beginClose(built: TestApp): Promise<{ closing: Promise<string> }> {
  const closing = built.app.close().then(() => CLOSED);
  await vi.waitFor(() => expect(built.app.server.listening).toBe(false));
  await flush();
  return { closing };
}

async function withinCap<T>(promise: Promise<T>): Promise<Awaited<T> | typeof HELD> {
  return Promise.race([promise, sleep<typeof HELD>(RACE_CAP_MS, HELD)]);
}

/** The close and the client's own close, within the cap: by then the client has read all it got. */
async function closeAndClientClose(closing: Promise<string>, client: RawClient): Promise<string> {
  return withinCap(Promise.all([closing, client.closed]).then(() => CLOSED));
}

describe("the close of a listening app", () => {
  it("closes a kept-alive connection once the request held at the close is answered", async () => {
    const reads = heldCourseReads(1);
    const built = await listeningApp({ readCourse: reads.readCourse });
    const client = await rawClient(built);
    client.socket.write(requestHead("GET", "/healthz", ""));
    await vi.waitFor(() => expect(responsesIn(client.received())).toHaveLength(1));
    client.socket.write(requestHead("PUT", W));
    await vi.waitFor(() => expect(reads.callCount()).toBe(1));

    const { closing } = await beginClose(built);
    reads.gates[0]?.resolve();
    const outcome = await closeAndClientClose(closing, client);

    expect(outcome).toBe(CLOSED);
    expect(responsesIn(client.received())).toEqual([
      { status: 200, isComplete: true },
      { status: 200, isComplete: true },
    ]);
  });

  it("closes a connection whose response had started before the close", async () => {
    const release = deferred();
    const runner: CheckRouteDeps["runner"] = {
      run: async (_target, sink) => {
        sink.write(STARTED_LINE);
        await release.promise;
        sink.write(SERVICE_STOP_LINE);
        sink.end();
      },
    };
    const built = await listeningApp({ runner });
    const client = await rawClient(built);
    client.socket.write(requestHead("POST", `${W}/checks/verify/run`));
    await vi.waitFor(() => expect(client.received()).toContain(JSON.stringify(STARTED_LINE)));

    const { closing } = await beginClose(built);
    release.resolve();
    const outcome = await closeAndClientClose(closing, client);

    expect(outcome).toBe(CLOSED);
    expect(client.received()).toContain(JSON.stringify(SERVICE_STOP_LINE));
    expect(client.received().endsWith(LAST_CHUNK)).toBe(true);
  });

  it.each([
    { sent: "nothing", text: "" },
    { sent: "only part of a request head", text: "GET /healthz HTTP/1.1\r\nho" },
  ])("closes a connection that sent $sent", async ({ text }) => {
    const built = await listeningApp();
    const client = await rawClient(built);
    if (text !== "") {
      client.socket.write(text);
      await vi.waitFor(() => expect(client.serverSocket.bytesRead).toBeGreaterThan(0));
    }

    const { closing } = await beginClose(built);
    const outcome = await closeAndClientClose(closing, client);

    expect(outcome).toBe(CLOSED);
  });

  it("answers both requests of one connection that were read before the close", async () => {
    const reads = heldCourseReads(2);
    const built = await listeningApp({ readCourse: reads.readCourse });
    let requestCount = 0;
    built.app.server.on("request", () => {
      requestCount += 1;
    });
    const client = await rawClient(built);
    client.socket.write(requestHead("PUT", W) + requestHead("PUT", W));
    await vi.waitFor(() => expect(requestCount).toBe(2));
    await vi.waitFor(() => expect(reads.callCount()).toBe(1));

    const { closing } = await beginClose(built);
    reads.gates[0]?.resolve();
    await vi.waitFor(() => {
      expect(responsesIn(client.received())).toHaveLength(1);
      expect(reads.callCount()).toBe(2);
    });
    reads.gates[1]?.resolve();
    const outcome = await closeAndClientClose(closing, client);

    expect(outcome).toBe(CLOSED);
    expect(responsesIn(client.received())).toEqual([
      { status: 200, isComplete: true },
      { status: 200, isComplete: true },
    ]);
  });

  it("a client that leaves during its request does not keep a silent connection open", async () => {
    const reads = heldCourseReads(1);
    const built = await listeningApp({ readCourse: reads.readCourse });
    const leaving = await rawClient(built);
    const silent = await rawClient(built);
    leaving.socket.write(requestHead("PUT", W));
    await vi.waitFor(() => expect(reads.callCount()).toBe(1));

    const { closing } = await beginClose(built);
    leaving.socket.destroy();
    const outcome = await closeAndClientClose(closing, silent);
    reads.gates[0]?.resolve();

    expect(outcome).toBe(CLOSED);
  });

  it.each([
    { refusedBy: "by the auth hook", url: `${W}/terminal`, status: 401 },
    { refusedBy: "for a bad URL before any hook", url: "/v1/users/%zz", status: 400 },
  ])(
    "does not let an upgrade refused $refusedBy hold the close while its client keeps its side open",
    async ({ url, status }) => {
      const built = await listeningApp();
      const client = await rawClient(built, true);
      client.socket.write(requestHead("GET", url, UPGRADE_HEADERS));
      await vi.waitFor(() =>
        expect(responsesIn(client.received())).toEqual([{ status, isComplete: true }]),
      );

      const { closing } = await beginClose(built);
      const outcome = await withinCap(
        Promise.all([closing, client.serverClosed]).then(() => CLOSED),
      );

      expect(outcome).toBe(CLOSED);
      expect(responsesIn(client.received())).toEqual([{ status, isComplete: true }]);
    },
  );

  it("answers 503 to an upgrade read on a kept-alive connection after the close began", async () => {
    const reads = heldCourseReads(2);
    const built = await listeningApp({ readCourse: reads.readCourse });
    // Another user's key: the manager takes a per-key lock before the course read, so a second `PUT W`
    // would wait behind the first one's held read.
    const W2 = W.replace("user-1", "user-2");
    const client = await rawClient(built);
    const holding = await rawClient(built);
    client.socket.write(requestHead("PUT", W));
    await vi.waitFor(() => expect(reads.callCount()).toBe(1));
    // Its response holds the close, so the close does not end the other connection.
    holding.socket.write(requestHead("PUT", W2));
    await vi.waitFor(() => expect(reads.callCount()).toBe(2));

    const { closing } = await beginClose(built);
    reads.gates[0]?.resolve();
    await vi.waitFor(() => expect(responsesIn(client.received())).toHaveLength(1));
    client.socket.write(requestHead("GET", `${W}/terminal`, AUTH_HEADER + UPGRADE_HEADERS));
    await vi.waitFor(() => expect(responsesIn(client.received())).toHaveLength(2), {
      timeout: RACE_CAP_MS,
    });
    reads.gates[1]?.resolve();
    const outcome = await closeAndClientClose(closing, client);

    expect(outcome).toBe(CLOSED);
    expect(responsesIn(client.received())).toEqual([
      { status: 200, isComplete: true },
      { status: 503, isComplete: true },
    ]);
  });

  it("answers an upgrade request to an ordinary route that is in progress at the close", async () => {
    const reads = heldCourseReads(1);
    const built = await listeningApp({ readCourse: reads.readCourse });
    const client = await rawClient(built);
    client.socket.write(requestHead("PUT", W, AUTH_HEADER + UPGRADE_HEADERS));
    await vi.waitFor(() => expect(reads.callCount()).toBe(1));

    const { closing } = await beginClose(built);
    reads.gates[0]?.resolve();
    const outcome = await closeAndClientClose(closing, client);

    expect(outcome).toBe(CLOSED);
    expect(responsesIn(client.received())).toEqual([{ status: 200, isComplete: true }]);
  });

  it("after the last answer keeps the connection open until its client closes it", async () => {
    const reads = heldCourseReads(1);
    const built = await listeningApp({ readCourse: reads.readCourse });
    const client = await rawClient(built, true);
    client.socket.write(requestHead("PUT", W));
    await vi.waitFor(() => expect(reads.callCount()).toBe(1));

    const { closing } = await beginClose(built);
    reads.gates[0]?.resolve();
    const endOutcome = await withinCap(client.ended.then(() => "ended"));
    const receivedAtEnd = client.received();
    const lateRequest = new Promise<string>((resolve) =>
      built.app.server.once("request", () => resolve("read")),
    );
    client.socket.write(requestHead("GET", "/healthz", ""));
    const lateRequestOutcome = await withinCap(lateRequest);
    client.socket.end();
    const outcome = await closeAndClientClose(closing, client);

    expect(endOutcome).toBe("ended");
    expect(responsesIn(receivedAtEnd)).toEqual([{ status: 200, isComplete: true }]);
    expect(lateRequestOutcome).toBe("read");
    expect(outcome).toBe(CLOSED);
    expect(responsesIn(client.received())).toEqual([{ status: 200, isComplete: true }]);
  });
});

describe("a refused upgrade in normal operation", () => {
  it.each([
    {
      refusedBy: "by the auth hook on the terminal route",
      url: `${W}/terminal`,
      headers: UPGRADE_HEADERS,
      status: 401,
    },
    {
      refusedBy: "by the auth hook on an unknown route",
      url: "/nope",
      headers: UPGRADE_HEADERS,
      status: 401,
    },
    {
      refusedBy: "for a bad URL before any hook",
      url: "/v1/users/%zz",
      headers: UPGRADE_HEADERS,
      status: 400,
    },
    {
      refusedBy: "for a too long parameter before any hook",
      url: MAX_PARAM_URL,
      headers: AUTH_HEADER + UPGRADE_HEADERS,
      status: 400,
    },
  ])(
    "closes the connection of an upgrade refused $refusedBy within the bound while its client keeps its side open",
    async ({ url, headers, status }) => {
      const built = await listeningApp();
      const client = await rawClient(built, true);

      client.socket.write(requestHead("GET", url, headers));
      const [outcome, endOutcome] = await Promise.all([
        withinCap(client.serverClosed.then(() => CLOSED)),
        withinCap(client.ended.then(() => "ended")),
      ]);

      expect(outcome).toBe(CLOSED);
      expect(endOutcome).toBe("ended");
      expect(responsesIn(client.received())).toEqual([{ status, isComplete: true }]);
      expect(client.serverSocket.writableEnded).toBe(true);
    },
  );

  it.each([
    { refusedBy: "by the auth hook", url: `${W}/terminal`, status: 401 },
    { refusedBy: "for a bad URL before any hook", url: "/v1/users/%zz", status: 400 },
  ])(
    "reads past what the client sends after a refused upgrade $refusedBy and closes the connection on its end",
    async ({ url, status }) => {
      const built = await listeningApp();
      const client = await rawClient(built);
      // A byte sent with the head lands in the upgrade's `head` buffer; only one sent after the
      // answer sits in the socket's queue ahead of the client's end.
      client.socket.once("data", () => client.socket.write("x"));

      client.socket.write(requestHead("GET", url, UPGRADE_HEADERS));
      const outcome = await withinCap(client.serverClosed.then(() => CLOSED));

      expect(outcome).toBe(CLOSED);
      expect(responsesIn(client.received())).toEqual([{ status, isComplete: true }]);
      expect(client.serverSocket.readableEnded).toBe(true);
      expect(client.serverSocket.writableEnded).toBe(true);
    },
  );

  it("keeps an accepted terminal open past the refused-upgrade bound", async () => {
    const built = await listeningApp();
    await built.manager.ensure({
      userId: "user-1",
      courseId: "course-a",
      lessonId: "with-workspace",
    });
    const client = await rawClient(built, true);
    let hasEnded = false;
    void client.ended.then(() => {
      hasEnded = true;
    });
    client.socket.write(requestHead("GET", `${W}/terminal`, AUTH_HEADER + UPGRADE_HEADERS));
    await vi.waitFor(() => expect(client.received()).toContain('"t":"attached"'));

    await sleep(REFUSED_UPGRADE_LINGER_MS + 500);

    expect(client.serverSocket.destroyed).toBe(false);
    expect(hasEnded).toBe(false);
  });

  it("leaves the socket of an upgrade the websocket plugin answered to the plugin's own close", async () => {
    const built = await listeningApp();
    const client = await rawClient(built, true);

    client.socket.write(requestHead("GET", "/healthz", UPGRADE_HEADERS));
    const outcome = await withinCap(client.serverClosed.then(() => CLOSED));

    expect(outcome).toBe(CLOSED);
    // Destroyed by the plugin, never ended: the refused-upgrade ending skipped it.
    expect(client.serverSocket.writableEnded).toBe(false);
  });
});

describe("the shutdown of a listening app with a terminal open", () => {
  it(
    "closes the server within the shutdown grace when a terminal peer never answers the 1001 close frame",
    async () => {
      const built = await listeningApp();
      await built.manager.ensure({
        userId: "user-1",
        courseId: "course-a",
        lessonId: "with-workspace",
      });
      const client = await rawClient(built);
      client.socket.write(requestHead("GET", `${W}/terminal`, AUTH_HEADER + UPGRADE_HEADERS));
      // ws writes the 101 before `wsHandler` runs, so only this frame shows a session.
      await vi.waitFor(() => expect(client.received()).toContain('"t":"attached"'));

      built.terminals.closeAll();
      terminateSocketsAfterShutdownGrace(built.app);
      const { closing } = await beginClose(built);
      const outcome = await Promise.race([
        Promise.all([closing, client.closed]).then(() => CLOSED),
        sleep<typeof HELD>(TERMINAL_SHUTDOWN_CLOSE_MS + 1_000, HELD),
      ]);

      expect(outcome).toBe(CLOSED);
      // FIN and the close opcode, a 23-byte payload, code 1001 and its reason: the frame left unanswered.
      expect(client.received()).toContain("\x88\x17\x03\xe9service shutting down");
    },
    TERMINAL_SHUTDOWN_CLOSE_MS + 5_000,
  );
});
