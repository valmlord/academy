import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checksTarReader } from "../../../src/checks/runner.js";
import { readGradingKey } from "../../../src/course/answer-key.js";
import type { CommandCheck } from "../../../src/course/lessons.js";
import { ChecksRefusedError } from "../../../src/errors.js";
import { tarEntries } from "../../support/tar-fixture.js";

const REAL_COURSE = fileURLToPath(new URL("../../../../../course", import.meta.url));
const REFERENCE_LESSON_DIR = "ai-for-developers/00-introduction/04-context-and-planning";
const REFERENCE_ANSWERS = { answers: "checks/bugs.yaml", minFound: 5 };

interface YamlRanged {
  file: string;
  lines: [number, number][];
}

describe("readGradingKey on the 00/04 key", () => {
  it("K1 keeps only what grading reads, in key order, with the lesson's minFound", async () => {
    const yaml: {
      maxReports: number;
      maxDecoyHits: number;
      bugs: (YamlRanged & { category: string })[];
      decoys: YamlRanged[];
    } = parse(await readFile(join(REAL_COURSE, REFERENCE_LESSON_DIR, "checks/bugs.yaml"), "utf8"));

    const text = await readGradingKey(REAL_COURSE, REFERENCE_LESSON_DIR, REFERENCE_ANSWERS);

    const key: unknown = JSON.parse(text);
    expect(key).toEqual({
      version: 1,
      minFound: 5,
      maxReports: yaml.maxReports,
      maxDecoyHits: yaml.maxDecoyHits,
      bugs: yaml.bugs.map(({ file, lines, category }) => ({ file, lines, category })),
      decoys: yaml.decoys.map(({ file, lines }) => ({ file, lines })),
    });
    expect(Object.keys(key ?? {})).toEqual([
      "version",
      "minFound",
      "maxReports",
      "maxDecoyHits",
      "bugs",
      "decoys",
    ]);
    expect(yaml.bugs).toHaveLength(6);
    expect(yaml.decoys.length).toBeGreaterThan(0);
    for (const name of [
      "title",
      "explanation",
      "note",
      "lookalike",
      "id",
      "report",
      "categories",
    ]) {
      expect(text).not.toContain(`"${name}"`);
    }
  });
});

const LESSON_DIR = "lesson";
// Text that a refusal must never quote: it stands for a title, a category or a value of the key.
const MARKER = "marker-from-the-key";

