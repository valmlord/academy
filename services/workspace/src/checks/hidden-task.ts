import { HIDDEN_DIR } from "@academy/lesson-schema/schema";
import { z } from "zod";
import type { HiddenTaskCheck } from "../course/lessons.js";
import { HIDDEN_COPY_SUFFIX, type WorkspaceKey } from "../identity.js";
import { AgentKeyRedactor } from "../transcripts/redact.js";
import { MENTOR_CLI, shellQuote } from "./mentor.js";
import type { CheckFollowUp, CheckRunTarget, ExecOutput, FollowUpStep } from "./runner.js";

// A hidden-task check (#39) runs as two execs of one check run in one slot (ADR-0002 item 12 as amended by #39,
// Hidden-task execs): the agent CLI with the agent key on a copy of the work dir, then the lesson's verify script in
// that copy without the key. This module builds both run lines, decides between them from the agent exec's exit code
// and stdout, and builds the end line's object web reads (ADR-0010 item 14 as amended by #39).

/**
 * The agent gets this share of `timeoutSec` and verify the rest: content bounded the lesson 08 verify's machinery at
 * 2400 s of its 3600 s, which leaves the agent 1200 s. An estimate, not a measurement; #39 FU1 measures and retunes.
 */
export const HIDDEN_TASK_AGENT_SHARE_DIVISOR = 3;
/** GNU `timeout` reads a duration of 0 as no limit, and the schema allows `timeoutSec` from 1 (#669). */
export const HIDDEN_TASK_AGENT_MIN_SECONDS = 1;
/**
 * The verify exec's run line found no copy to enter, or a `work` that resolves elsewhere. 112 to 114 are free:
 * CHECK_SCRIPT exits 119 to 125, Docker 125 to 127, a signal 128 and up, and #100's design takes 116 and 120.
 */
export const VERIFY_CWD_EXIT = 112;
/** The agent exec's run line could not empty the copy root a previous run left; same range as VERIFY_CWD_EXIT. */
export const COPY_NOT_EMPTY_EXIT = 113;
/** The agent exec's run line could not copy the work dir or enter the copy; same range as VERIFY_CWD_EXIT. */
export const COPY_FAILED_EXIT = 114;
/**
 * Measured on the image's GNU coreutils: `timeout -s KILL` exits 137 when its own KILL ended the CLI, and so does any
 * other KILL, the OOM killer's included; it never exits 124 with `-s KILL`.
 */
export const AGENT_KILLED_EXIT = 137;

/**
 * Run in the agent exec with `python3 -I`, on the CLI's result file: prints only the four scalar keys the outcome
 * reads, each at most 64 characters, so the filter never prints the agent's answer (`result`) into the exec's stdout,
 * which is cut at 64 KiB and would otherwise turn a long answer into an unreadable result. That stdout stays
 * learner-writable (#39 H4): learner code in the exec can rewrite the result file or write the stdout directly. `-I`
 * keeps the copy (the cwd) off the import path. Nothing is printed when the file is no JSON object.
 */
export const HIDDEN_TASK_RESULT_FILTER = [
  "import json,sys",
  "try:d=json.load(sys.stdin)",
  "except Exception:sys.exit(0)",
  'k=("subtype","is_error","terminal_reason","api_error_status")',
  "if type(d) is dict:print(json.dumps({x:d[x] for x in k if type(d.get(x)) in (str,bool,int) and len(str(d[x]))<=64}))",
].join("\n");

const DEFAULT_VERIFY_ARGV: readonly string[] = ["python3", "-I"];
const DEFAULT_RESULT_FILTER: readonly string[] = ["python3", "-I", "-c", HIDDEN_TASK_RESULT_FILTER];

/** How the agent exec's run ended, as the end line's object names it; web maps each (ADR-0007 as amended by #39). */
export type AgentToken =
  | "finished"
  | "stopped"
  | "budget-exhausted"
  | "agent-error"
  | "copy-failed";

