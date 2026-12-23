import "server-only";
import { once } from "node:events";
import { type ClientRequest, request as httpRequest, IncomingMessage } from "node:http";
import { z } from "zod";
import { type WorkspaceKey, workspacePath } from "./client";
import { workspaceServiceConfig } from "./config";
import type { WorkspaceServiceConfig } from "./env";

// Web's reader of one check run at the workspace service (ADR-0010 item 14): one POST, an NDJSON answer, one closed
// outcome. Every failure is an outcome, so the returned promise never rejects. Nothing here logs, and no outcome
// carries an error, its text, a header or the secret: reporting is the caller's.
//
// node:http rather than fetch: the caller outlives the server action that starts it, and Next's patched fetch reads
// that action's work store. `agent: false` gives the call its own socket, with no pool and no socket timeout, so on
// web's side only the inactivity timer below and the caller's signal bound the call in time.

/** The service's `CheckStage`: where a run that never started stopped. */
export type ServiceStage =
  | "checks-missing"
  | "container-not-running"
  | "exec-create"
  | "exec-start";

/** The end line the service wrote, without its `t` and without `truncated`. */
export type ServiceEnd =
  | { end: "exit"; exitCode: number; stdout: string }
  | { end: "timeout-kill" | "no-result" | "container-ended" | "service-stop" }
  | { end: "not-started"; stage: ServiceStage };

/**
 * Why no end line was read. `unconfigured` and `network` occur only before the client has taken the 200, so they
 * carry `hasStarted: false`.
 */
export type StreamFault =
  | "unconfigured"
  | "network"
  | "stream-cut"
  | "stream-error"
  | "malformed-line"
  | "oversize-line"
  | "inactivity";

export type CheckStreamOutcome =
  | { kind: "end"; end: ServiceEnd; hasStarted: boolean }
  | { kind: "refused"; httpStatus: number }
  | { kind: "fault"; fault: StreamFault; hasStarted: boolean }
  | { kind: "aborted" };

export interface CheckRunRequest {
  key: WorkspaceKey;
  checkId: string;
  signal: AbortSignal;
  /** Called at most once, synchronously while the `started` line is handled. */
  onStarted: () => void;
}

export interface CheckRunPort {
  /** Never rejects. An outcome settled after `onStarted` was called carries `hasStarted: true`, or is `aborted`. */
  runCheck(request: CheckRunRequest): Promise<CheckStreamOutcome>;
}

/** Injected only so a test can count armed timers. */
export interface CheckRunTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface CheckRunClientDeps {
  config: () => WorkspaceServiceConfig;
  inactivityMs?: number;
  lineMaxBytes?: number;
  timers?: CheckRunTimers;
}

// While a run holds its slot the service writes a line at least every 15 s, the first one when the slot is taken;
// its refusals come after a course read with no Docker call. Three intervals tolerate two late keepalives.
export const CHECK_RUN_INACTIVITY_MS = 45_000;
// The worst legal end line is a hidden-task check's: 64 KiB of verify stdout whose every byte JSON escapes to six in
// the service's object (393216 bytes) and to seven once that object is the line's stdout string (458752 bytes), plus
// about 100 bytes, without its LF. The rest is headroom for an additive field. Counted in bytes, because the bound is
// on what arrives.
export const CHECK_RUN_LINE_MAX_BYTES = 524_288;

const LF = 0x0a;
const HTTP_OK = 200;

/**
 * Splits a byte stream on LF. A line, or a pending run with no LF yet, above `maxBytes` gives `oversize`. When a
 * chunk holds complete lines and then an oversize, the oversize wins and those lines are dropped: the call settles on
 * the oversize anyway. After an oversize the splitter is not used again.
 */
export class NdjsonLineSplitter {
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;

  constructor(private readonly maxBytes: number) {}

  push(chunk: Uint8Array): { lines: Uint8Array[] } | { oversize: true } {
    const lines: Uint8Array[] = [];
    let start = 0;
    for (let lf = chunk.indexOf(LF); lf !== -1; lf = chunk.indexOf(LF, start)) {
      if (this.pendingBytes + lf - start > this.maxBytes) return { oversize: true };
      lines.push(this.take(chunk.subarray(start, lf)));
      start = lf + 1;
    }
    const rest = chunk.length - start;
    if (this.pendingBytes + rest > this.maxBytes) return { oversize: true };
    if (rest > 0) {
      this.pending.push(chunk.subarray(start));
      this.pendingBytes += rest;
    }
    return { lines };
  }

