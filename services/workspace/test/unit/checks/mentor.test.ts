import { execFileSync } from "node:child_process";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MENTOR_CLI,
  MENTOR_MAX_TURNS,
  MENTOR_TIMEOUT_SECONDS,
  MENTOR_VERDICT_FIELDS,
  MENTOR_VERDICT_SCHEMA,
  mentorRun,
  shellQuote,
} from "../../../src/checks/mentor.js";
import type { RubricCheck } from "../../../src/course/lessons.js";

// U-m1 and U-m2: the quoting helper against a real /bin/sh, and the flags of the mentor's run line.

const RUBRIC_CHECK: RubricCheck = {
  id: "plan-rubric",
  rubric: "checks/rubric-plan.md",
  artifacts: ["plan.md", "docs/**/*.md"],
};
const SETTINGS = { model: "claude-sonnet-5-5", budgetUsd: "1.00" };

/** What `/bin/sh` prints for `printf %s <word>`: the value the shell read the word as. */
function shellReads(word: string): string {
  return execFileSync("/bin/sh", ["-c", `printf %s ${word}`], { encoding: "utf8" });
}

/** The characters a shell treats specially, so a sample holds several of them rather than one in a hundred. */
const shellSpecial = fc.constantFrom(
  "'",
  '"',
  "\\",
  "$",
  "`",
  "\n",
  " ",
  "*",
  "!",
  ";",
  "&",
  "a",
  "\u044f",
);

// No argv can carry U+0000 (execve ends a string there), so no shell ever reads one and the property leaves it out.
const shellText = fc
  .oneof(
    fc.string({ unit: "grapheme" }),
    fc.string({ unit: "binary-ascii" }),
    fc.string({ unit: shellSpecial }),
  )
  .filter((value) => !value.includes("\0"));

/** Every flag of the measured run line (CLI 2.1.311), each expected exactly once. */
const MEASURED_FLAGS = [
  "-p",
  "--bare",
  "--strict-mcp-config",
  "--add-dir",
  "--output-format",
  "--json-schema",
  "--max-budget-usd",
  "--max-turns",
  "--model",
  "--tools",
  "--disallowedTools",
  "--no-session-persistence",
];

/** The words of the run line as `/bin/sh` splits them, read back by a shell that prints one per line. */
function runLineWords(run: string): string[] {
  const words = run.replace(/^cd "\$ACADEMY_GRADER_SCRATCH" && exec /, "");
  const printed = execFileSync("/bin/sh", ["-c", `printf '%s\\0' ${words}`], { encoding: "utf8" });
  return printed.split("\0").slice(0, -1);
}

describe("shellQuote (U-m1)", () => {
  it("is read back by /bin/sh as the value it quoted, for any string without NUL", () => {
    fc.assert(
      fc.property(shellText, (value) => {
        expect(shellReads(shellQuote(value))).toBe(value);
      }),
    );
  });

  it("keeps a quote, a dollar, a backtick and a newline literal", () => {
    const value = "it's $HOME `id` \\ \n end";

    expect(shellReads(shellQuote(value))).toBe(value);
  });
});

describe("mentorRun (U-m2)", () => {
  it("starts in the slot dir and runs the image's CLI when no cli is given", () => {
    const target = mentorRun(RUBRIC_CHECK, SETTINGS);

    expect(target.run.startsWith('cd "$ACADEMY_GRADER_SCRATCH" && exec ')).toBe(true);
    expect(runLineWords(target.run)[0]).toBe(MENTOR_CLI[0]);
    expect(MENTOR_CLI).toEqual(["/opt/claude/bin/claude"]);
  });

  it("holds every measured flag exactly once", () => {
    const words = runLineWords(mentorRun(RUBRIC_CHECK, SETTINGS).run);

    for (const flag of MEASURED_FLAGS) {
      expect(
        words.filter((word) => word === flag),
        flag,
      ).toHaveLength(1);
    }
  });

  it("gives each valued flag its value, the work dir only behind --add-dir", () => {
    const words = runLineWords(mentorRun(RUBRIC_CHECK, SETTINGS).run);
    const valueOf = (flag: string): string | undefined => words[words.indexOf(flag) + 1];

    expect(valueOf("--add-dir")).toBe("/workspace/home/work");
    expect(valueOf("--output-format")).toBe("json");
    expect(JSON.parse(valueOf("--json-schema") ?? "")).toEqual(MENTOR_VERDICT_SCHEMA);
    expect(valueOf("--max-budget-usd")).toBe("1.00");
    expect(valueOf("--max-turns")).toBe(String(MENTOR_MAX_TURNS));
    expect(valueOf("--model")).toBe("claude-sonnet-5-5");
    expect(valueOf("--tools")).toBe("Read,Glob,Grep");
    expect(valueOf("--disallowedTools")).toBe("mcp__*");
    expect(valueOf("-p")).toContain("checks/rubric-plan.md");
    expect(valueOf("-p")).toContain(JSON.stringify(RUBRIC_CHECK.artifacts));
  });

  it("holds no key-shaped value and never sets the --add-dir CLAUDE.md switch", () => {
    const { run } = mentorRun(RUBRIC_CHECK, SETTINGS);

    expect(run).not.toContain("ANTHROPIC");
    expect(run).not.toMatch(/sk-ant-/);
    expect(run).not.toContain("CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD");
  });

  it("runs an injected cli in place of the image's", () => {
    const words = runLineWords(
      mentorRun(RUBRIC_CHECK, { ...SETTINGS, cli: ["/bin/sh", "/tmp/fake claude"] }).run,
    );

    expect(words.slice(0, 2)).toEqual(["/bin/sh", "/tmp/fake claude"]);
    expect(words).not.toContain(MENTOR_CLI[0]);
  });

  it("keeps the check id and uses the service's timeout", () => {
    const target = mentorRun(RUBRIC_CHECK, SETTINGS);

    expect(target.id).toBe("plan-rubric");
    expect(target.timeoutSec).toBe(MENTOR_TIMEOUT_SECONDS);
    expect(MENTOR_TIMEOUT_SECONDS).toBe(600);
  });
});

describe("the verdict schema", () => {
  it("has exactly the three contract fields, all required, nothing else", () => {
    expect(Object.keys(MENTOR_VERDICT_SCHEMA.properties)).toEqual(["passed", "score", "feedback"]);
    expect(MENTOR_VERDICT_SCHEMA.required).toEqual([...MENTOR_VERDICT_FIELDS]);
    expect(MENTOR_VERDICT_SCHEMA.additionalProperties).toBe(false);
  });
});
