import { execFileSync } from "node:child_process";
import { chmod, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GradingKey, readGradingKey } from "../../../src/course/answer-key.js";
import { readCourseById } from "../../../src/course/lessons.js";
import { type GraderInput, resolveTestPython, runGrader } from "../../support/python-grader.js";

// Every run asserts an empty stderr: an uncaught exception exits 1 with an empty stdout, exactly like a
// correct "not passed", and only the traceback on stderr tells the two apart.

const REAL_COURSE = fileURLToPath(new URL("../../../../../course", import.meta.url));
const COURSE_ID = "ai-for-developers";
const REFERENCE_LESSON = "intro-context-planning";

const HEADER = "Ошибка формата (попытка не засчитывается):";
const PASS_LINE = "Пройдено: findings.json сверен с ключом ошибок.";
const PASSED = { status: 0, stdout: `${PASS_LINE}\n`, stderr: "" };
const NOT_PASSED = { status: 1, stdout: "", stderr: "" };
// The property runs spawn the interpreter once per case.
const PROPERTY_TIMEOUT_MS = 60_000;

function formatError(...lines: string[]): { status: number; stdout: string; stderr: string } {
  return { status: 3, stdout: `${[HEADER, ...lines].join("\n")}\n`, stderr: "" };
}

interface Finding {
  file: string;
  line: number;
  category: string;
  why: string;
}

function finding(file: string, line: number, category: string): Finding {
  return { file, line, category, why: "reason" };
}

// Bug 0 and bug 1 in a.md, bug 2 in b.md with two ranges; two decoys in a.md.
const BASE_KEY: GradingKey = {
  version: 1,
  minFound: 2,
  maxReports: 3,
  maxDecoyHits: 1,
  bugs: [
    { file: "a.md", lines: [[10, 12]], category: "x" },
    { file: "a.md", lines: [[20, 20]], category: "y" },
    {
      file: "b.md",
      lines: [
        [5, 7],
        [30, 31],
      ],
      category: "x",
    },
  ],
  decoys: [
    { file: "a.md", lines: [[40, 42]] },
    { file: "a.md", lines: [[50, 50]] },
  ],
};

// At load, not in beforeAll: vitest reports every test of a file whose beforeAll throws as skipped, and the
// file must fail without a skipped test when no interpreter qualifies.
const python = resolveTestPython();

function grade(findings: unknown, key: GradingKey = BASE_KEY): ReturnType<typeof runGrader> {
  return runGrader(python, { key: JSON.stringify(key), findings: JSON.stringify(findings) });
}

describe("the bug-hunt grader on a reference answer", () => {
  it("G1 passes the 00/04 reference findings against the key the service converts", async () => {
    const course = await readCourseById(REAL_COURSE, COURSE_ID);
    if (course === null) throw new Error(`the repo course root lists no ${COURSE_ID}`);
    const lesson = course.lesson(COURSE_ID, REFERENCE_LESSON);
    const check = lesson.commandChecks.find((candidate) => candidate.bugHunt !== undefined);
    if (check?.bugHunt === undefined) throw new Error(`${REFERENCE_LESSON} has no bug-hunt check`);
    const key = await readGradingKey(REAL_COURSE, lesson.lessonDir, check.bugHunt);
    const findings = await readFile(
      join(REAL_COURSE, lesson.lessonDir, "checks/reference/findings.json"),
    );

    const result = await runGrader(python, { key, findings });

    expect(result).toEqual(PASSED);
  });
});

