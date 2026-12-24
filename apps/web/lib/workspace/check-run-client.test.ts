// @vitest-environment node
import { getEventListeners } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { CheckStreamOutcome } from "./check-run-client";
import { InvalidWorkspaceServiceConfigError, type WorkspaceServiceConfig } from "./env";

// The marker throws outside Next's server layers; the module under test is everything after it.
vi.mock("server-only", () => ({}));

const { CHECK_RUN_LINE_MAX_BYTES, NdjsonLineSplitter, createCheckRunClient } = await import(
  "./check-run-client"
);

// The NDJSON client of the check run against a real HTTP server on an ephemeral loopback port. Every client row ends
// with expectReleased: no abort listener, no armed timer, no console or stderr output, no secret in the outcome.

const SECRET = "canary-check-run-secret-c".padEnd(40, "x");
const STDOUT_CANARY = "canary-check-stdout-d";
const KEY = { userId: "user_1", courseId: "agentic-dev", lessonId: "first-lesson" };
const CHECK_ID = "runs-the-tests";
// Larger than every bound a row waits for, so a missing settle shows as the sentinel, not as a slow pass.
const TEST_INACTIVITY_MS = 10_000;
const BOUND_MS = 2_000;
const SENTINEL = "no outcome within the bound";

/** One line as the service's ndjsonSink writes it, U+2028 and U+2029 escaped. */
function serviceLine(line: object): string {
  const text = JSON.stringify(line)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `${text}\n`;
}
const KEEPALIVE = serviceLine({ t: "keepalive" });
const STARTED = serviceLine({ t: "started" });
const endLine = (fields: object): string => serviceLine({ t: "end", ...fields });

