import { createServer, type Server, type ServerResponse } from "node:http";
import type { Database } from "@academy/db";
import type { CheckRunLog } from "@/lib/check-run/log";
import type { CheckRunRegistry } from "@/lib/check-run/registry";
import type { StartCheckRunDeps } from "@/lib/check-run/start";
// The client modules start with `import "server-only"`, which throws outside Next's bundler; only
// their types come in.
import type {
  CheckRunPort,
  CheckRunRequest,
  CheckStreamOutcome,
} from "@/lib/workspace/check-run-client";
import type { WorkspaceKey } from "@/lib/workspace/client";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import type {
  CaptureAnswer,
  CaptureRequest,
  TranscriptCapturePort,
} from "@/lib/workspace/transcript-client";
import type { TestDatabase } from "./db";

// A scripted stand-in for the workspace service's check run client, for the run driver's and the
// check start action's tests, and a loopback HTTP service for the driver's wire test with the real
// client. Like the real client the scripted port answers `aborted` when the signal aborted and not
// otherwise, and calls `onStarted` at most once and never after it answered. It rejects only on a
// setup fault: a check with no step, or a failed row read or `before`.
//
// scriptedCapture stands in for the transcript capture client. Its default answer holds no path, so
// a capture no test awaits touches no database and logs nothing after its test ended.

export interface Step {
  started?: boolean;
  /** Held open until it resolves or the signal aborts. */
  gate?: Promise<void>;
  before?: () => Promise<void>;
  answer: CheckStreamOutcome;
  /** Called synchronously right after the answer resolved, before the driver's continuation runs. */
  afterAnswer?: () => void;
}

export interface PortCall {
  checkId: string;
  key: WorkspaceKey;
  /** The check ids with a stored row when the call came in. */
  rowsSeen: string[];
}

export interface ScriptedPort extends CheckRunPort {
  readonly calls: PortCall[];
  /** Resolves when the driver's call for this check came in. */
  called(checkId: string): Promise<void>;
  /** Resolves when `onStarted` returned for this check. */
  started(checkId: string): Promise<void>;
}

const ABORTED: CheckStreamOutcome = { kind: "aborted" };
// What the real client settles when `onStarted` throws while it handles `started`.
const STARTED_FAULT: CheckStreamOutcome = {
  kind: "fault",
  fault: "stream-error",
  hasStarted: true,
};

class Signals {
  private readonly resolvers = new Map<string, () => void>();
  private readonly promises = new Map<string, Promise<void>>();

  of(checkId: string): Promise<void> {
    let promise = this.promises.get(checkId);
    if (promise === undefined) {
      promise = new Promise<void>((resolve) => this.resolvers.set(checkId, resolve));
      this.promises.set(checkId, promise);
    }
    return promise;
  }

  fire(checkId: string): void {
    void this.of(checkId);
    this.resolvers.get(checkId)?.();
  }
}