describe("the bug-hunt grader's verdict", () => {
  it("G2 passes with minFound matching reports and fails one short, printing nothing", async () => {
    const enough = await grade([finding("a.md", 10, "x"), finding("a.md", 20, "y")]);
    const short = await grade([finding("a.md", 10, "x")]);

    expect(enough).toEqual(PASSED);
    expect(short).toEqual(NOT_PASSED);
  });

  it("G3 passes with maxReports reports and fails one over although enough match", async () => {
    const matching = [finding("a.md", 10, "x"), finding("a.md", 20, "y")];

    const atLimit = await grade([...matching, finding("a.md", 1, "x")]);
    const overLimit = await grade([...matching, finding("a.md", 1, "x"), finding("a.md", 2, "x")]);

    expect(atLimit).toEqual(PASSED);
    expect(overLimit).toEqual(NOT_PASSED);
  });

  describe("G4 decoys", () => {
    const key: GradingKey = { ...BASE_KEY, maxReports: 5 };
    const matching = [finding("a.md", 10, "x"), finding("a.md", 20, "y")];

    it("passes with maxDecoyHits decoy hits", async () => {
      const result = await grade([...matching, finding("a.md", 41, "x")], key);

      expect(result).toEqual(PASSED);
    });

    it("fails with one decoy hit over the limit", async () => {
      const result = await grade(
        [...matching, finding("a.md", 41, "x"), finding("a.md", 50, "y")],
        key,
      );

      expect(result).toEqual(NOT_PASSED);
    });

    it("counts a decoy hit whose category is in no key list", async () => {
      const result = await grade(
        [...matching, finding("a.md", 41, "x"), finding("a.md", 50, "not-a-category")],
        key,
      );

      expect(result).toEqual(NOT_PASSED);
    });

    it("does not count a decoy's line reported in another file", async () => {
      const result = await grade(
        [...matching, finding("a.md", 41, "x"), finding("b.md", 50, "y")],
        key,
      );

      expect(result).toEqual(PASSED);
    });
  });

  it("G5 does not match a report on the right file and line with another category", async () => {
    const result = await grade([finding("a.md", 10, "y"), finding("a.md", 20, "y")]);

    expect(result).toEqual(NOT_PASSED);
  });

  it("G6 does not match a report naming the bug's file another way", async () => {
    const result = await grade([finding("./a.md", 10, "x"), finding("a.md", 20, "y")]);

    expect(result).toEqual(NOT_PASSED);
  });

  it.each([
    { line: 10, expected: PASSED, where: "the range's first line passes" },
    { line: 12, expected: PASSED, where: "the range's last line passes" },
    { line: 9, expected: NOT_PASSED, where: "the line before the range fails" },
    { line: 13, expected: NOT_PASSED, where: "the line after the range fails" },
  ])("G7 bounds: $where", async ({ line, expected }) => {
    const result = await grade([finding("a.md", line, "x"), finding("a.md", 20, "y")]);

    expect(result).toEqual(expected);
  });

  it("G8 counts two reports in the two ranges of one bug as one found bug", async () => {
    const key: GradingKey = {
      ...BASE_KEY,
      bugs: [
        {
          file: "transcript.md",
          lines: [
            [125, 126],
            [180, 182],
          ],
          category: "lost-instruction",
        },
        { file: "transcript.md", lines: [[77, 79]], category: "bloat-tool-read" },
      ],
      decoys: [],
    };

    const result = await grade(
      [
        finding("transcript.md", 125, "lost-instruction"),
        finding("transcript.md", 180, "lost-instruction"),
      ],
      key,
    );

    expect(result).toEqual(NOT_PASSED);
  });

  it("G9 finds the maximum matching where the first fitting bug would leave a report unmatched", async () => {
    const key: GradingKey = {
      ...BASE_KEY,
      bugs: [
        { file: "a.md", lines: [[10, 20]], category: "c" },
        { file: "a.md", lines: [[15, 25]], category: "c" },
      ],
      decoys: [],
    };

    const result = await grade([finding("a.md", 15, "c"), finding("a.md", 12, "c")], key);

    expect(result).toEqual(PASSED);
  });

  it("G10 grades a report with an unknown category as not passed, not as a format error", async () => {
    const result = await grade([finding("a.md", 10, "unknown-category")]);

    expect(result).toEqual(NOT_PASSED);
  });
});

/** A findings run with no key.json, so a grader that opens the key before the format checks crashes. */
function gradeWithoutKey(
  findings: GraderInput["findings"],
  arrange?: GraderInput["arrange"],
): ReturnType<typeof runGrader> {
  return runGrader(python, { key: null, findings, arrange });
}

