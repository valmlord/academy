import type { CheckNotStartedError } from "../errors.js";
import type { CheckSlot } from "../identity.js";
import { errorKindAndCode } from "../log-fields.js";
import type { CheckStage, CleanupResult, ExitStatus } from "../runtime.js";

// The NDJSON lines of a check run (ADR-0010 item 14) and the log lines of the check runner. Every field of a
// log line is closed: ids, enums, numbers, booleans, the reasons of CheckNotStartedError and ChecksRefusedError,
// and any other error only through `errorKindAndCode` (log-fields.ts). Stdout, stderr, the `run` text, checks
// content and paths, and Docker's text never reach a log (ADR-0010 item 6).

export type CheckEndLine =
  | { t: "end"; end: "exit"; exitCode: number; stdout: string; truncated: boolean }
  | { t: "end"; end: "timeout-kill" | "no-result" | "container-ended" | "service-stop" }
  | { t: "end"; end: "not-started"; stage: CheckStage };
export type CheckLine = { t: "keepalive" } | { t: "started" } | CheckEndLine;

/** Where a run was when it ended; the end log line names it. */
export type CheckPhase =
  | "slot"
  | "reading"
  | "lock-wait"
  | "starting"
  | "setup"
  | "setup-exit"
  | "running"
  | "deciding"
  /** A hidden-task run (#39) between its two execs: the agent exec's cleanup, awaited before the verify exec. */
  | "between";
export type CheckLogLevel = "info" | "warn" | "error";
/** Structural rather than pino's logger, so a test fake is three plain functions; `request.log` satisfies it. */
export type CheckRunLog = Record<CheckLogLevel, (message: string) => void>;

export type SetupExitReason =
  | "scratch-not-empty"
  | "scratch-dir"
  | "checks-dir"
  | "tar"
  | "work-dir"
  | "home-dir"
  | "tmp-dir"
  | "setup-exit";

// The exit codes of CHECK_SCRIPT (docker/spec.ts); lines.test.ts pins each to the script line that exits with it.
const SETUP_EXITS: ReadonlyMap<number, SetupExitReason> = new Map([
  [119, "scratch-not-empty"],
  [120, "scratch-dir"],
  [121, "checks-dir"],
  [122, "tar"],
  [123, "work-dir"],
  [124, "home-dir"],
  [125, "tmp-dir"],
]);

/** Why a setup ended before its marker, from the exec's exit status; `exit` is `null` when there is no code. */
export function setupExitReason(status: ExitStatus | "rejected"): {
  reason: SetupExitReason;
  exit: number | null;
} {
  if (typeof status !== "number") return { reason: "setup-exit", exit: null };
  return { reason: SETUP_EXITS.get(status) ?? "setup-exit", exit: status };
}

export interface CheckLogContext {
  workspaceId: string;
  /** `unknown` only for a failure the route cannot attribute to a run. */
  slot: CheckSlot | null | "unknown";
  checkId: string;
}

export interface EndLogFields {
  end: CheckEndLine["end"] | "aborted";
  stage: CheckStage | null;
  exit: number | null;
  reason: string | null;
  /** `errorKindAndCode` of the error that caused the end. */
  cause: string | null;
  /** A `ChecksRefusedError`'s reason, never its path: file names under `checks/` are grader data. */
  refusal: string | null;
  phase: CheckPhase;
}

// `scratch-not-empty` (119) is left out on purpose: the setup has just run `kill -9 -1` and `rm -rf` over that dir
// as the slot uid, so what is left there is something the slot uid could not remove or that was written since.
const INFO_REASONS: ReadonlySet<string> = new Set([
  "no-free-slot",
  "caller-close",
  "container-missing",
  "container-stopped",
  "scratch-dir",
  "checks-dir",
  "tar",
  "work-dir",
  "home-dir",
  "tmp-dir",
  "workspace-stop",
  "shutdown",
  "start-unrecorded",
  "start-untrusted",
]);

/**
 * `error` for a runner defect; `warn` when Docker, the course or one of the runner's own bounds caused the end;
 * `info` for the learner's own outcome, the workspace's state or a service shutdown. An unknown reason is `warn`.
 */
export function endLogLevel(fields: EndLogFields): CheckLogLevel {
  const { reason } = fields;
  if (reason === "internal") return "error";
  if (reason === null) return "info";
  if (reason === "setup-exit") return fields.exit === null ? "warn" : "info";
  if (reason === "exec-gone") return fields.end === "container-ended" ? "info" : "warn";
  return INFO_REASONS.has(reason) ? "info" : "warn";
}

function prefix(context: CheckLogContext): string {
  const slot = context.slot === null ? "none" : String(context.slot);
  return `check ${context.workspaceId} slot=${slot} check=${context.checkId}:`;
}

function orNone(value: string | number | null): string {
  return value === null ? "none" : String(value);
}

export function endLogLine(context: CheckLogContext, fields: EndLogFields): string {
  const line =
    `${prefix(context)} end=${fields.end} stage=${orNone(fields.stage)} exit=${orNone(fields.exit)} ` +
    `reason=${orNone(fields.reason)} phase=${fields.phase}`;
  if (fields.refusal !== null) return `${line} refusal=${JSON.stringify(fields.refusal)}`;
  return fields.cause === null ? line : `${line} cause=${fields.cause}`;
}

export function cleanupLogLine(context: CheckLogContext, result: CleanupResult): string {
  return (
    `${prefix(context)} cleanup=${result.kind} step=${result.step} http=${orNone(result.httpStatus)} ` +
    `exit=${orNone(result.exitCode)}`
  );
}

/**
 * A hidden-task run's agent exec ended with an exit (#39): its exit code, the follow-up's agent token and whether the
 * exec's stdout was cut. An end line logged after it is the verify exec's or the switch's.
 */
export function secondExecLogLine(
  context: CheckLogContext,
  firstExit: number,
  agentToken: string,
  isTruncated: boolean,
): string {
  return `${prefix(context)} first-exit=${firstExit} agent=${agentToken} first-truncated=${isTruncated}`;
}

/** `startCheck` rejected at `exec-start` after the run had ended: Docker may have started an exec nobody cleans. */
export function lateStartLogLine(context: CheckLogContext, error: CheckNotStartedError): string {
  return (
    `${prefix(context)} late-start stage=${error.stage} reason=${error.reason} ` +
    `cause=${errorKindAndCode(error.cause)}`
  );
}

export function failureLogLine(
  context: CheckLogContext,
  where: "finish" | "run" | "cleanup",
  error: unknown,
): string {
  return `${prefix(context)} failed=${where} cause=${errorKindAndCode(error)}`;
}
