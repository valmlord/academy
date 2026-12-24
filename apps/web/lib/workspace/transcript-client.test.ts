// @vitest-environment node
import { channel } from "node:diagnostics_channel";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { settleWithin } from "@/test/integration/check-run-port";
import { InvalidWorkspaceServiceConfigError, type WorkspaceServiceConfig } from "./env";
import type { CaptureAnswer, TranscriptCaptureClientDeps } from "./transcript-client";

// The marker throws outside Next's server layers; the module under test is everything after it.
vi.mock("server-only", () => ({}));

const { createTranscriptCaptureClient } = await import("./transcript-client");

// U-tc: the transcript capture client against a real HTTP server on an ephemeral loopback port,
// with the raw socket where a row breaks the connection or writes a 101. Every test but U-tc-2,
// which checks the request, compares the whole answer, so a field that carried an error or a secret
// would show. Each ends with expectSilent.

const SECRET = "canary-capture-secret-e".padEnd(40, "x");
const ATTEMPT_ID = "6a1f0c2e-93b4-4d57-8e21-0f5d7c3a9b64";
const KEY = { userId: "user_1", courseId: "agentic-dev", lessonId: "first-lesson" };
const SINCE = new Date("2026-12-14T09:08:07.065Z");
const STORED_PATH = `user-user_1/attempt-${ATTEMPT_ID}`;
// Larger than the bound a row waits for, so a missing settle shows as "timed-out".
const TEST_TIMEOUT_MS = 5_000;
const BOUND_MS = 2_000;

interface Served {
  baseUrl: URL;
  exchanges: object[];
  /** One per connection; resolves when its socket closed. */
  closures: Promise<void>[];
}

let server: Server | undefined;
let spies: MockInstance[] = [];

beforeEach(() => {
  spies = [
    ...(["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    ),
    vi.spyOn(process.stdout, "write"),
    vi.spyOn(process.stderr, "write"),
  ];
});

afterEach(async () => {
  vi.restoreAllMocks();
  const open = server;
  server = undefined;
  if (open !== undefined) {
    open.closeAllConnections();
    await new Promise<void>((resolve) => open.close(() => resolve()));
  }
});

/** `answer` runs when a request's body ended; it gets the socket too, to break it or write raw. */
async function serve(answer: (response: ServerResponse, socket: Socket) => void): Promise<Served> {
  const exchanges: object[] = [];
  const closures: Promise<void>[] = [];
  const started = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      exchanges.push({
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: Buffer.concat(chunks).toString(),
      });
      answer(response, request.socket);
    });
  });
  started.on("connection", (socket) => {
    closures.push(new Promise((resolve) => socket.once("close", () => resolve())));
  });
  server = started;
  await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
  const address = started.address();
  if (address === null || typeof address === "string") throw new Error("server has no TCP address");
  return { baseUrl: new URL(`http://127.0.0.1:${address.port}`), exchanges, closures };
}

type CallOptions = Partial<TranscriptCaptureClientDeps> & { courseId?: string };

function capture(
  baseUrl: URL,
  { courseId = KEY.courseId, ...deps }: CallOptions = {},
): Promise<CaptureAnswer | "timed-out"> {
  const port = createTranscriptCaptureClient({
    config: () => ({ kind: "configured", baseUrl, secret: SECRET }),
    timeoutMs: TEST_TIMEOUT_MS,
    ...deps,
  });
  const request = { key: { ...KEY, courseId }, attemptId: ATTEMPT_ID, since: SINCE };
  return settleWithin(port.capture(request), BOUND_MS);
}

function expectSilent(): void {
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
}

/** When the row holds its response open, only the client can have closed its one connection. */
async function expectClosed(served: Served): Promise<void> {
  expect(served.closures).toHaveLength(1);
  for (const closed of served.closures)
    expect(await settleWithin(closed, BOUND_MS)).toBeUndefined();
}

const answerWith =
  (body: string | Uint8Array) =>
  (response: ServerResponse): void => {
    response.writeHead(200, { "content-type": "application/json" }).end(body);
  };