  // A line's chunks are joined only when its LF arrives, so the cost stays linear in the bytes received.
  private take(last: Uint8Array): Uint8Array {
    if (this.pending.length === 0) return last;
    const line = new Uint8Array(this.pendingBytes + last.length);
    let offset = 0;
    for (const part of [...this.pending, last]) {
      line.set(part, offset);
      offset += part.length;
    }
    this.pending = [];
    this.pendingBytes = 0;
    return line;
  }
}

const StageSchema = z.enum([
  "checks-missing",
  "container-not-running",
  "exec-create",
  "exec-start",
]);
// z.object drops unknown fields, so `truncated` is not required: its later removal stays a valid line.
const EndLineSchema = z.discriminatedUnion("end", [
  z.object({
    t: z.literal("end"),
    end: z.literal("exit"),
    exitCode: z.number().int(),
    stdout: z.string(),
  }),
  z.object({
    t: z.literal("end"),
    end: z.enum(["timeout-kill", "no-result", "container-ended", "service-stop"]),
  }),
  z.object({ t: z.literal("end"), end: z.literal("not-started"), stage: StageSchema }),
]);
const LineSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("keepalive") }),
  z.object({ t: z.literal("started") }),
  EndLineSchema,
]);
type EndLine = z.infer<typeof EndLineSchema>;
type Line = z.infer<typeof LineSchema>;

// Fatal, so a byte sequence that is not UTF-8 is a malformed line rather than U+FFFD inside the learner's stdout.
const UTF8 = new TextDecoder("utf-8", { fatal: true });

function parseLine(bytes: Uint8Array): Line | undefined {
  try {
    const value: unknown = JSON.parse(UTF8.decode(bytes));
    const parsed = LineSchema.safeParse(value);
    return parsed.success ? parsed.data : undefined;
  } catch {
    // Invalid UTF-8 or JSON: the caller settles `malformed-line`, and the error text is not kept.
    return undefined;
  }
}

/**
 * Whether an end may come at this point of the run: grader ends only after `started`, `not-started` only before,
 * `service-stop` on either side.
 */
function isEndInOrder(end: EndLine["end"], hasStarted: boolean): boolean {
  if (end === "service-stop") return true;
  if (end === "not-started") return !hasStarted;
  return hasStarted;
}

function serviceEndOf(line: EndLine): ServiceEnd {
  switch (line.end) {
    case "exit":
      return { end: "exit", exitCode: line.exitCode, stdout: line.stdout };
    case "not-started":
      return { end: "not-started", stage: line.stage };
    default:
      return { end: line.end };
  }
}

const GLOBAL_TIMERS: CheckRunTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  // Only a handle returned by `set` above reaches `clear`.
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

type Phase = "building" | "awaiting" | "streaming";

