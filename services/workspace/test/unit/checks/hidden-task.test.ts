import { execFile } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  agentOutcome,
  budgetArg,
  HIDDEN_TASK_RESULT_FILTER,
  hiddenTaskTarget,
} from "../../../src/checks/hidden-task.js";
import { shellQuote } from "../../../src/checks/mentor.js";
import type { ExecOutput, FollowUpStep } from "../../../src/checks/runner.js";
import type { HiddenTaskCheck } from "../../../src/course/lessons.js";
import type { WorkspaceKey } from "../../../src/identity.js";
import { REDACTION_MARKER } from "../../../src/transcripts/redact.js";

// U-ht (#39): the two run lines of a hidden-task check, the agent exec's outcome table, the CLI result's filter on a
// real python3, the budget argument and the end line's object.

const KEY: WorkspaceKey = { userId: "user-1", courseId: "course-a", lessonId: "with-workspace" };
const LESSON_DIR = "course-a/04-final-project/08-deploy-and-change";
const CHECK: HiddenTaskCheck = {
  id: "hidden-change",
  task: "checks/hidden-change/task.md",
  verify: "checks/verify_hidden.py",
  timeoutSec: 3600,
  budgetUsd: 8,
};
const SETTINGS = { model: "claude-sonnet-5-5", agentApiKey: null };
/** The same literal as W-ht-1's (apps/web hidden-task-end.test.ts): the service writes what web reads. */
const ENVELOPE_FIXTURE =
  '{"agent":"finished","verify":{"exitCode":1,"stdout":"probe 3 failed: GET /bookings answered 500\\n","truncated":false}}';
/** The filtered result of a CLI run with no key, measured on 2.1.311 (#39 appendix B.1). */
const NO_KEY_FILTERED = '{"subtype": "success", "is_error": true, "terminal_reason": "api_error"}';

function first(exitCode: number, stdout: string, truncated = false): ExecOutput {
  return { exitCode, stdout, truncated };
}

function stepAfter(
  output: ExecOutput,
  settings: { model: string; agentApiKey: string | null } = SETTINGS,
): FollowUpStep {
  return hiddenTaskTarget(LESSON_DIR, KEY, CHECK, settings).followUp.afterFirst(output);
}

function secondStep(step: FollowUpStep): Extract<FollowUpStep, { kind: "second" }> {
  if (step.kind !== "second") throw new Error(`expected a verify step, got ${step.kind}`);
  return step;
}

const FINISHED = first(0, '{"subtype": "success", "is_error": false}\n');