/** Waits for the gate or the abort; the abort check and the listener's add share one step. */
async function gated(gate: Promise<void>, signal: AbortSignal): Promise<"open" | "aborted"> {
  if (signal.aborted) return "aborted";
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<"aborted">((resolve) => {
    onAbort = () => resolve("aborted");
    signal.addEventListener("abort", onAbort);
  });
  try {
    return await Promise.race([gate.then((): "open" => "open"), aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export function scriptedPort(db: TestDatabase, script: Record<string, Step>): ScriptedPort {
  const calls: PortCall[] = [];
  const called = new Signals();
  const started = new Signals();

  // An answer that replaces the step's own (ABORTED or STARTED_FAULT), or undefined when the step's
  // own answer stands; afterAnswer runs only in that last case.
  async function answerFor(
    { key, checkId, signal, onStarted }: CheckRunRequest,
    step: Step,
  ): Promise<CheckStreamOutcome | undefined> {
    const rows = await db.rows("SELECT check_id FROM check_results ORDER BY check_id");
    calls.push({ checkId, key, rowsSeen: rows.map((row) => String(row.check_id)) });
    called.fire(checkId);
    if (signal.aborted) return ABORTED;
    await step.before?.();
    if (step.started === true) {
      if (signal.aborted) return ABORTED;
      try {
        onStarted();
      } catch {
        return STARTED_FAULT;
      }
      started.fire(checkId);
    }
    if (step.gate !== undefined && (await gated(step.gate, signal)) === "aborted") return ABORTED;
    return undefined;
  }

  return {
    calls,
    called: (checkId) => called.of(checkId),
    started: (checkId) => started.of(checkId),
    runCheck: (request) => {
      const step = script[request.checkId];
      if (step === undefined) {
        return Promise.reject(new Error(`no scripted step for check ${request.checkId}`));
      }
      return new Promise((resolve, reject) => {
        answerFor(request, step).then((early) => {
          resolve(early ?? step.answer);
          if (early === undefined) step.afterAnswer?.();
        }, reject);
      });
    },
  };
}

export interface ScriptedCapture extends TranscriptCapturePort {
  readonly requests: CaptureRequest[];
}

/**
 * Answers in order and rejects a call past the last answer; with no argument it answers every call
 * without a path.
 */
export function scriptedCapture(answers?: readonly CaptureAnswer[]): ScriptedCapture {
  const requests: CaptureRequest[] = [];
  return {
    requests,
    capture: async (request) => {
      requests.push(request);
      if (answers === undefined) return { kind: "answered", transcriptPath: null };
      const answer = answers[requests.length - 1];
      if (answer === undefined)
        throw new Error(`no scripted answer for capture ${requests.length}`);
      return answer;
    },
  };
}

/**
 * The deps a start and its run share, with no shippedKinds, as productionCheckStartDeps sets none.
 */
export function startDepsFor(registry: CheckRunRegistry, log: CheckRunLog): StartCheckRunDeps {
  return { registry, log, maintenance: new MaintenanceMarkers() };
}

/** The value, or "timed-out" after `ms`; the timer is cleared on both paths. */
export async function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | "timed-out"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timed-out">((resolve) => {
    timer = setTimeout(() => resolve("timed-out"), ms);
  });
  try {
    return await Promise.race([promise, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/** A connection error after a COMMIT applied; its message holds a secret, as a driver's could. */
class AnswerLostError extends Error {
  readonly code = "ECONNRESET";
  constructor(secret: string) {
    super(`connection reset after the commit of ${secret}`);
    this.name = "AnswerLostError";
  }
}

/**
 * Wraps the database dependency: the first transaction runs and commits, then its answer is lost as
 * a coded connection error carrying `secret`. Every other call reaches the database unchanged.
 */
export function commitAnswerLostOnce(db: Database, secret: string): Database {
  let isLost = false;
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property !== "transaction" || isLost) return Reflect.get(target, property, receiver);
      return async (...args: Parameters<Database["transaction"]>) => {
        isLost = true;
        await target.transaction(...args);
        throw new AnswerLostError(secret);
      };
    },
  });
}

export interface LoopbackExchange {
  method: string | undefined;
  url: string | undefined;
  authorization: string | undefined;
  body: string;
}

export interface LoopbackService {
  baseUrl: URL;
  /** One entry per request, pushed when its body ended and before `answer` runs. */
  exchanges: LoopbackExchange[];
}

const LOOPBACK_CLOSE_MS = 5_000;
const loopbackServers: Server[] = [];

/** An HTTP server on an ephemeral loopback port; `answer` writes each response. */
export async function loopbackService(
  answer: (url: string, response: ServerResponse) => void,
): Promise<LoopbackService> {
  const exchanges: LoopbackExchange[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      exchanges.push({
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: Buffer.concat(chunks).toString(),
      });
      answer(request.url ?? "", response);
    });
  });
  loopbackServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("server has no TCP address");
  return { baseUrl: new URL(`http://127.0.0.1:${address.port}`), exchanges };
}

/** Closes every server loopbackService opened; throws when one does not close in time. */
export async function closeLoopbackServices(): Promise<void> {
  let unclosed = 0;
  for (const server of loopbackServers.splice(0)) {
    server.closeAllConnections();
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    if ((await settleWithin(closed, LOOPBACK_CLOSE_MS)) === "timed-out") unclosed += 1;
  }
  if (unclosed > 0) {
    throw new Error(`${unclosed} loopback servers did not close within ${LOOPBACK_CLOSE_MS} ms`);
  }
}