describe("the bug-hunt grader's format errors, decided before the key is opened", () => {
  it.each([
    {
      name: "no findings.json",
      findings: null,
      line: "findings.json не найден в корне рабочего места",
    },
    {
      name: "a file over 1 MiB",
      findings: Buffer.alloc(1024 * 1024 + 1, 0x20),
      line: "findings.json: файл больше 1 МиБ",
    },
    {
      name: "bytes that are not UTF-8",
      findings: Buffer.from([0x5b, 0xff, 0x5d]),
      line: "findings.json: файл не в кодировке UTF-8",
    },
    {
      name: "a JSON syntax error on line 3",
      findings: "[\n1,\n]",
      line: "findings.json: невалидный JSON (строка 3)",
    },
    {
      name: "NaN",
      findings: "[NaN]",
      line: "findings.json: недопустимое значение NaN: нужен строгий JSON",
    },
    {
      name: "Infinity",
      findings: "[Infinity]",
      line: "findings.json: недопустимое значение Infinity: нужен строгий JSON",
    },
    {
      name: "-Infinity",
      findings: "[-Infinity]",
      line: "findings.json: недопустимое значение -Infinity: нужен строгий JSON",
    },
    {
      name: "nesting too deep",
      findings: "[".repeat(100_000),
      line: "findings.json: невалидный JSON (слишком глубокая вложенность)",
    },
    {
      name: "an integer over the digit limit",
      findings: `[${"1".repeat(5000)}]`,
      line: "findings.json: невалидный JSON (слишком длинное число)",
    },
    { name: "a top-level object", findings: "{}", line: "findings: expected array" },
    {
      name: "an empty array",
      findings: "[]",
      line: "findings.json: пустой массив; добавьте хотя бы одну находку",
    },
    { name: "an element that is no object", findings: "[1]", line: "findings[0]: expected object" },
    {
      name: "an absent field",
      findings: JSON.stringify([{ line: 1, category: "c", why: "w" }]),
      line: "findings[0].file: missing",
    },
    {
      name: "a file that is no string",
      findings: JSON.stringify([{ file: 1, line: 1, category: "c", why: "w" }]),
      line: "findings[0].file: expected string",
    },
    {
      name: "a category that is no string",
      findings: JSON.stringify([{ file: "a.md", line: 1, category: null, why: "w" }]),
      line: "findings[0].category: expected string",
    },
    {
      name: "a why that is no string",
      findings: JSON.stringify([{ file: "a.md", line: 1, category: "c", why: [] }]),
      line: "findings[0].why: expected string",
    },
    {
      name: "a line that is null",
      findings: JSON.stringify([{ file: "a.md", line: null, category: "c", why: "w" }]),
      line: "findings[0].line: expected integer",
    },
  ])("G11 refuses $name with exit 3 and its line", async ({ findings, line }) => {
    const result = await gradeWithoutKey(findings);

    expect(result).toEqual(formatError(line));
  });

  it.each([
    {
      name: "a symbolic link",
      arrange: async ({ work }: { work: string }) => {
        await writeFile(join(work, "real.json"), "[]");
        await symlink("real.json", join(work, "findings.json"));
      },
      line: "findings.json: символическая ссылка; нужен обычный файл",
    },
    {
      name: "a directory",
      arrange: async ({ work }: { work: string }) => {
        await mkdir(join(work, "findings.json"));
      },
      line: "findings.json: не обычный файл; нужен обычный файл",
    },
    {
      name: "a FIFO",
      arrange: async ({ work }: { work: string }) => {
        execFileSync("mkfifo", [join(work, "findings.json")]);
      },
      line: "findings.json: не обычный файл; нужен обычный файл",
    },
    {
      name: "a file the grader may not read",
      arrange: async ({ work }: { work: string }) => {
        await writeFile(join(work, "findings.json"), "[]");
        await chmod(join(work, "findings.json"), 0o000);
      },
      line: "findings.json: не удалось прочитать файл; проверьте права (например chmod 644 findings.json)",
    },
  ])("G11 refuses $name with exit 3 and its line", async ({ arrange, line }) => {
    const result = await gradeWithoutKey(null, arrange);

    expect(result).toEqual(formatError(line));
  });

  it("G12 refuses the starter's empty array although the key is present", async () => {
    const result = await grade([]);

    expect(result).toEqual(
      formatError("findings.json: пустой массив; добавьте хотя бы одну находку"),
    );
  });

  it("G13 refuses a link to the key and a directory named findings.json", async () => {
    const key = JSON.stringify(BASE_KEY);

    const link = await runGrader(python, {
      key,
      findings: null,
      arrange: ({ work }) => symlink("../checks/key.json", join(work, "findings.json")),
    });
    const directory = await runGrader(python, {
      key,
      findings: null,
      arrange: async ({ work }) => {
        await mkdir(join(work, "findings.json"));
      },
    });

    expect(link).toEqual(formatError("findings.json: символическая ссылка; нужен обычный файл"));
    expect(directory).toEqual(formatError("findings.json: не обычный файл; нужен обычный файл"));
  });

  it("G14 lists 20 element errors and one line counting the rest", async () => {
    const result = await gradeWithoutKey(JSON.stringify(Array.from({ length: 25 }, () => 1)));

    expect(result).toEqual(
      formatError(
        ...Array.from({ length: 20 }, (_, index) => `findings[${index}]: expected object`),
        "findings.json: ещё ошибок формата: 5",
      ),
    );
  });

  it.each([
    { name: "true", line: "true" },
    { name: "77.0", line: "77.0" },
    { name: 'the string "77"', line: '"77"' },
  ])("G15 refuses a line given as $name", async ({ line }) => {
    const findings = `[{"file": "a.md", "line": ${line}, "category": "x", "why": "w"}]`;

    const result = await gradeWithoutKey(findings);

    expect(result).toEqual(formatError("findings[0].line: expected integer"));
  });
});