describe("the agent exec's run line (U-ht-1)", () => {
  it("U-ht-1: builds an agent line without --bare whose prompt comes from the task file on stdin", () => {
    const filter = ["python3", "-I", "-c", HIDDEN_TASK_RESULT_FILTER].map(shellQuote).join(" ");
    const quotedTask = hiddenTaskTarget(
      LESSON_DIR,
      KEY,
      { ...CHECK, task: "checks/it's/task.md" },
      SETTINGS,
    );

    const line = hiddenTaskTarget(LESSON_DIR, KEY, CHECK, SETTINGS).check.run;

    expect(line).toBe(
      [
        'r="$ACADEMY_GRADER_SCRATCH.hidden"',
        'chmod 700 "$r" && chmod -R u+rwX "$r" 2>/dev/null; rm -rf "$r"/* "$r"/.[!.]* "$r"/..?* 2>/dev/null; [ -z "$(ls -A "$r")" ] || exit 113',
        'cp -a . "$r/work" && cd "$r/work" || { chmod -R u+rwX "$r" 2>/dev/null; rm -rf "$r/work"; exit 114; }',
        "timeout -s KILL '1200' '/opt/claude/bin/claude' -p --output-format 'json' --permission-mode 'bypassPermissions' --max-budget-usd '8.00' --model 'claude-sonnet-5-5' --no-session-persistence < \"$ACADEMY_CHECKS_DIR\"/'hidden-change/task.md' > \"$ACADEMY_GRADER_SCRATCH/agent.json\" 2>/dev/null",
        "e=$?",
        `${filter} < "$ACADEMY_GRADER_SCRATCH/agent.json" 2>/dev/null`,
        "exit $e",
      ].join("\n"),
    );
    expect(line).not.toContain("--bare");
    expect(line).not.toMatch(/-p '/);
    expect(quotedTask.check.run).toContain(`< "$ACADEMY_CHECKS_DIR"/'it'\\''s/task.md' >`);
  });
});

describe("the agent's share of a short timeoutSec (U-ht-7)", () => {
  // GNU timeout reads '0' as no limit, so a floor of 0 would leave the agent unbounded (#669). 3 is the edge where
  // the floor already gives 1.
  it.each([1, 2, 3])("U-ht-7: gives the agent at least 1 s when timeoutSec is %i", (timeoutSec) => {
    const check = { ...CHECK, timeoutSec };

    const line = hiddenTaskTarget(LESSON_DIR, KEY, check, SETTINGS).check.run;

    expect(line).toContain("timeout -s KILL '1' '/opt/claude/bin/claude'");
  });
});

describe("the agent exec's outcome, one test per row of #39 table 1.3 (U-ht-2)", () => {
  it("U-ht-2: row 1 gives copy-failed for exit 114, whatever the stdout", () => {
    expect(agentOutcome(first(114, FINISHED.stdout))).toBe("copy-failed");
  });

  it("U-ht-2: row 2 gives agent-error for a cut stdout, even one holding a finished object", () => {
    expect(agentOutcome(first(0, FINISHED.stdout, true))).toBe("agent-error");
  });

  it("U-ht-2: row 3 gives budget-exhausted for a budget stop that also reads as an API error", () => {
    const budget =
      '{"subtype": "error_max_budget_usd", "is_error": true, "terminal_reason": "api_error"}';

    expect(agentOutcome(first(1, budget))).toBe("budget-exhausted");
  });

  it("U-ht-2: row 4 gives agent-error for the measured no-key result", () => {
    expect(agentOutcome(first(1, NO_KEY_FILTERED))).toBe("agent-error");
  });

  it("U-ht-2: row 5 gives finished for a success that is no error", () => {
    expect(agentOutcome(FINISHED)).toBe("finished");
  });

  it("U-ht-2: row 6 gives stopped for any other result, such as a turn limit", () => {
    expect(agentOutcome(first(1, '{"subtype": "error_max_turns", "is_error": true}'))).toBe(
      "stopped",
    );
  });

  it("U-ht-2: row 7 gives stopped for no result and exit 137", () => {
    expect(agentOutcome(first(137, ""))).toBe("stopped");
  });

  it("U-ht-2: row 8 gives agent-error for no result and any other exit", () => {
    expect(agentOutcome(first(1, ""))).toBe("agent-error");
  });
});

describe("the end line's object (U-ht-3)", () => {
  it("U-ht-3: keeps verify's stdout byte for byte inside the envelope", () => {
    const stdout = 'line "one"\n\\ tab\t \u00e9 \u{1F600} \u2028 end';

    const output = secondStep(stepAfter(FINISHED)).compose(first(1, stdout, true));

    expect(JSON.parse(output.stdout)).toEqual({
      agent: "finished",
      verify: { exitCode: 1, stdout, truncated: true },
    });
  });

  it("U-ht-3: equals ENVELOPE_FIXTURE", () => {
    const output = secondStep(stepAfter(FINISHED)).compose(
      first(1, "probe 3 failed: GET /bookings answered 500\n"),
    );

    expect(output.stdout).toBe(ENVELOPE_FIXTURE);
  });

  it("U-ht-3: replaces a key holding a quote and a backslash in verify's stdout before the envelope escapes it", () => {
    const key = 't39"fake\\key';
    const jsonForm = JSON.stringify(key).slice(1, -1);

    const output = secondStep(stepAfter(FINISHED, { ...SETTINGS, agentApiKey: key })).compose(
      first(1, `raw ${key} json ${jsonForm} end`),
    );

    for (const form of [key, jsonForm, JSON.stringify(jsonForm).slice(1, -1)]) {
      expect(output.stdout).not.toContain(form);
    }
    expect(JSON.parse(output.stdout)).toMatchObject({
      verify: { stdout: `raw ${REDACTION_MARKER} json ${REDACTION_MARKER} end` },
    });
  });
});

function filtered(input: string): Promise<{ stdout: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "python3",
      ["-I", "-c", HIDDEN_TASK_RESULT_FILTER],
      { encoding: "utf8" },
      (error, stdout) => {
        if (error !== null && typeof error.code !== "number") {
          reject(error);
          return;
        }
        resolve({ stdout, exitCode: error === null ? 0 : Number(error.code) });
      },
    );
    child.stdin?.end(input);
  });
}

describe("the CLI result's filter on python3 (U-ht-4)", () => {
  it("U-ht-4: reduces the CLI result to its four scalar keys", async () => {
    const measured = JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: true,
      duration_api_ms: 0,
      num_turns: 1,
      result: "Not logged in \u00b7 Please run /login",
      terminal_reason: "api_error",
      api_error_status: null,
      total_cost_usd: 0,
    });
    const long = JSON.stringify({ subtype: "x".repeat(65), is_error: { nested: true } });

    const results = await Promise.all([measured, "not json", "[1]", long].map(filtered));

    expect(results).toEqual([
      { stdout: `${NO_KEY_FILTERED}\n`, exitCode: 0 },
      { stdout: "", exitCode: 0 },
      { stdout: "", exitCode: 0 },
      { stdout: "{}\n", exitCode: 0 },
    ]);
  });
});

describe("the budget argument (U-ht-5)", () => {
  it("U-ht-5: prints the budget in whole cents rounded down, at least 0.01", () => {
    expect([1.13, 0.29, 8.009, 1e-7, 20].map(budgetArg)).toEqual([
      "1.13",
      "0.29",
      "8.00",
      "0.01",
      "20.00",
    ]);
  });
});

describe("the verify exec's run line (U-ht-6)", () => {
  it("U-ht-6: builds a verify line that makes the copy root private before it enters the copy", () => {
    const step = secondStep(stepAfter(FINISHED));

    expect(step.run).toBe(
      [
        'r="$ACADEMY_GRADER_SCRATCH.hidden"',
        'chmod 700 "$r" && cd -P "$r/work" && [ "$PWD" = "$r/work" ] || exit 112',
        `'python3' '-I' "$ACADEMY_CHECKS_DIR"/'verify_hidden.py'`,
        "v=$?",
        'cd / && chmod -R u+rwX "$r" 2>/dev/null; rm -rf "$r/work"',
        "exit $v",
      ].join("\n"),
    );
  });
});
