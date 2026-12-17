// @vitest-environment node
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";

// The marker throws outside Next's server layers; the module under test is everything after it.
vi.mock("server-only", () => ({}));

const { answerForError, createWorkspaceClient } = await import("./client");

// U-client and U-state-map (#32 design 10.3), against a real HTTP server on an ephemeral loopback port.

const SECRET = "canary-service-secret-c".padEnd(40, "x");
const KEY = { userId: "user_1", courseId: "agentic-dev", lessonId: "first-lesson" };

const WORKSPACE = {
  id: "0123456789abcdef0123",
  ...KEY,
  state: "running",
  image: "node:22.23.4-alpine",
  outcome: "created",
  idle: { stopAt: "2026-11-04T12:30:00.000Z", warningAt: "2026-11-04T12:25:00.000Z" },
  exit: null,
  limits: { nanoCpus: 2_000_000_000, memoryBytes: 2_147_483_648, pidsLimit: 512 },
};

interface Recorded {
  method: string | undefined;
  url: string | undefined;
  authorization: string | undefined;
}

let server: Server | undefined;

afterEach(async () => {
  const open = server;
  server = undefined;
  if (open !== undefined) {
    open.closeAllConnections();
    await new Promise<void>((resolve) => open.close(() => resolve()));
  }
});

async function serve(
  answer: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ baseUrl: URL; recorded: Recorded[] }> {
  const recorded: Recorded[] = [];
  const started = createServer((request, response) => {
    recorded.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization,
    });
    answer(request, response);
  });
  server = started;
  await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
  const address = started.address();
  if (address === null || typeof address === "string") throw new Error("server has no TCP address");
  return { baseUrl: new URL(`http://127.0.0.1:${address.port}`), recorded };
}

function json(status: number, body: unknown) {
  return (_request: IncomingMessage, response: ServerResponse) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
}

function clientFor(
  baseUrl: URL,
  timeouts: { getTimeoutMs?: number; ensureTimeoutMs?: number } = {},
) {
  const log = vi.fn((_line: string) => {});
  const client = createWorkspaceClient({
    config: () => ({ kind: "configured", baseUrl, secret: SECRET }),
    fetch: (input, init) => fetch(input, init),
    log,
    ...timeouts,
  });
  return { client, log };
}

function logged(log: ReturnType<typeof vi.fn>): string {
  return log.mock.calls
    .flat()
    .map((argument) => inspect(argument, { depth: Number.POSITIVE_INFINITY }))
    .join("\n");
}

