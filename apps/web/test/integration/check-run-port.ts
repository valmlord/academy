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
import type { TestDatabase } from "./db";

// A scripted stand-in for the workspace service's check run client, for the run driver's tests. Like
// the real client it answers `aborted` when the signal aborted and not otherwise, and calls
// `onStarted` at most once and never after it answered. It rejects only on a setup fault: a check
// with no step, or a failed row read or `before`.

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

/** The deps a start and its run share, with no shippedKinds, as production sets none. */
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