export interface HiddenTaskSettings {
  /** A model id the config validated, the mentor's. */
  model: string;
  /** Replaced in verify's stdout before the end line's object is built; `null` for none. */
  agentApiKey: string | null;
  /** The agent CLI's argv prefix; only the integration test passes one, to run a fake agent in the real exec shape. */
  cli?: readonly string[];
  /** The argv prefix verify runs under; only the integration test passes one, its image has no python3. */
  verifyArgv?: readonly string[];
  /** The argv of the CLI result's filter; only the integration test passes one, for the same reason. */
  resultFilter?: readonly string[];
}

/** The runner target of a hidden-task check: the agent exec with the key and only the task file, then verify. */
export function hiddenTaskTarget(
  lessonDir: string,
  key: WorkspaceKey,
  check: HiddenTaskCheck,
  settings: HiddenTaskSettings,
): CheckRunTarget & { followUp: CheckFollowUp } {
  return {
    key,
    lessonDir,
    check: { id: check.id, run: agentRun(check, settings), timeoutSec: check.timeoutSec },
    withAgentKey: true,
    checksOnly: check.task,
    followUp: {
      secondChecksExcept: check.task,
      afterFirst: (first) => afterFirst(first, check, settings),
    },
  };
}

function afterFirst(
  first: ExecOutput,
  check: HiddenTaskCheck,
  settings: HiddenTaskSettings,
): FollowUpStep {
  const agent = agentOutcome(first);
  if (agent !== "finished" && agent !== "stopped") {
    return {
      kind: "end",
      agent,
      output: { exitCode: first.exitCode, stdout: envelope(agent, null), truncated: false },
    };
  }
  return {
    kind: "second",
    agent,
    run: verifyRun(check, settings),
    compose: (second) => ({
      exitCode: second.exitCode,
      stdout: envelope(agent, { ...second, stdout: redacted(second.stdout, settings.agentApiKey) }),
      truncated: false,
    }),
  };
}

