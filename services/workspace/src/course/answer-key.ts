import { HIDDEN_DIR } from "@academy/lesson-schema/schema";
import { z } from "zod";
import { ChecksRefusedError, CourseFileError } from "../errors.js";
import { readCourseFile } from "./files.js";
import { parseYamlFile } from "./yaml.js";

// The answer-key format is not part of the lesson contract: the lesson schema's validator checks only that the
// `answers` file exists under checks/, so the service validates the key's content here.

/** What a `kind: bug-hunt` check gives the service: its answer key, relative to the lesson directory. */
export interface BugHuntAnswers {
  answers: string;
  minFound: number;
}

const lineNumber = z.number().int().positive();
const LineRanges = z.array(z.tuple([lineNumber, lineNumber])).min(1);

const AnswerKey = z.object({
  version: z.literal(1),
  // The grader reads this one name; a key naming another file would grade a file the task never asked for.
  report: z.literal("findings.json"),
  maxReports: z.number().int().positive(),
  maxDecoyHits: z.number().int().nonnegative(),
  categories: z.array(z.string().min(1)).min(1),
  bugs: z
    .array(
      z.object({
        id: z.string().min(1),
        file: z.string().min(1),
        lines: LineRanges,
        category: z.string().min(1),
        title: z.string().min(1),
        explanation: z.string().min(1),
      }),
    )
    .min(1),
  decoys: z.array(
    z.object({
      id: z.string().min(1),
      file: z.string().min(1),
      lines: LineRanges,
      lookalike: z.string().min(1),
      note: z.string().min(1),
    }),
  ),
});
type AnswerKey = z.infer<typeof AnswerKey>;

type LineRange = [number, number];

/** The `key.json` the grader reads: only what grading needs, so no title or explanation reaches the container. */
export interface GradingKey {
  version: 1;
  minFound: number;
  maxReports: number;
  maxDecoyHits: number;
  bugs: { file: string; lines: LineRange[]; category: string }[];
  decoys: { file: string; lines: LineRange[] }[];
}

const ANSWERS_OUTSIDE_CHECKS = "answers not under checks/";

/** A closed reason for the first rule the key breaks beyond its schema, or `undefined`. */
function semanticReason(key: AnswerKey, minFound: number): string | undefined {
  const categories = new Set(key.categories);
  for (const [index, bug] of key.bugs.entries()) {
    if (!categories.has(bug.category)) return `bugs.${index}.category: not a listed category`;
  }
  for (const [name, entries] of [
    ["bugs", key.bugs],
    ["decoys", key.decoys],
  ] as const) {
    for (const [index, entry] of entries.entries()) {
      const reversed = entry.lines.findIndex(([start, end]) => start > end);
      if (reversed !== -1) return `${name}.${index}.lines.${reversed}: start after end`;
    }
  }
  if (minFound > key.bugs.length) return "minFound: more than the bug count";
  if (key.maxReports < minFound) return "maxReports: less than minFound";
  return undefined;
}

function gradingKeyOf(key: AnswerKey, minFound: number): GradingKey {
  return {
    version: key.version,
    minFound,
    maxReports: key.maxReports,
    maxDecoyHits: key.maxDecoyHits,
    bugs: key.bugs.map(({ file, lines, category }) => ({ file, lines, category })),
    decoys: key.decoys.map(({ file, lines }) => ({ file, lines })),
  };
}

function isUnderChecks(answers: string): boolean {
  const segments = answers.split("/");
  return segments.length > 1 && segments[0] === HIDDEN_DIR;
}

async function readKeyValue(root: string, file: string): Promise<unknown> {
  try {
    return parseYamlFile(await readCourseFile(root, file), file);
  } catch (error) {
    if (error instanceof CourseFileError) throw new ChecksRefusedError(error.file, error.reason);
    throw error;
  }
}

/**
 * The lesson's answer key as the grader's `key.json` text, or `ChecksRefusedError`. Refusal reasons are closed
 * strings (a zod path and code, an index), never key text: a zod message can echo its input.
 */
export async function readGradingKey(
  root: string,
  lessonDir: string,
  bugHunt: BugHuntAnswers,
): Promise<string> {
  const file = `${lessonDir}/${bugHunt.answers}`;
  if (!isUnderChecks(bugHunt.answers)) throw new ChecksRefusedError(file, ANSWERS_OUTSIDE_CHECKS);
  const parsed = AnswerKey.safeParse(await readKeyValue(root, file));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const reason =
      issue === undefined ? "schema" : `schema: ${issue.path.map(String).join(".")} ${issue.code}`;
    throw new ChecksRefusedError(file, reason);
  }
  const reason = semanticReason(parsed.data, bugHunt.minFound);
  if (reason !== undefined) throw new ChecksRefusedError(file, reason);
  return JSON.stringify(gradingKeyOf(parsed.data, bugHunt.minFound));
}