const answered = (transcriptPath: string | null) => ({ kind: "answered", transcriptPath });
const fault = (name: string) => ({ kind: "fault", fault: name });

describe("transcript capture client (U-tc)", () => {
  it.each([
    { outcome: "captured", transcriptPath: STORED_PATH },
    { outcome: "existing", transcriptPath: STORED_PATH },
    { outcome: "no-sessions", transcriptPath: null },
    { outcome: "no-container", transcriptPath: null },
  ])("U-tc-1 answers $transcriptPath for a 200 $outcome", async (body) => {
    const served = await serve(answerWith(JSON.stringify(body)));

    const answer = await capture(served.baseUrl);

    expect(answer).toEqual(answered(body.transcriptPath));
    expectSilent();
  });

  it("U-tc-2 sends one POST without a body, its ids and since encoded, the secret as Bearer", async () => {
    const body = JSON.stringify({ outcome: "no-sessions", transcriptPath: null });
    const served = await serve(answerWith(body));

    await capture(served.baseUrl, { courseId: "a/b ?c" });

    expect(served.exchanges).toEqual([
      {
        method: "POST",
        url: `/v1/users/user_1/courses/a%2Fb%20%3Fc/lessons/first-lesson/workspace/transcripts/${ATTEMPT_ID}?since=2026-12-14T09%3A08%3A07.065Z`,
        authorization: `Bearer ${SECRET}`,
        body: "",
      },
    ]);
    expectSilent();
  });

  it.each([204, 302, 400, 401, 404, 422, 500, 502, 503])(
    "U-tc-3 refuses a %i with its status, without its body or a second request, and closes the socket",
    async (status) => {
      const served = await serve((response) => {
        response.writeHead(status, status === 302 ? { location: "/elsewhere" } : {});
        // A 204 has no body to hold open.
        if (status === 204) response.end();
        else response.write("{");
      });

      const answer = await capture(served.baseUrl);

      expect(answer).toEqual({ kind: "refused", httpStatus: status });
      await expectClosed(served);
      expect(served.exchanges).toHaveLength(1);
      expectSilent();
    },
  );

  it.each([
    { id: 4, held: "the service does not answer", answer: () => {}, isHeldByClient: false },
    {
      id: 5,
      held: "a 200 keeps its body back",
      answer: (response: ServerResponse) => response.writeHead(200).flushHeaders(),
      isHeldByClient: true,
    },
  ])("U-tc-$id times out when $held, and closes the socket", async (row) => {
    // The bound expires when the row is held, not after 200 ms: under a loop stall a timer armed
    // before req.end() fired before the server accepted, so the row tested neither hold (#745).
    const bound = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(bound.signal);
    // A macrotask later, so the client already waits on what the row holds back.
    const expire = (): void => void setImmediate(() => bound.abort());
    const responded = channel("http.client.response.finish");
    if (row.isHeldByClient) responded.subscribe(expire);
    const served = await serve((response) => {
      row.answer(response);
      if (!row.isHeldByClient) expire();
    });

    const answer = await capture(served.baseUrl, { timeoutMs: 200 });
    responded.unsubscribe(expire);

    expect(timeout).toHaveBeenCalledWith(200);
    expect(answer).toEqual(fault("timeout"));
    await expectClosed(served);
    expectSilent();
  });

  it.each([
    { cause: "a reset before the answer", end: (socket: Socket) => socket.resetAndDestroy() },
    { cause: "a FIN before the answer", end: (socket: Socket) => socket.destroy() },
    { cause: "a closed port", end: null },
  ])("U-tc-6 reports network for $cause", async ({ end }) => {
    const served = await serve((_response, socket) => end?.(socket));
    if (end === null) await new Promise((resolve) => server?.close(resolve));

    const answer = await capture(served.baseUrl);

    expect(answer).toEqual(fault("network"));
    expectSilent();
  });

  it.each([
    { cause: "a reset", end: (socket: Socket) => socket.resetAndDestroy() },
    { cause: "a FIN", end: (socket: Socket) => socket.destroy() },
  ])("U-tc-7 reports network for $cause inside the body of a 200", async ({ end }) => {
    const served = await serve((response, socket) => {
      response.writeHead(200, { "content-length": "100" }).write('{"outcome"');
      // A reset drops bytes the client has not read yet, so it leaves them some time to arrive.
      setTimeout(() => end(socket), 50);
    });

    const answer = await capture(served.baseUrl);

    expect(answer).toEqual(fault("network"));
    expectSilent();
  });

  const bodyOf = (outcome: string, transcriptPath: string | null): string =>
    JSON.stringify({ outcome, transcriptPath });
  it.each([
    { body: "", name: "an empty body" },
    { body: "<html>", name: "a body that is not JSON" },
    {
      body: Buffer.from(bodyOf("captured", "store/ÿ"), "latin1"),
      name: "a path that is not UTF-8",
    },
    { body: bodyOf("captured", null), name: "captured without a path" },
    { body: bodyOf("existing", null), name: "existing without a path" },
    { body: bodyOf("no-sessions", STORED_PATH), name: "no-sessions with a path" },
    { body: bodyOf("no-container", STORED_PATH), name: "no-container with a path" },
    { body: bodyOf("queued", STORED_PATH), name: "an unknown outcome" },
  ])("U-tc-8 reports invalid-answer for a 200 with $name", async ({ body }) => {
    const served = await serve(answerWith(body));

    const answer = await capture(served.baseUrl);

    expect(answer).toEqual(fault("invalid-answer"));
    expectSilent();
  });

  it("U-tc-9 accepts an answer with a field it does not know", async () => {
    const body = { outcome: "captured", transcriptPath: STORED_PATH, sessionCount: 2 };
    const served = await serve(answerWith(JSON.stringify(body)));

    const answer = await capture(served.baseUrl);

    expect(answer).toEqual(answered(STORED_PATH));
    expectSilent();
  });

  it("U-tc-10 reports invalid-answer as soon as a body passes the cap, and closes the socket", async () => {
    const served = await serve((response) => response.writeHead(200).write(" ".repeat(65)));

    const answer = await capture(served.baseUrl, { bodyMaxBytes: 64 });

    expect(answer).toEqual(fault("invalid-answer"));
    await expectClosed(served);
    expectSilent();
  });

  it("U-tc-11 times out on a body that arrives byte by byte, and closes the socket", async () => {
    const served = await serve((response, socket) => {
      response.writeHead(200);
      const drip = setInterval(() => response.write(" "), 50);
      socket.once("close", () => clearInterval(drip));
    });

    const answer = await capture(served.baseUrl, { timeoutMs: 500 });

    expect(answer).toEqual(fault("timeout"));
    await expectClosed(served);
    expectSilent();
  });

  it("U-tc-12 times out on a 101, for which node gives no response event", async () => {
    const served = await serve((_response, socket) => {
      socket.write("HTTP/1.1 101 Switching Protocols\r\nconnection: upgrade\r\nupgrade: x\r\n\r\n");
    });

    const answer = await capture(served.baseUrl, { timeoutMs: 200 });

    expect(answer).toEqual(fault("timeout"));
    expectSilent();
  });

  const refusingConfig = (): WorkspaceServiceConfig => {
    throw new InvalidWorkspaceServiceConfigError("WORKSPACE_SERVICE_URL must be an http: URL");
  };
  const newlineSecret = `${SECRET}\n`;
  it.each<{ name: string; configOf: (baseUrl: URL) => WorkspaceServiceConfig }>([
    { name: "an unset service URL", configOf: () => ({ kind: "unconfigured" }) },
    { name: "a configuration that is refused", configOf: refusingConfig },
    {
      name: "a secret node refuses as a header",
      configOf: (baseUrl) => ({ kind: "configured", baseUrl, secret: newlineSecret }),
    },
  ])("U-tc-13 reports unconfigured for $name and sends nothing", async ({ configOf }) => {
    const served = await serve(() => {});

    const answer = await capture(served.baseUrl, { config: () => configOf(served.baseUrl) });

    expect(answer).toEqual(fault("unconfigured"));
    expect(served.exchanges).toEqual([]);
    expectSilent();
  });
});