// A small key with overlapping ranges, so the matching has real choices to make.
const PROPERTY_FILES = ["a.md", "b.md"] as const;
const PROPERTY_CATEGORIES = ["x", "y", "z"] as const;
const PROPERTY_KEY: GradingKey = {
  version: 1,
  minFound: 2,
  maxReports: 5,
  maxDecoyHits: 1,
  bugs: [
    { file: "a.md", lines: [[3, 8]], category: "x" },
    { file: "a.md", lines: [[6, 12]], category: "x" },
    {
      file: "a.md",
      lines: [
        [10, 15],
        [20, 22],
      ],
      category: "y",
    },
    { file: "b.md", lines: [[1, 5]], category: "z" },
    { file: "b.md", lines: [[4, 9]], category: "z" },
  ],
  decoys: [
    { file: "a.md", lines: [[25, 27]] },
    { file: "b.md", lines: [[12, 14]] },
  ],
};

function inRanges(line: number, ranges: readonly (readonly [number, number])[]): boolean {
  return ranges.some(([start, end]) => start <= line && line <= end);
}

/** The most bugs any assignment of distinct bugs to reports can match, by trying every assignment. */
function bruteForceMatched(reports: readonly Finding[], key: GradingKey): number {
  const fitting = reports.map((report) =>
    key.bugs.flatMap((bug, index) =>
      bug.file === report.file &&
      bug.category === report.category &&
      inRanges(report.line, bug.lines)
        ? [index]
        : [],
    ),
  );
  const best = (reportIndex: number, used: ReadonlySet<number>): number => {
    if (reportIndex === reports.length) return 0;
    let most = best(reportIndex + 1, used);
    for (const bug of fitting[reportIndex] ?? []) {
      if (!used.has(bug)) most = Math.max(most, 1 + best(reportIndex + 1, new Set([...used, bug])));
    }
    return most;
  };
  return best(0, new Set());
}

function modelPasses(reports: readonly Finding[], key: GradingKey): boolean {
  if (reports.length > key.maxReports) return false;
  const decoyHits = reports.filter((report) =>
    key.decoys.some((decoy) => decoy.file === report.file && inRanges(report.line, decoy.lines)),
  ).length;
  if (decoyHits > key.maxDecoyHits) return false;
  return bruteForceMatched(reports, key) >= key.minFound;
}

describe("the bug-hunt grader's properties", () => {
  it(
    "P1 answers any JSON value with exit 0, a silent exit 1 or a format error, never a crash",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.jsonValue(), async (value) => {
          const result = await grade(value);

          expect(result.stderr).toBe("");
          expect([0, 1, 3]).toContain(result.status);
          if (result.status === 0) expect(result.stdout).toBe(`${PASS_LINE}\n`);
          if (result.status === 1) expect(result.stdout).toBe("");
          if (result.status === 3) expect(result.stdout.startsWith(`${HEADER}\n`)).toBe(true);
        }),
        { numRuns: 50 },
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    "P2 gives the verdict of a brute-force model on random report lists",
    async () => {
      const report = fc.record({
        file: fc.constantFrom(...PROPERTY_FILES),
        line: fc.integer({ min: 1, max: 30 }),
        category: fc.constantFrom(...PROPERTY_CATEGORIES),
        why: fc.constant("reason"),
      });
      await fc.assert(
        fc.asyncProperty(fc.array(report, { minLength: 1, maxLength: 7 }), async (reports) => {
          const result = await grade(reports, PROPERTY_KEY);

          expect(result).toEqual(modelPasses(reports, PROPERTY_KEY) ? PASSED : NOT_PASSED);
        }),
        { numRuns: 100 },
      );
    },
    PROPERTY_TIMEOUT_MS,
  );
});