async function within<T>(promise: Promise<T>): Promise<T | typeof SENTINEL> {
  let handle: NodeJS.Timeout | undefined;
  const bound = new Promise<typeof SENTINEL>((resolve) => {
    handle = setTimeout(() => resolve(SENTINEL), BOUND_MS);
  });
  try {
    return await Promise.race([promise, bound]);
  } finally {
    clearTimeout(handle);
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Counts set minus cleared minus fired; a handle is dropped when its callback runs. An expired timer runs its
 * callback only once `gate` resolves and only if it was not cleared meanwhile, so a row can wait out a stall. A timer
 * set before `countFrom` resolves starts counting only then, so a stall before that point uses none of its time.
 */
function countingTimers(gate: Promise<void> = Promise.resolve(), countFrom?: Promise<void>) {
  const live = new Map<number, NodeJS.Timeout | undefined>();
  const waiters: { count: number; resolve: () => void }[] = [];
  let sets = 0;
  return {
    timers: {
      set(fn: () => void, ms: number): number {
        sets += 1;
        const id = sets;
        const start = (): void => {
          live.set(
            id,
            setTimeout(() => {
              void gate.then(() => {
                if (live.delete(id)) fn();
              });
            }, ms),
          );
        };
        if (countFrom === undefined) start();
        else {
          live.set(id, undefined);
          void countFrom.then(() => {
            if (live.has(id)) start();
          });
        }
        for (const waiter of waiters) if (sets >= waiter.count) waiter.resolve();
        return id;
      },
      clear(handle: unknown): void {
        if (typeof handle !== "number") return;
        clearTimeout(live.get(handle));
        live.delete(handle);
      },
    },
    armed: (): number => live.size,
    /** Resolves once `count` timers were set: the arm while building, then one re-arm per chunk. */
    setsReached(count: number): Promise<void> {
      const waiter = deferred();
      if (sets >= count) waiter.resolve();
      else waiters.push({ count, resolve: waiter.resolve });
      return waiter.promise;
    },
  };
}
type CountingTimers = ReturnType<typeof countingTimers>;

interface Exchange {
  method: string | undefined;
  url: string | undefined;
  authorization: string | undefined;
  body: string;
  /** The server's response closed. On a response held open, only the client's side can close it. */
  closed: Promise<void>;
}

interface Served {
  baseUrl: URL;
  exchanges: Exchange[];
  connections: () => number;
  requested: Promise<void>;
}

let server: Server | undefined;
let spies: MockInstance[] = [];

beforeEach(() => {
  spies = [
    ...(["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    ),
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

async function serve(answer: (response: ServerResponse) => void | Promise<void>): Promise<Served> {
  const exchanges: Exchange[] = [];
  const requested = deferred();
  let connections = 0;
  const started = createServer((request, response) => {
    const closed = deferred();
    response.once("close", closed.resolve);
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      exchanges.push({
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: Buffer.concat(chunks).toString(),
        closed: closed.promise,
      });
      requested.resolve();
      void answer(response);
    });
  });
  started.on("connection", () => {
    connections += 1;
  });
  server = started;
  await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
  const address = started.address();
  if (address === null || typeof address === "string") throw new Error("server has no TCP address");
  return {
    baseUrl: new URL(`http://127.0.0.1:${address.port}`),
    exchanges,
    connections: () => connections,
    requested: requested.promise,
  };
}

/** What the server does after its 200 headers; a script with no `end`, `reset` or `fin` holds the response open. */
type Step =
  | string
  | Uint8Array
  | { kind: "pause"; ms: number }
  | { kind: "after-started" }
  | { kind: "after-sets"; count: number }
  | { kind: "end" }
  | { kind: "reset" }
  | { kind: "fin" };
const END: Step = { kind: "end" };
const AFTER_STARTED: Step = { kind: "after-started" };
const RESET: Step = { kind: "reset" };

interface RowContext {
  counting: CountingTimers;
  started: { promise: Promise<void>; resolve: () => void };
}

function rowContext(isGatedOnStarted = false, countFrom?: Promise<void>): RowContext {
  const started = deferred();
  return {
    counting: countingTimers(isGatedOnStarted ? started.promise : undefined, countFrom),
    started,
  };
}

async function play(response: ServerResponse, steps: readonly Step[], context: RowContext) {
  response.writeHead(200, { "content-type": "application/x-ndjson" });
  response.flushHeaders();
  for (const step of steps) {
    if (response.destroyed) return;
    if (typeof step === "string" || step instanceof Uint8Array) {
      response.write(step);
      continue;
    }
    if (step.kind === "pause") await pause(step.ms);
    else if (step.kind === "after-started") await context.started.promise;
    else if (step.kind === "after-sets") await context.counting.setsReached(step.count);
    else if (step.kind === "end") response.end();
    else if (step.kind === "reset") response.socket?.resetAndDestroy();
    else response.socket?.destroy();
  }
}

interface RunOptions {
  inactivityMs?: number;
  lineMaxBytes?: number;
  signal?: AbortSignal;
  onStarted?: () => void;
  config?: () => WorkspaceServiceConfig;
}

interface RunResult {
  outcome: CheckStreamOutcome | typeof SENTINEL;
  startedCount: number;
  signal: AbortSignal;
  counting: CountingTimers;
}

async function runAgainst(
  served: Served,
  context: RowContext,
  options: RunOptions = {},
): Promise<RunResult> {
  const signal = options.signal ?? new AbortController().signal;
  let startedCount = 0;
  const port = createCheckRunClient({
    config:
      options.config ?? (() => ({ kind: "configured", baseUrl: served.baseUrl, secret: SECRET })),
    inactivityMs: options.inactivityMs ?? TEST_INACTIVITY_MS,
    lineMaxBytes: options.lineMaxBytes,
    timers: context.counting.timers,
  });
  const outcome = await within(
    port.runCheck({
      key: KEY,
      checkId: CHECK_ID,
      signal,
      onStarted: () => {
        startedCount += 1;
        context.started.resolve();
        options.onStarted?.();
      },
    }),
  );
  return { outcome, startedCount, signal, counting: context.counting };
}

async function runStream(steps: readonly Step[], options: RunOptions = {}) {
  const context = rowContext();
  const served = await serve((response) => play(response, steps, context));
  return { ...(await runAgainst(served, context, options)), served };
}

function expectReleased(result: RunResult): void {
  expect(getEventListeners(result.signal, "abort")).toEqual([]);
  expect(result.counting.armed()).toBe(0);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect(JSON.stringify(result.outcome)).not.toContain(SECRET);
}

/** Only on rows whose response is held open, so only the client's side can close it. */
async function expectClosed(served: Served): Promise<void> {
  const exchange = served.exchanges[0];
  expect(exchange).toBeDefined();
  expect(await within(exchange?.closed ?? Promise.resolve())).not.toBe(SENTINEL);
}

const fault = (name: string, hasStarted: boolean) => ({ kind: "fault", fault: name, hasStarted });
const ended = (end: object, hasStarted: boolean) => ({ kind: "end", end, hasStarted });

describe("check run client (U-cr)", () => {
  const stdout = `line one\nline two\u2028${STDOUT_CANARY}`;
  it.each([
    {
      row: "1 exit 0 after started",
      ends: "exit 0, stdout intact",
      steps: [KEEPALIVE, STARTED, endLine({ end: "exit", exitCode: 0, stdout, truncated: false })],
      expected: ended({ end: "exit", exitCode: 0, stdout }, true),
      calls: 1,
    },
    ...[1, 3].map((exitCode, index) => ({
      row: `${index + 2} exit ${exitCode} after started`,
      ends: `exit ${exitCode}`,
      steps: [STARTED, endLine({ end: "exit", exitCode, stdout: STDOUT_CANARY, truncated: true })],
      expected: ended({ end: "exit", exitCode, stdout: STDOUT_CANARY }, true),
      calls: 1,
    })),
    ...(["timeout-kill", "no-result", "container-ended", "service-stop"] as const).map(
      (end, index) => ({
        row: `${index + 4} ${end} after started`,
        ends: end,
        steps: [KEEPALIVE, STARTED, KEEPALIVE, endLine({ end })],
        expected: ended({ end }, true),
        calls: 1,
      }),
    ),
    {
      row: "8 service-stop before started",
      ends: "service-stop",
      steps: [KEEPALIVE, endLine({ end: "service-stop" })],
      expected: ended({ end: "service-stop" }, false),
      calls: 0,
    },
    ...(["checks-missing", "container-not-running", "exec-create", "exec-start"] as const).map(
      (stage, index) => ({
        row: `${index + 9} not-started ${stage}`,
        ends: `not-started ${stage}`,
        // Row 11 is the no-slot answer: the end line is the whole response.
        steps:
          stage === "exec-create"
            ? [endLine({ end: "not-started", stage })]
            : [KEEPALIVE, endLine({ end: "not-started", stage })],
        expected: ended({ end: "not-started", stage }, false),
        calls: 0,
      }),
    ),
  ])(
    "U-cr-end row $row: ends $ends, onStarted called $calls times",
    async ({ steps, expected, calls }) => {
      const result = await runStream([...steps, END]);

      expect(result.outcome).toEqual(expected);
      expect(result.startedCount).toBe(calls);
      expectReleased(result);
    },
  );

  it("U-cr-request: POSTs to the check's run route with the Bearer secret and no body", async () => {
    const result = await runStream([STARTED, endLine({ end: "no-result" }), END]);

    expect(result.served.exchanges.map(({ closed: _closed, ...request }) => request)).toEqual([
      {
        method: "POST",
        url: `/v1/users/user_1/courses/agentic-dev/lessons/first-lesson/workspace/checks/${CHECK_ID}/run`,
        authorization: `Bearer ${SECRET}`,
        body: "",
      },
    ]);
    expectReleased(result);
  });

  it.each([400, 401, 404, 422, 500, 302, 204])(
    "U-cr-refused: status %i answers refused with that status, body unread",
    async (status) => {
      const context = rowContext();
      const served = await serve((response) => {
        const headers = status === 302 ? { location: "/elsewhere" } : {};
        response.writeHead(status, headers);
        response.end(status === 204 ? undefined : STARTED);
      });

      const result = await runAgainst(served, context);

      expect(result.outcome).toEqual({ kind: "refused", httpStatus: status });
      expect(result.startedCount).toBe(0);
      expectReleased(result);
    },
  );

  it("U-cr-refused-release: a refusal whose body is held open releases the socket", async () => {
    const context = rowContext();
    const served = await serve((response) => {
      response.writeHead(500, { "content-length": "100" });
      response.write("x");
    });

    const result = await runAgainst(served, context);

    expect(result.outcome).toEqual({ kind: "refused", httpStatus: 500 });
    expectReleased(result);
    await expectClosed(served);
  });

  it("U-cr-network: a closed port is a network fault before the response", async () => {
    const context = rowContext();
    const served = await serve(() => {});
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;

    const result = await runAgainst(served, context);

    expect(result.outcome).toEqual(fault("network", false));
    expectReleased(result);
  });

  it.each([
    {
      row: "1 an unconfigured service",
      config: (): WorkspaceServiceConfig => ({ kind: "unconfigured" }),
    },
    {
      row: "2 a config getter that throws",
      config: (): WorkspaceServiceConfig => {
        throw new InvalidWorkspaceServiceConfigError("WORKSPACE_SERVICE_URL must be an http: URL");
      },
    },
    { row: "3 a secret with a newline", config: undefined },
  ])("U-cr-unconfigured row $row: fault unconfigured, no connection", async ({ config }) => {
    const context = rowContext();
    const served = await serve(() => {});
    const withNewline = (): WorkspaceServiceConfig => ({
      kind: "configured",
      baseUrl: served.baseUrl,
      secret: `${SECRET}\n`,
    });

    const result = await runAgainst(served, context, { config: config ?? withNewline });

    expect(result.outcome).toEqual(fault("unconfigured", false));
    expect(served.connections()).toBe(0);
    expectReleased(result);
  });

  const invalidUtf8 = Buffer.concat([
    Buffer.from(`{"t":"end","end":"exit","exitCode":0,"stdout":"${STDOUT_CANARY}`),
    Buffer.from([0xff, 0xfe]),
    Buffer.from('","truncated":false}\n'),
  ]);
  it.each([
    // V8's message quotes a line this short whole, so a logged parse error would carry the canary's start.
    { row: "1 not JSON", steps: [`${SECRET.slice(0, 16)}\n`], hasStarted: false },
    { row: "2 unknown t", steps: [serviceLine({ t: "progress" })], hasStarted: false },
    {
      row: "3 exit without exitCode",
      steps: [STARTED, endLine({ end: "exit", stdout: STDOUT_CANARY })],
      hasStarted: true,
    },
    {
      row: "4 fractional exitCode",
      steps: [STARTED, endLine({ end: "exit", exitCode: 1.5, stdout: STDOUT_CANARY })],
      hasStarted: true,
    },
    {
      row: "5 unknown stage",
      steps: [endLine({ end: "not-started", stage: "service-unreachable" })],
      hasStarted: false,
    },
    { row: "6 invalid UTF-8 in stdout", steps: [STARTED, invalidUtf8], hasStarted: true },
    { row: "7 a second started", steps: [STARTED, STARTED], hasStarted: true },
    {
      row: "8 exit before started",
      steps: [endLine({ end: "exit", exitCode: 0, stdout: STDOUT_CANARY })],
      hasStarted: false,
    },
    {
      row: "9 not-started after started",
      steps: [STARTED, endLine({ end: "not-started", stage: "exec-start" })],
      hasStarted: true,
    },
  ])(
    "U-cr-malformed row $row: malformed-line, hasStarted $hasStarted",
    async ({ steps, hasStarted }) => {
      const result = await runStream([...steps, END]);

      expect(result.outcome).toEqual(fault("malformed-line", hasStarted));
      expectReleased(result);
    },
  );

  // Padded through stdout to an exact size without the LF. `truncated` is left out (the client does not need it),
  // because with it the shortest exit line is already above 64 bytes.
  const emptyExitBytes = endLine({ end: "exit", exitCode: 0, stdout: "" }).length - 1;
  const paddingOf = (bytes: number): string => "s".repeat(bytes - emptyExitBytes);
  const exitLineOf = (bytes: number): string =>
    endLine({ end: "exit", exitCode: 0, stdout: paddingOf(bytes) });
  const worstStdout = "\u0001".repeat(65_536);
  const worstLine = endLine({
    end: "exit",
    exitCode: -2_147_483_648,
    stdout: worstStdout,
    truncated: false,
  });
  it.each([
    {
      row: "1 65 bytes, no LF, held open",
      then: "oversize-line, not started",
      steps: ["a".repeat(65)],
      expected: fault("oversize-line", false),
      held: true,
    },
    {
      row: "2 a 64-byte line at the cap",
      then: "parses as an end",
      steps: [STARTED, exitLineOf(64), END],
      expected: ended({ end: "exit", exitCode: 0, stdout: paddingOf(64) }, true),
      sized: [exitLineOf(64), 64] as const,
    },
    {
      row: "3 a 65-byte line and its LF",
      then: "oversize-line, started",
      steps: [STARTED, AFTER_STARTED, exitLineOf(65), END],
      expected: fault("oversize-line", true),
      sized: [exitLineOf(65), 65] as const,
    },
    {
      row: "4 22 three-byte chars, no LF, held",
      then: "oversize-line, not started",
      steps: ["€".repeat(22)],
      expected: fault("oversize-line", false),
      held: true,
    },
    {
      row: "5 the worst legal line, default cap",
      then: "parses as an end",
      steps: [STARTED, worstLine, END],
      expected: ended({ end: "exit", exitCode: -2_147_483_648, stdout: worstStdout }, true),
      sized: [worstLine, 393_293] as const,
      lineMaxBytes: CHECK_RUN_LINE_MAX_BYTES,
    },
    {
      row: "6 65 bytes, no LF, after started",
      then: "oversize-line, started",
      steps: [STARTED, AFTER_STARTED, "a".repeat(65)],
      expected: fault("oversize-line", true),
      held: true,
    },
  ])("U-cr-oversize row $row: $then", async ({ steps, expected, held, sized, lineMaxBytes }) => {
    const result = await runStream(steps, { lineMaxBytes: lineMaxBytes ?? 64 });

    if (sized !== undefined) expect(Buffer.byteLength(sized[0]) - 1).toBe(sized[1]);
    expect(result.outcome).toEqual(expected);
    expectReleased(result);
    if (held) await expectClosed(result.served);
  });

  it.each([
    { row: "1 ends after a keepalive", steps: [KEEPALIVE], hasStarted: false },
    {
      row: "2 ends after started, last line no LF",
      steps: [STARTED, endLine({ end: "no-result" }).trimEnd()],
      hasStarted: true,
    },
  ])("U-cr-cut row $row: stream-cut, hasStarted $hasStarted", async ({ steps, hasStarted }) => {
    const result = await runStream([...steps, END]);

    expect(result.outcome).toEqual(fault("stream-cut", hasStarted));
    expectReleased(result);
  });

  // On Node 22 a reset after the 200 errors the request before the response, so rows 1-2 settle through the request
  // error listener. If a Node major upgrade reverses that order, the rows still pass but no longer guard that
  // listener: on such an upgrade, check again which of the two errors first. Each reset waits until the client has
  // read what came before it, because a reset drops unread data on loopback.
  it.each([
    {
      row: "1 an RST after a keepalive",
      steps: [KEEPALIVE, { kind: "after-sets", count: 2 }, RESET],
      hasStarted: false,
    },
    {
      row: "2 an RST after started",
      steps: [KEEPALIVE, STARTED, AFTER_STARTED, RESET],
      hasStarted: true,
    },
    {
      row: "3 a FIN after started",
      steps: [STARTED, AFTER_STARTED, { kind: "fin" }],
      hasStarted: true,
    },
  ] satisfies { row: string; steps: Step[]; hasStarted: boolean }[])(
    "U-cr-rst row $row: stream-error, hasStarted $hasStarted",
    async ({ steps, hasStarted }) => {
      const result = await runStream(steps);

      expect(result.outcome).toEqual(fault("stream-error", hasStarted));
      expectReleased(result);
    },
  );

  // `steps: null` sends no response headers at all.
  it.each([
    {
      row: "1 no response headers",
      then: "inactivity, not started",
      steps: null,
      expected: fault("inactivity", false),
    },
    {
      row: "2 silence after the 200",
      then: "inactivity, not started",
      steps: [],
      expected: fault("inactivity", false),
    },
    {
      row: "3 silence after started",
      then: "inactivity, started",
      steps: [STARTED],
      expected: fault("inactivity", true),
      // Under load the timer armed before the request can expire before STARTED is read; the gate holds its callback until onStarted.
      isGatedOnStarted: true,
    },
    {
      row: "4 a keepalive every 100 ms for 1 s",
      then: "no inactivity, ends service-stop",
      steps: [
        ...Array.from({ length: 10 }, (): Step[] => [KEEPALIVE, { kind: "pause", ms: 100 }]).flat(),
        endLine({ end: "service-stop" }),
        END,
      ],
      expected: ended({ end: "service-stop" }, false),
    },
  ])("U-cr-inactivity row $row: $then", async ({ steps, expected, isGatedOnStarted }) => {
    // The timer armed before the request also times connect and the request. Under load it can run out before the
    // server records the request (rows 1 and 2 then have no exchange to close) or before the first keepalive is
    // read (row 4), so every row's first window counts from the record.
    const recorded = deferred();
    const context = rowContext(isGatedOnStarted, recorded.promise);
    const served = await serve((response) => {
      recorded.resolve();
      return steps === null ? undefined : play(response, steps, context);
    });

    const result = await runAgainst(served, context, { inactivityMs: 300 });

    expect(result.outcome).toEqual(expected);
    expectReleased(result);
    if (expected.kind === "fault") await expectClosed(served);
  });

  it("U-cr-abort row 1: an already aborted signal answers aborted with no connection", async () => {
    const context = rowContext();
    const served = await serve(() => {});

    const result = await runAgainst(served, context, { signal: AbortSignal.abort() });

    expect(result.outcome).toEqual({ kind: "aborted" });
    expect(served.connections()).toBe(0);
    expectReleased(result);
  });

  it.each([
    { row: "2 an abort before the 200", headers: false },
    { row: "3 an abort after started", headers: true },
  ])("U-cr-abort row $row: aborted, socket closed", async ({ headers }) => {
    const context = rowContext();
    const controller = new AbortController();
    const served = await serve((response) =>
      headers ? play(response, [STARTED], context) : undefined,
    );
    void (headers ? context.started.promise : served.requested).then(() => controller.abort());

    const result = await runAgainst(served, context, { signal: controller.signal });

    expect(result.outcome).toEqual({ kind: "aborted" });
    expectReleased(result);
    await expectClosed(served);
  });

  it("U-cr-abort row 4: an abort after the outcome leaves the outcome as it was", async () => {
    const controller = new AbortController();
    const result = await runStream([STARTED, endLine({ end: "no-result" }), END], {
      signal: controller.signal,
    });

    controller.abort();

    expect(result.outcome).toEqual(ended({ end: "no-result" }, true));
    expectReleased(result);
  });

  it("U-cr-release-held: an end line on a response held open releases the socket", async () => {
    const result = await runStream([STARTED, endLine({ end: "container-ended" })]);

    expect(result.outcome).toEqual(ended({ end: "container-ended" }, true));
    expectReleased(result);
    await expectClosed(result.served);
  });

  const euroStdout = `€${STDOUT_CANARY}`;
  const euroLine = Buffer.from(
    endLine({ end: "exit", exitCode: 0, stdout: euroStdout, truncated: false }),
  );
  const euroAt = euroLine.indexOf(Buffer.from("€"));
  const serviceStop = endLine({ end: "service-stop" });
  it.each([
    {
      row: "1 an end line in 1-byte writes",
      then: "ends service-stop",
      steps: [...serviceStop].flatMap((character): Step[] => [character, { kind: "pause", ms: 1 }]),
      expected: ended({ end: "service-stop" }, false),
      calls: 0,
    },
    {
      row: "2 keepalive, started, end in one write",
      then: "ends no-result, started",
      steps: [KEEPALIVE + STARTED + endLine({ end: "no-result" })],
      expected: ended({ end: "no-result" }, true),
      calls: 1,
    },
    {
      row: "3 a 3-byte char split across writes",
      then: "ends exit with that char in stdout",
      steps: [
        STARTED,
        euroLine.subarray(0, euroAt + 1),
        { kind: "pause", ms: 20 },
        euroLine.subarray(euroAt + 1),
      ],
      expected: ended({ end: "exit", exitCode: 0, stdout: euroStdout }, true),
      calls: 1,
    },
  ] satisfies { row: string; then: string; steps: Step[]; expected: object; calls: number }[])(
    "U-cr-chunks row $row: $then",
    async ({ steps, expected, calls }) => {
      const result = await runStream([...steps, END]);

      expect(result.outcome).toEqual(expected);
      expect(result.startedCount).toBe(calls);
      expectReleased(result);
    },
  );

  it("U-cr-after-end: lines after the first end line are not read", async () => {
    const result = await runStream([
      endLine({ end: "not-started", stage: "exec-create" }) + STARTED,
      END,
    ]);

    expect(result.outcome).toEqual(ended({ end: "not-started", stage: "exec-create" }, false));
    expect(result.startedCount).toBe(0);
    expectReleased(result);
  });

  it("U-cr-onstarted-throws: a throwing listener settles stream-error and the promise resolves", async () => {
    class ListenerFailedError extends Error {}

    const result = await runStream([STARTED, AFTER_STARTED, endLine({ end: "no-result" }), END], {
      onStarted: () => {
        throw new ListenerFailedError("listener failed");
      },
    });

    expect(result.outcome).toEqual(fault("stream-error", true));
    expectReleased(result);
  });
});

describe("NdjsonLineSplitter (U-split-prop)", () => {
  const CAP = 64;
  const encoder = new TextEncoder();
  // Binary units include 2- to 4-byte characters, so random cuts land inside them.
  const textLine = fc
    .string({ unit: "binary", maxLength: 40 })
    .map((text) => encoder.encode(text))
    .filter((bytes) => !bytes.includes(0x0a));
  const withinCap = textLine.filter((bytes) => bytes.length <= CAP);
  // At least CAP + 1 code points, so at least CAP + 1 bytes.
  const overCap = fc
    .string({ unit: "binary", minLength: CAP + 1, maxLength: 3 * CAP })
    .map((text) => encoder.encode(text))
    .filter((bytes) => !bytes.includes(0x0a));
  const cuts = fc.array(fc.nat(), { maxLength: 12 });

  function joined(lines: readonly Uint8Array[], hasFinalLf: boolean): Uint8Array {
    const parts = lines.flatMap((line, index) =>
      index < lines.length - 1 || hasFinalLf ? [line, Uint8Array.of(0x0a)] : [line],
    );
    return Uint8Array.from(Buffer.concat(parts));
  }

  function chunked(bytes: Uint8Array, at: readonly number[]): Uint8Array[] {
    const points = [...new Set(at.map((cut) => cut % (bytes.length + 1)))].sort((a, b) => a - b);
    return [0, ...points].map((start, index) =>
      bytes.subarray(start, points[index] ?? bytes.length),
    );
  }

  const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

  it("property 1: any lines within the cap, under any chunking, come out as that list", () => {
    fc.assert(
      fc.property(fc.array(withinCap), cuts, (lines, at) => {
        const splitter = new NdjsonLineSplitter(CAP);
        const out: Uint8Array[] = [];
        for (const chunk of chunked(joined(lines, true), at)) {
          const pushed = splitter.push(chunk);
          expect(pushed).not.toHaveProperty("oversize");
          if ("oversize" in pushed) return;
          out.push(...pushed.lines);
        }
        expect(out.map(hex)).toEqual(lines.map(hex));
      }),
    );
  });

  it("property 2: a line or a pending run above the cap gives oversize at the chunk holding its first byte past the cap", () => {
    fc.assert(
      fc.property(
        fc.array(withinCap),
        overCap,
        fc.array(textLine),
        fc.boolean(),
        cuts,
        (before, over, after, hasFinalLf, at) => {
          const lines = [...before, over, ...after];
          const overByte = before.reduce((sum, line) => sum + line.length + 1, 0) + CAP;
          let offset = 0;
          const splitter = new NdjsonLineSplitter(CAP);
          for (const chunk of chunked(joined(lines, hasFinalLf), at)) {
            const pushed = splitter.push(chunk);
            const holdsOverByte = overByte < offset + chunk.length;
            expect("oversize" in pushed).toBe(holdsOverByte);
            if (holdsOverByte) return;
            offset += chunk.length;
          }
          expect.unreachable("no chunk held the byte past the cap");
        },
      ),
    );
  });

  it("property 3: no emitted line contains an LF", () => {
    const byte = fc.oneof(fc.constant(0x0a), fc.integer({ min: 0, max: 255 }));
    fc.assert(
      fc.property(fc.array(byte, { maxLength: 300 }), cuts, (bytes, at) => {
        const splitter = new NdjsonLineSplitter(CAP);
        for (const chunk of chunked(Uint8Array.from(bytes), at)) {
          const pushed = splitter.push(chunk);
          if ("oversize" in pushed) return;
          for (const line of pushed.lines) expect(line.includes(0x0a)).toBe(false);
        }
      }),
    );
  });

  it("drops the complete lines before an oversize in the same chunk", () => {
    const splitter = new NdjsonLineSplitter(CAP);

    const pushed = splitter.push(encoder.encode(`${KEEPALIVE}${"a".repeat(CAP + 1)}\n`));

    expect(pushed).toEqual({ oversize: true });
  });
});