describe("workspace client (U-client)", () => {
  it("sends GET W with the Bearer secret and returns the validated workspace", async () => {
    const { baseUrl, recorded } = await serve(json(200, WORKSPACE));
    const { client } = clientFor(baseUrl);

    const answer = await client.get(KEY);

    expect(answer).toEqual({ kind: "workspace", workspace: WORKSPACE });
    expect(recorded).toEqual([
      {
        method: "GET",
        url: "/v1/users/user_1/courses/agentic-dev/lessons/first-lesson/workspace",
        authorization: `Bearer ${SECRET}`,
      },
    ]);
  });

  it("sends PUT W for ensure", async () => {
    const { baseUrl, recorded } = await serve(json(200, WORKSPACE));
    const { client } = clientFor(baseUrl);

    const answer = await client.ensure(KEY);

    expect(answer.kind).toBe("workspace");
    expect(recorded.map((request) => request.method)).toEqual(["PUT"]);
  });

  it.each([
    { case: "a body that is not JSON", body: "not json" },
    { case: "a state outside the contract", body: { ...WORKSPACE, state: "paused" } },
    { case: "a missing limits object", body: { ...WORKSPACE, limits: undefined } },
    { case: "another user's workspace", body: { ...WORKSPACE, userId: "someone_else" } },
  ])("answers failed for $case on 200", async ({ body }) => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(typeof body === "string" ? body : JSON.stringify(body));
    });
    const { client, log } = clientFor(baseUrl);

    const answer = await client.get(KEY);

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([["web: workspace service GET failed: invalid response (200)"]]);
  });

  it("answers failed for a refused connection", async () => {
    const { baseUrl } = await serve(json(200, WORKSPACE));
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
    const { client, log } = clientFor(baseUrl);

    const answer = await client.ensure(KEY);

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([["web: workspace service PUT failed: TypeError ECONNREFUSED"]]);
  });

  it("answers failed when the host name does not resolve", async () => {
    const { client, log } = clientFor(new URL("http://workspace.invalid:4100"));

    const answer = await client.get(KEY);

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls[0]?.[0]).toMatch(/^web: workspace service GET failed: TypeError/);
  });

  it("answers failed when the service does not answer within the timeout", async () => {
    // Never answers: the request stays open until the client gives up.
    const { baseUrl } = await serve(() => {});
    const { client, log } = clientFor(baseUrl, { ensureTimeoutMs: 100 });

    const answer = await client.ensure(KEY);

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([["web: workspace service PUT failed: TimeoutError"]]);
  });

  it("answers failed without a request when the service is not configured", async () => {
    const log = vi.fn((_line: string) => {});
    const fetchSpy = vi.fn((input: URL | RequestInfo, init?: RequestInit) => fetch(input, init));
    const client = createWorkspaceClient({
      config: () => ({ kind: "unconfigured" }),
      fetch: fetchSpy,
      log,
    });

    const answer = await client.get(KEY);

    expect(answer).toEqual({ kind: "failed" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([["web: workspace service GET failed: unconfigured"]]);
  });

  it("never logs the secret, the body's message or a code outside its charset", async () => {
    const { baseUrl } = await serve(
      json(502, { error: { code: "Canary Code\nline", message: `canary-message ${SECRET}` } }),
    );
    const { client, log } = clientFor(baseUrl);

    const answer = await client.get(KEY);

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([["web: workspace service GET failed: 502 -"]]);
    expect(logged(log)).not.toContain("canary");
  });
});

function noContent(_request: IncomingMessage, response: ServerResponse): void {
  response.writeHead(204);
  response.end();
}

type Client = ReturnType<typeof clientFor>["client"];

const WORKSPACE_PATH = "/v1/users/user_1/courses/agentic-dev/lessons/first-lesson/workspace";
const STOPPED = { ...WORKSPACE, state: "stopped", outcome: undefined, idle: null };