function keyYaml(overrides: Record<string, string> = {}): string {
  const fields: Record<string, string> = {
    version: "1",
    report: "findings.json",
    maxReports: "3",
    maxDecoyHits: "1",
    categories: "[x, y]",
    bugs: `\n  - { id: b1, file: a.md, lines: [[1, 2]], category: x, title: ${MARKER}, explanation: e }\n  - { id: b2, file: a.md, lines: [[5, 5]], category: y, title: t, explanation: e }`,
    decoys: `\n  - { id: d1, file: a.md, lines: [[9, 9]], lookalike: x, note: ${MARKER} }`,
    ...overrides,
  };
  return `${Object.entries(fields)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n")}\n`;
}

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "wks-answer-key-"));
  await mkdir(join(root, LESSON_DIR, "checks"), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function refusalOf(
  yaml: string | null,
  answers = { answers: "checks/bugs.yaml", minFound: 2 },
): Promise<ChecksRefusedError> {
  if (yaml !== null) await writeFile(join(root, LESSON_DIR, "checks/bugs.yaml"), yaml);
  try {
    await readGradingKey(root, LESSON_DIR, answers);
  } catch (error) {
    if (error instanceof ChecksRefusedError) return error;
    throw error;
  }
  throw new Error("readGradingKey accepted the key");
}

describe("readGradingKey refusals", () => {
  it("accepts the synthetic key the refusal rows start from", async () => {
    await writeFile(join(root, LESSON_DIR, "checks/bugs.yaml"), keyYaml());

    const text = await readGradingKey(root, LESSON_DIR, {
      answers: "checks/bugs.yaml",
      minFound: 2,
    });

    expect(JSON.parse(text)).toMatchObject({ minFound: 2, maxReports: 3 });
  });

  it.each([
    { name: "a missing key file", yaml: null, reason: "missing" },
    { name: "invalid YAML", yaml: "bugs: [\n", reason: "invalid YAML at line 2" },
    {
      name: "a field of the wrong type",
      yaml: keyYaml({ maxReports: `"${MARKER}"` }),
      reason: "schema: maxReports invalid_type",
    },
    {
      name: "a report other than findings.json",
      yaml: keyYaml({ report: "other.json" }),
      reason: "schema: report invalid_value",
    },
    {
      name: "a bug category not listed in categories",
      yaml: keyYaml({ categories: "[y]" }),
      reason: "bugs.0.category: not a listed category",
    },
    {
      name: "a bug range that starts after it ends",
      yaml: keyYaml({
        bugs: "\n  - { id: b1, file: a.md, lines: [[1, 2], [4, 3]], category: x, title: t, explanation: e }\n  - { id: b2, file: a.md, lines: [[5, 5]], category: y, title: t, explanation: e }",
      }),
      reason: "bugs.0.lines.1: start after end",
    },
    {
      name: "a decoy range that starts after it ends",
      yaml: keyYaml({
        decoys: "\n  - { id: d1, file: a.md, lines: [[9, 8]], lookalike: x, note: n }",
      }),
      reason: "decoys.0.lines.0: start after end",
    },
  ])("K2 refuses $name with a reason that quotes nothing from the key", async (row) => {
    const error = await refusalOf(row.yaml);

    expect(error.path).toBe(`${LESSON_DIR}/checks/bugs.yaml`);
    expect(error.reason).toBe(row.reason);
    expect(error.reason).not.toContain(MARKER);
    expect(error.message).not.toContain(MARKER);
  });

  it("K2 refuses a minFound above the key's bug count", async () => {
    const error = await refusalOf(keyYaml({ maxReports: "5" }), {
      answers: "checks/bugs.yaml",
      minFound: 3,
    });

    expect(error.reason).toBe("minFound: more than the bug count");
  });

  it("K2 refuses a maxReports below minFound", async () => {
    const error = await refusalOf(keyYaml({ maxReports: "1" }));

    expect(error.reason).toBe("maxReports: less than minFound");
  });

  it("K2 refuses an answers path outside checks/ before reading it", async () => {
    await writeFile(join(root, LESSON_DIR, "bugs.yaml"), keyYaml());

    const error = await refusalOf(null, { answers: "bugs.yaml", minFound: 2 });

    expect([error.path, error.reason]).toEqual([
      `${LESSON_DIR}/bugs.yaml`,
      "answers not under checks/",
    ]);
  });
});

describe("checksTarReader for a bug-hunt check", () => {
  const bugHuntCheck: CommandCheck = {
    id: "context-bug-hunt",
    run: "unused",
    timeoutSec: 30,
    bugHunt: REFERENCE_ANSWERS,
  };
  const commandCheck: CommandCheck = { id: "plan-structure", run: "unused", timeoutSec: 30 };

  it("K3 ships only the grader and key.json, mode 0644, never the lesson's checks/", async () => {
    const read = checksTarReader(REAL_COURSE);

    const bugHunt = await tarEntries(await read(REFERENCE_LESSON_DIR, bugHuntCheck, null, null));
    const command = await tarEntries(await read(REFERENCE_LESSON_DIR, commandCheck, null, null));

    expect(bugHunt.map(({ header }) => [header.name, header.type, header.mode])).toEqual([
      ["bug_hunt.py", "file", 0o644],
      ["key.json", "file", 0o644],
    ]);
    expect(bugHunt[1]?.content.toString("utf8")).toBe(
      await readGradingKey(REAL_COURSE, REFERENCE_LESSON_DIR, REFERENCE_ANSWERS),
    );
    expect(command.map(({ header }) => header.name)).toContain("bugs.yaml");
  });
});