export function createCheckRunClient(deps: CheckRunClientDeps): CheckRunPort {
  const inactivityMs = deps.inactivityMs ?? CHECK_RUN_INACTIVITY_MS;
  const lineMaxBytes = deps.lineMaxBytes ?? CHECK_RUN_LINE_MAX_BYTES;
  const timers = deps.timers ?? GLOBAL_TIMERS;

  function runCheck({
    key,
    checkId,
    signal,
    onStarted,
  }: CheckRunRequest): Promise<CheckStreamOutcome> {
    let resolveOutcome: (outcome: CheckStreamOutcome) => void = () => {};
    const outcome = new Promise<CheckStreamOutcome>((resolve) => {
      resolveOutcome = resolve;
    });
    let phase: Phase = "building";
    let hasStarted = false;
    let isSettled = false;
    let req: ClientRequest | undefined;
    let timer: { handle: unknown } | undefined;
    let isAbortListened = false;

    // Synchronous and idempotent; it tolerates a missing request and timer, so it cannot throw on the paths that
    // settle before the request exists. Every event the destroy causes arrives on a later tick.
    function settle(result: CheckStreamOutcome): void {
      if (isSettled) return;
      isSettled = true;
      resolveOutcome(result);
      if (timer !== undefined) timers.clear(timer.handle);
      if (isAbortListened) signal.removeEventListener("abort", onAbort);
      req?.destroy();
    }

    // Reads `phase` and `hasStarted` when it runs, so a fault after `started` reports `hasStarted: true`.
    function faultForPhase(name?: StreamFault): CheckStreamOutcome {
      switch (phase) {
        case "building":
          return { kind: "fault", fault: "unconfigured", hasStarted: false };
        case "awaiting":
          return { kind: "fault", fault: name ?? "network", hasStarted: false };
        case "streaming":
          return { kind: "fault", fault: name ?? "stream-error", hasStarted };
      }
    }

    function onAbort(): void {
      settle({ kind: "aborted" });
    }

    // `network` before the client has taken the 200. After it, `stream-error` with the current flag: on Node 22 a TCP
    // reset errors the request before the response.
    function onRequestError(): void {
      settle(faultForPhase());
    }

    function arm(): void {
      if (timer !== undefined) timers.clear(timer.handle);
      timer = { handle: timers.set(() => settle(faultForPhase("inactivity")), inactivityMs) };
    }

    function handleLine(bytes: Uint8Array): void {
      const line = parseLine(bytes);
      if (line === undefined) return settle(faultForPhase("malformed-line"));
      if (line.t === "keepalive") return;
      if (line.t === "started") {
        if (hasStarted) return settle(faultForPhase("malformed-line"));
        hasStarted = true;
        onStarted();
        return;
      }
      if (!isEndInOrder(line.end, hasStarted)) return settle(faultForPhase("malformed-line"));
      settle({ kind: "end", end: serviceEndOf(line), hasStarted });
    }

    async function drive(): Promise<void> {
      try {
        if (signal.aborted) return settle({ kind: "aborted" });
        const config = deps.config();
        if (config.kind === "unconfigured") return settle(faultForPhase());
        const path = workspacePath(key, `/checks/${encodeURIComponent(checkId)}/run`);
        req = httpRequest(new URL(path, config.baseUrl), {
          method: "POST",
          headers: { authorization: `Bearer ${config.secret}` },
          agent: false,
        });
        req.on("error", onRequestError);
        arm();
        signal.addEventListener("abort", onAbort);
        isAbortListened = true;
        req.end();
        phase = "awaiting";

        const [response]: unknown[] = await once(req, "response");
        // `once` types its result as any[]; this narrowing keeps that out of the code below.
        if (!(response instanceof IncomingMessage)) return settle(faultForPhase());
        // node:http follows no redirect, and an answer other than 200 has no stream to read.
        if (response.statusCode !== HTTP_OK) {
          // A client response always carries its status; the type is shared with the server side.
          return settle({ kind: "refused", httpStatus: response.statusCode ?? 0 });
        }
        phase = "streaming";

        const splitter = new NdjsonLineSplitter(lineMaxBytes);
        const chunks: AsyncIterable<unknown> = response;
        for await (const chunk of chunks) {
          // A destroyed response may still yield a buffered chunk; re-arming for it would leave a live timer.
          if (isSettled) return;
          arm();
          // No encoding is set, so every chunk is a Buffer; this only narrows the iterator's any.
          if (!(chunk instanceof Uint8Array)) return settle(faultForPhase());
          const pushed = splitter.push(chunk);
          if ("oversize" in pushed) return settle(faultForPhase("oversize-line"));
          for (const line of pushed.lines) {
            handleLine(line);
            if (isSettled) return;
          }
        }
        settle(faultForPhase("stream-cut"));
      } catch {
        // A synchronous throw while building, a request error, a response error or a throw from onStarted. The
        // phase names the fault; the error itself is not kept, so no outcome can carry its text.
        settle(faultForPhase());
      }
    }

    void drive();
    return outcome;
  }

  return { runCheck };
}

/** The production client; it keeps nothing between calls and reads the configuration on every call. */
export const workspaceCheckRunPort: CheckRunPort = createCheckRunClient({
  config: workspaceServiceConfig,
});