describe("workspace client stop, remove and activity", () => {
  it("sends POST W/stop with the Bearer secret and returns the validated workspace", async () => {
    const { baseUrl, recorded } = await serve(json(200, STOPPED));
    const { client, log } = clientFor(baseUrl);

    const answer = await client.stop(KEY);

    expect(answer).toEqual({ kind: "workspace", workspace: STOPPED });
    expect(recorded).toEqual([
      { method: "POST", url: `${WORKSPACE_PATH}/stop`, authorization: `Bearer ${SECRET}` },
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it("answers failed for a stop body outside the contract", async () => {
    const { baseUrl } = await serve(json(200, { ...STOPPED, state: "paused" }));
    const { client, log } = clientFor(baseUrl);

    expect(await client.stop(KEY)).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([
      ["web: workspace service POST stop failed: invalid response (200)"],
    ]);
  });

  it("answers not-found for a stop of a workspace that does not exist", async () => {
    const { baseUrl } = await serve(
      json(404, { error: { code: "workspace-not-found", message: "m" } }),
    );
    const { client, log } = clientFor(baseUrl);

    expect(await client.stop(KEY)).toEqual({ kind: "not-found" });
    expect(log).not.toHaveBeenCalled();
  });

  it("sends DELETE W and answers removed on 204", async () => {
    const { baseUrl, recorded } = await serve(noContent);
    const { client } = clientFor(baseUrl);

    const answer = await client.remove(KEY);

    expect(answer).toEqual({ kind: "removed" });
    expect(recorded).toEqual([
      { method: "DELETE", url: WORKSPACE_PATH, authorization: `Bearer ${SECRET}` },
    ]);
  });

  it("answers busy when the volume is still in use", async () => {
    const { baseUrl } = await serve(json(409, { error: { code: "workspace-busy", message: "m" } }));
    const { client, log } = clientFor(baseUrl);

    expect(await client.remove(KEY)).toEqual({ kind: "busy" });
    expect(log.mock.calls).toEqual([["web: workspace service DELETE failed: 409 workspace-busy"]]);
  });

  it("answers failed for a remove answered 200 instead of the contract's 204", async () => {
    const { baseUrl } = await serve(json(200, {}));
    const { client, log } = clientFor(baseUrl);

    expect(await client.remove(KEY)).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([
      ["web: workspace service DELETE failed: invalid response (200)"],
    ]);
  });

  it("answers failed for a remove refused as not found", async () => {
    const { baseUrl } = await serve(
      json(404, { error: { code: "workspace-not-found", message: "m" } }),
    );
    const { client } = clientFor(baseUrl);

    expect(await client.remove(KEY)).toEqual({ kind: "failed" });
  });

  it("sends POST W/activity and answers recorded on 204", async () => {
    const { baseUrl, recorded } = await serve(noContent);
    const { client } = clientFor(baseUrl);

    const answer = await client.activity(KEY);

    expect(answer).toEqual({ kind: "recorded" });
    expect(recorded).toEqual([
      { method: "POST", url: `${WORKSPACE_PATH}/activity`, authorization: `Bearer ${SECRET}` },
    ]);
  });

  it("answers not-running without a log line when the workspace is not running", async () => {
    const { baseUrl } = await serve(
      json(409, { error: { code: "workspace-not-running", message: "m" } }),
    );
    const { client, log } = clientFor(baseUrl);

    expect(await client.activity(KEY)).toEqual({ kind: "not-running" });
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    {
      operation: "POST stop",
      call: (client: Client) => client.stop(KEY),
    },
    {
      operation: "DELETE",
      call: (client: Client) => client.remove(KEY),
    },
    {
      operation: "POST activity",
      call: (client: Client) => client.activity(KEY),
    },
  ])(
    "answers failed for a refused connection on $operation and never logs the secret",
    async ({ operation, call }) => {
      const { baseUrl } = await serve(noContent);
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = undefined;
      const { client, log } = clientFor(baseUrl);

      const answer = await call(client);

      expect(answer).toEqual({ kind: "failed" });
      expect(log.mock.calls).toEqual([
        [`web: workspace service ${operation} failed: TypeError ECONNREFUSED`],
      ]);
      expect(logged(log)).not.toContain("canary");
    },
  );
});

describe("workspace client removeTranscripts", () => {
  it("sends DELETE to the user's encoded transcripts path with the Bearer secret and answers removed on 204", async () => {
    const { baseUrl, recorded } = await serve(noContent);
    const { client, log } = clientFor(baseUrl);

    const answer = await client.removeTranscripts("user/1 x");

    expect(answer).toEqual({ kind: "removed" });
    expect(recorded).toEqual([
      {
        method: "DELETE",
        url: "/v1/users/user%2F1%20x/transcripts",
        authorization: `Bearer ${SECRET}`,
      },
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it("answers failed for 200 instead of the contract's 204", async () => {
    const { baseUrl } = await serve(json(200, {}));
    const { client, log } = clientFor(baseUrl);

    expect(await client.removeTranscripts("user_1")).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([
      ["web: workspace service DELETE transcripts failed: invalid response (200)"],
    ]);
  });

  it("answers failed and logs the status for a 500", async () => {
    const { baseUrl } = await serve(json(500, { error: { code: "internal", message: "m" } }));
    const { client, log } = clientFor(baseUrl);

    expect(await client.removeTranscripts("user_1")).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([
      ["web: workspace service DELETE transcripts failed: 500 internal"],
    ]);
  });
});

const SETTINGS = {
  idleStopMinutes: 30,
  idleWarningMinutes: 5,
  startSlowSeconds: 20,
  hasAgentApiKey: false,
};

describe("workspace client settings", () => {
  it("sends GET /v1/settings with the Bearer secret and answers hasAgentApiKey", async () => {
    const { baseUrl, recorded } = await serve(json(200, SETTINGS));
    const { client, log } = clientFor(baseUrl);

    const answer = await client.settings();

    expect(answer).toEqual({ kind: "settings", hasAgentApiKey: false });
    expect(recorded).toEqual([
      { method: "GET", url: "/v1/settings", authorization: `Bearer ${SECRET}` },
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it("answers only the boolean when the settings body carries other fields", async () => {
    const { baseUrl } = await serve(
      json(200, { ...SETTINGS, hasAgentApiKey: true, agentApiKey: "canary-agent-key" }),
    );
    const { client } = clientFor(baseUrl);

    const answer = await client.settings();

    expect(answer).toStrictEqual({ kind: "settings", hasAgentApiKey: true });
  });

  it("answers failed and logs the status for a settings body outside the contract", async () => {
    const { baseUrl } = await serve(json(200, { ...SETTINGS, hasAgentApiKey: "yes" }));
    const { client, log } = clientFor(baseUrl);

    const answer = await client.settings();

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([
      ["web: workspace service GET settings failed: invalid response (200)"],
    ]);
  });

  it("answers failed for a settings read refused as unauthorized", async () => {
    const { baseUrl } = await serve(
      json(401, { error: { code: "unauthorized", message: `canary-message ${SECRET}` } }),
    );
    const { client, log } = clientFor(baseUrl);

    const answer = await client.settings();

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([
      ["web: workspace service GET settings failed: 401 unauthorized"],
    ]);
    expect(logged(log)).not.toContain("canary");
  });

  it("answers failed within the settings bound when the service does not answer", async () => {
    // Never answers. A GET W bound far above the test's timeout proves settings() uses its own bound.
    const { baseUrl } = await serve(() => {});
    const { client, log } = clientFor(baseUrl, { getTimeoutMs: 60_000 });

    const answer = await client.settings();

    expect(answer).toEqual({ kind: "failed" });
    expect(log.mock.calls).toEqual([["web: workspace service GET settings failed: TimeoutError"]]);
  }, 4_000);
});

describe("answerForError (U-state-map)", () => {
  const body = (code: string, extra: Record<string, string> = {}) => ({
    error: { code, message: "m", ...extra },
  });

  it.each([
    [404, body("workspace-not-found"), { kind: "not-found" }],
    [503, body("docker-unavailable"), { kind: "docker-down" }],
    [
      409,
      body("image-missing", { image: "academy-workspace:dev" }),
      { kind: "image-missing", image: "academy-workspace:dev" },
    ],
    [500, body("workspace-identity-mismatch"), { kind: "rejected" }],
    [400, body("invalid-workspace-key"), { kind: "failed" }],
    [400, body("bad-request"), { kind: "failed" }],
    [401, body("unauthorized"), { kind: "failed" }],
    [404, body("lesson-not-found"), { kind: "failed" }],
    [404, body("route-not-found"), { kind: "failed" }],
    [409, body("image-missing"), { kind: "failed" }],
    [409, body("workspace-not-running"), { kind: "failed" }],
    [409, body("workspace-busy"), { kind: "failed" }],
    [422, body("lesson-has-no-workspace"), { kind: "failed" }],
    [500, body("starter-invalid"), { kind: "failed" }],
    [500, body("course-unreadable"), { kind: "failed" }],
    [500, body("internal"), { kind: "failed" }],
    [502, body("docker-error"), { kind: "failed" }],
    [502, body("docker-response-invalid"), { kind: "failed" }],
    [502, undefined, { kind: "failed" }],
  ])("maps %i %j to %j", (status, errorBody, expected) => {
    expect(answerForError(status, errorBody)).toEqual(expected);
  });
});