/** The path inside the slot's checks dir: the lesson-relative path without its leading `checks/`. */
function checksRelative(path: string): string {
  const prefix = `${HIDDEN_DIR}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

function words(argv: readonly string[]): string {
  return argv.map(shellQuote).join(" ");
}

/**
 * The task text goes to the CLI on stdin, so no argument carries it: uid 1000 reads every slot process's arguments
 * (ADR-0002 item 12 residual 2). Without `--bare` the copy's project configuration applies, which is what the check
 * measures.
 */
function agentRun(check: HiddenTaskCheck, settings: HiddenTaskSettings): string {
  const share = Math.floor(check.timeoutSec / HIDDEN_TASK_AGENT_SHARE_DIVISOR);
  const cli = [
    "timeout -s KILL",
    shellQuote(String(Math.max(HIDDEN_TASK_AGENT_MIN_SECONDS, share))),
    words(settings.cli ?? MENTOR_CLI),
    "-p --output-format",
    shellQuote("json"),
    "--permission-mode",
    shellQuote("bypassPermissions"),
    "--max-budget-usd",
    shellQuote(budgetArg(check.budgetUsd)),
    "--model",
    shellQuote(settings.model),
    "--no-session-persistence",
    `< "$ACADEMY_CHECKS_DIR"/${shellQuote(checksRelative(check.task))}`,
    '> "$ACADEMY_GRADER_SCRATCH/agent.json" 2>/dev/null',
  ].join(" ");
  return [
    `r="$ACADEMY_GRADER_SCRATCH${HIDDEN_COPY_SUFFIX}"`,
    `chmod 700 "$r" && chmod -R u+rwX "$r" 2>/dev/null; rm -rf "$r"/* "$r"/.[!.]* "$r"/..?* 2>/dev/null; [ -z "$(ls -A "$r")" ] || exit ${COPY_NOT_EMPTY_EXIT}`,
    `cp -a . "$r/work" && cd "$r/work" || { chmod -R u+rwX "$r" 2>/dev/null; rm -rf "$r/work"; exit ${COPY_FAILED_EXIT}; }`,
    cli,
    "e=$?",
    `${words(settings.resultFilter ?? DEFAULT_RESULT_FILTER)} < "$ACADEMY_GRADER_SCRATCH/agent.json" 2>/dev/null`,
    "exit $e",
  ].join("\n");
}

/** Verify runs in the agent's copy, which it checks with `cd -P`; the copy is removed after it. */
function verifyRun(check: HiddenTaskCheck, settings: HiddenTaskSettings): string {
  return [
    `r="$ACADEMY_GRADER_SCRATCH${HIDDEN_COPY_SUFFIX}"`,
    `chmod 700 "$r" && cd -P "$r/work" && [ "$PWD" = "$r/work" ] || exit ${VERIFY_CWD_EXIT}`,
    `${words(settings.verifyArgv ?? DEFAULT_VERIFY_ARGV)} "$ACADEMY_CHECKS_DIR"/${shellQuote(checksRelative(check.verify))}`,
    "v=$?",
    'cd / && chmod -R u+rwX "$r" 2>/dev/null; rm -rf "$r/work"',
    "exit $v",
  ].join("\n");
}

/**
 * The budget in whole cents, rounded down, at least one cent. The schema allows any positive number up to 20, and
 * `String` prints a small one in exponent form; the rounding to 6 places first keeps `1.13 * 100` (112.99999999999999)
 * from flooring to 112.
 */
export function budgetArg(budgetUsd: number): string {
  const cents = Math.max(1, Math.floor(Number((budgetUsd * 100).toFixed(6))));
  return (cents / 100).toFixed(2);
}

/** The filter's object; every key optional, and any other key ignored. */
const FilteredResult = z.object({
  subtype: z.string().optional(),
  is_error: z.boolean().optional(),
  terminal_reason: z.string().optional(),
  api_error_status: z.number().optional(),
});
type FilteredResult = z.infer<typeof FilteredResult>;

function parsedResult(stdout: string): FilteredResult | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    // No JSON is no result: the table decides by the exit code alone.
    return null;
  }
  const parsed = FilteredResult.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The agent exec's outcome by #39's table 1.3, first match wins. The stdout is learner-writable (learner code in the
 * exec can rewrite the result file or write the stdout directly), so every token here can be forced by the learner's
 * own configuration; none of them passes a check without verify.
 */
export function agentOutcome(first: ExecOutput): AgentToken {
  if (first.exitCode === COPY_NOT_EMPTY_EXIT || first.exitCode === COPY_FAILED_EXIT) {
    return "copy-failed";
  }
  // The filter's own line is far below the 64 KiB cut, so a cut stdout means learner code wrote to it directly (H4)
  // or the filter failed; the cut prefix can still parse, and this row keeps it from being read as a result.
  if (first.truncated) return "agent-error";
  const result = parsedResult(first.stdout);
  if (result === null) return first.exitCode === AGENT_KILLED_EXIT ? "stopped" : "agent-error";
  // Before the API error: a budget stop also carries `is_error` and an API error's terminal reason.
  if (result.subtype === "error_max_budget_usd") return "budget-exhausted";
  const isApiError =
    result.terminal_reason === "api_error" || Number.isInteger(result.api_error_status);
  if (result.is_error === true && isApiError) return "agent-error";
  if (result.subtype === "success" && result.is_error !== true) return "finished";
  return "stopped";
}

/** Verify's stdout with the agent key replaced, before the object escapes it: an escaped key matches neither form. */
function redacted(stdout: string, agentApiKey: string | null): string {
  const redactor = new AgentKeyRedactor(agentApiKey);
  const head = redactor.push(Buffer.from(stdout, "utf8"));
  return Buffer.concat([head, redactor.end()]).toString("utf8");
}

/** The `exit` line's `stdout` of a hidden-task run: `verify` is present exactly when verify ran. */
function envelope(agent: AgentToken, verify: ExecOutput | null): string {
  return JSON.stringify({
    agent,
    verify:
      verify === null
        ? null
        : { exitCode: verify.exitCode, stdout: verify.stdout, truncated: verify.truncated },
  });
}
