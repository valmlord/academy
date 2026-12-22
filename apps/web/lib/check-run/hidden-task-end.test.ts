// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hiddenTaskEnd } from "./hidden-task-end";
import type { CheckEnd, GradedEnd } from "./result";

// W-ht: the mapping of the service's hidden-task object to the end the writer stores (#39 table 1.3).

/** The service's own fixture (services/workspace test/unit/checks/hidden-task.test.ts), copied verbatim. */
const ENVELOPE_FIXTURE =
  '{"agent":"finished","verify":{"exitCode":1,"stdout":"probe 3 failed: GET /bookings answered 500\\n","truncated":false}}';

const VERIFY = { exitCode: 3, stdout: "probe 2: wrong body\n", truncated: false };

function errorEnd(rawError: string): GradedEnd {
  return {
    end: "graded",
    status: "error",
    message: null,
    rawError,
    score: null,
    costUsd: null,
    isBudgetExhausted: false,
  };
}

const NO_RESULT = errorEnd("hidden-task: no-result");

const envelope = (agent: string, verify: object | null): string =>
  JSON.stringify({ agent, verify });

describe("hiddenTaskEnd maps the service's object by table 1.3", () => {
  it("W-ht-1 maps each agent token to its end", () => {
    const cases: { agent: string; verify: object | null; expected: CheckEnd }[] = [
      {
        agent: "finished",
        verify: VERIFY,
        expected: { end: "exit", exitCode: 3, stdout: "probe 2: wrong body\n" },
      },
      {
        agent: "stopped",
        verify: { ...VERIFY, exitCode: 0, stdout: "all probes passed\n" },
        expected: { end: "exit", exitCode: 0, stdout: "all probes passed\n" },
      },
      {
        agent: "budget-exhausted",
        verify: null,
        expected: {
          end: "graded",
          status: "failed",
          message: null,
          rawError: null,
          score: null,
          costUsd: null,
          isBudgetExhausted: true,
        },
      },
      { agent: "copy-failed", verify: null, expected: errorEnd("hidden-task: copy-failed") },
      { agent: "agent-error", verify: null, expected: errorEnd("hidden-task: agent-error") },
    ];

    const mapped = cases.map(({ agent, verify }) => hiddenTaskEnd(envelope(agent, verify)));
    const fixture = hiddenTaskEnd(ENVELOPE_FIXTURE);

    expect(mapped).toEqual(cases.map(({ expected }) => expected));
    expect(fixture).toEqual({
      end: "exit",
      exitCode: 1,
      stdout: "probe 3 failed: GET /bookings answered 500\n",
    });
  });

  it("W-ht-2 stores no-result for an envelope that breaks the verify-iff-runs rule", () => {
    const stdouts = [
      "",
      "not json",
      "[]",
      JSON.stringify({ agent: "finished" }),
      JSON.stringify({ agent: "finished", verify: VERIFY, extra: 1 }),
      envelope("finished", { ...VERIFY, extra: 1 }),
      envelope("finished", { ...VERIFY, exitCode: 1.5 }),
      envelope("unknown-token", null),
      envelope("budget-exhausted", VERIFY),
      envelope("copy-failed", VERIFY),
      envelope("stopped", null),
      envelope("finished", null),
    ];

    const mapped = stdouts.map(hiddenTaskEnd);

    expect(mapped).toEqual(stdouts.map(() => NO_RESULT));
  });
});
