/**
 * Lesson contract (ADR-0001). The ONLY definition of the course format.
 * The content team produces files that match it; the platform reads them through it.
 * Changing it requires an ADR update and migrating every lesson under course/.
 */
import { z } from "zod";

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase-kebab-case");
const dirName = z
  .string()
  .regex(/^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/, "NN-kebab-case directory name");
const relPath = z
  .string()
  .min(1)
  .refine(
    (p) => !p.startsWith("/") && !p.split("/").includes(".."),
    "relative path inside the lesson",
  );
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

export const Status = z.enum(["planned", "draft", "ready"]);
export type Status = z.infer<typeof Status>;

export const Source = z.object({
  title: z.string().min(1),
  url: z.string().url(),
  checkedAt: isoDate,
});

/**
 * Most scored submissions a bug-hunt check may allow. #15 section 2.5.6 item 6 shows score-only feedback
 * safe only within 3 scored submissions, and every guessing rate in that design is computed for this
 * number, so raising it needs a new analysis and a change of ADR-0001 item 8, not a YAML edit.
 */
export const SCORE_ONLY_SUBMISSION_CAP = 3;

/**
 * Most scored submissions a quiz check may allow (ADR-0015 item 5). Every guessing rate of ADR-0015 is
 * computed for this number, so changing it needs the rates recomputed and a change of ADR-0015
 * (item 10), not a YAML edit. The rates hold for quizzes of more than 12 questions; the web app gives a
 * shorter quiz any number of attempts and ignores its limit, which a ready lesson still declares.
 */
export const QUIZ_SUBMISSION_CAP = 3;

// Strict so that a typo inside the block (`maxFaild`) is an error at every status, never a silent "no cap".
const Attempts = z.strictObject({
  limit: z.number().int().positive().optional(),
  mentorAfter: z.number().int().positive().optional(),
});

const checkBase = {
  id: slug,
  title: z.string().min(1),
  weight: z.number().positive().default(1),
  attempts: Attempts.optional(),
};

export const Check = z.discriminatedUnion("kind", [
  z.object({
    ...checkBase,
    kind: z.literal("quiz"),
    file: relPath,
    passScore: z.number().min(0).max(1),
  }),
  z.object({
    ...checkBase,
    kind: z.literal("command"),
    run: z.string().min(1),
    timeoutSec: z.number().int().positive().max(1800),
  }),
  z.object({
    ...checkBase,
    kind: z.literal("rubric"),
    rubric: relPath,
    artifacts: z.array(z.string().min(1)).min(1),
    passScore: z.number().min(0).max(1),
  }),
  z.object({
    ...checkBase,
    kind: z.literal("hidden-task"),
    task: relPath,
    verify: relPath,
    timeoutSec: z.number().int().positive().max(3600),
    budgetUsd: z.number().positive().max(20),
  }),
  z.object({
    ...checkBase,
    kind: z.literal("bug-hunt"),
    answers: relPath,
    minFound: z.number().int().positive(),
  }),
]);
export type Check = z.infer<typeof Check>;

/** An input that `requiredCorrect` cannot turn into a required count. */
export class InvalidQuizThresholdInputError extends Error {
  readonly field: "passScore" | "questionCount";
  readonly value: number;

  constructor(field: "passScore" | "questionCount", value: number) {
    super(
      field === "questionCount"
        ? `questionCount must be a positive safe integer, got ${String(value)}`
        : `passScore must be a finite number from 0 to 1, got ${String(value)}`,
    );
    this.name = "InvalidQuizThresholdInputError";
    this.field = field;
    this.value = value;
  }
}

/**
 * The number of correct answers a quiz check requires: the smallest integer K from 0 to
 * `questionCount` with `K / questionCount >= passScore`, evaluated with exactly that comparison.
 *
 * This is the server's own rule. The quiz server (#36) imports this function, and content:validate
 * compares the count task.md states with it, so the page header and the lesson text cannot drift.
 *
 * K is found by walking upward, never by rounding `passScore * questionCount`: the product carries
 * the rounding error of doubles. 0.28 * 25 is 7.000000000000001, so ceil asks for 8, while
 * 7 / 25 >= 0.28 already holds.
 *
 * @throws InvalidQuizThresholdInputError when `questionCount` is not a positive safe integer, or
 * `passScore` is not a finite number from 0 to 1. A quiz without questions has no required count;
 * the caller reports that state itself.
 */
export function requiredCorrect(passScore: number, questionCount: number): number {
  if (!Number.isSafeInteger(questionCount) || questionCount < 1)
    throw new InvalidQuizThresholdInputError("questionCount", questionCount);
  if (!Number.isFinite(passScore) || passScore < 0 || passScore > 1)
    throw new InvalidQuizThresholdInputError("passScore", passScore);
  for (let correct = 0; correct < questionCount; correct++) {
    if (correct / questionCount >= passScore) return correct;
  }
  // At K = questionCount the share is exactly 1, which every passScore in [0, 1] reaches.
  return questionCount;
}

/**
 * The one file name a quiz check may use, at the lesson root. The web ships exactly this file of a lesson
 * with a quiz check to its server (ADR-0009 as amended by #36), so a second name would not reach it.
 */
export const QUIZ_FILE = "quiz.yaml";

function firstDuplicate(values: readonly string[]): string | undefined {
  return values.find((value, index) => values.indexOf(value) !== index);
}

const QuizOption = z.strictObject({ id: slug, text: z.string().min(1) });

export const QuizQuestion = z
  .strictObject({
    id: slug,
    type: z.enum(["single", "multiple"]),
    prompt: z.string().min(1),
    options: z.array(QuizOption).min(2),
    correct: z.array(slug).min(1),
    explanation: z.string().min(1),
  })
  .superRefine((question, ctx) => {
    const optionIds = question.options.map((option) => option.id);
    const duplicateOption = firstDuplicate(optionIds);
    if (duplicateOption !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: `duplicate option id "${duplicateOption}"`,
      });
    }
    question.correct.forEach((id, index) => {
      if (!optionIds.includes(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["correct", index],
          message: `correct "${id}" is no option id`,
        });
      }
    });
    const duplicateCorrect = firstDuplicate(question.correct);
    if (duplicateCorrect !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["correct"],
        message: `duplicate correct id "${duplicateCorrect}"`,
      });
    }
    if (question.type === "single" && question.correct.length !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["correct"],
        message: `single needs exactly one correct, got ${question.correct.length}`,
      });
    }
  });
export type QuizQuestion = z.infer<typeof QuizQuestion>;

/**
 * The shape of the quiz file of a quiz check (ADR-0001 item 6 as amended by #36), which the web also parses
 * at run time for every lesson. A `multiple` question with one correct option is a valid shape; the key
 * format the quiz rates assume (4 options, a `multiple` key of 2 or 3) is checked for ready lessons by
 * content:validate (`quizKeyFormatIssues`, ADR-0015 item 8), not here.
 */
export const QuizFile = z
  .strictObject({
    version: z.literal(1),
    questions: z.array(QuizQuestion).min(1),
  })
  .superRefine((quiz, ctx) => {
    const duplicate = firstDuplicate(quiz.questions.map((question) => question.id));
    if (duplicate !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["questions"],
        message: `duplicate question id "${duplicate}"`,
      });
    }
  });
export type QuizFile = z.infer<typeof QuizFile>;

interface SubmissionLimitRule {
  readonly cap: number;
  readonly source: string;
}

// The kinds whose checks give score-only feedback: their limit is capped at every status and must be
// declared in ready lessons. Quiz and bug-hunt cite different ADRs so that each can change without the other.
const SUBMISSION_LIMIT_RULES: Partial<Record<Check["kind"], SubmissionLimitRule>> = {
  quiz: { cap: QUIZ_SUBMISSION_CAP, source: "ADR-0015 item 5" },
  "bug-hunt": { cap: SCORE_ONLY_SUBMISSION_CAP, source: "ADR-0001 item 8" },
};

export const LessonType = z.enum([
  "theory",
  "quiz",
  "artifact",
  "agent-eval",
  "bug-hunt",
  "project",
]);

export const Lesson = z
  .object({
    id: slug,
    title: z.string().min(1),
    type: LessonType,
    outcomes: z.array(z.string().min(1)).min(1),
    estimatedMinutes: z.number().int().positive().max(600),
    status: Status,
    prerequisites: z.array(slug).default([]),
    sources: z.array(Source).default([]),
    workspace: z
      .object({
        image: z.string().min(1).default("academy-workspace:dev"),
        starter: relPath.default("starter"),
      })
      .optional(),
    checks: z.array(Check).default([]),
  })
  .superRefine((l, ctx) => {
    if (l.status === "ready") {
      if (l.sources.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["sources"],
          message: "ready lessons need at least one source",
        });
      }
      if (l.type !== "theory" && l.checks.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["checks"],
          message: "ready practice lessons need checks",
        });
      }
      l.checks.forEach((c, index) => {
        const rule = SUBMISSION_LIMIT_RULES[c.kind];
        if (rule !== undefined && c.attempts?.limit === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["checks", index, "attempts"],
            message: `check "${c.id}" (${c.kind}): ready lessons need attempts.limit for ${c.kind} checks (${rule.source})`,
          });
        }
      });
    }
    const needsWorkspace = l.checks.some((c) => c.kind === "command" || c.kind === "hidden-task");
    if (needsWorkspace && !l.workspace) {
      ctx.addIssue({
        code: "custom",
        path: ["workspace"],
        message: "command/hidden-task checks need a workspace",
      });
    }
    l.checks.forEach((c, index) => {
      const limit = c.attempts?.limit;
      const mentorAfter = c.attempts?.mentorAfter;
      if (limit !== undefined && mentorAfter !== undefined && mentorAfter >= limit) {
        ctx.addIssue({
          code: "custom",
          path: ["checks", index, "attempts", "mentorAfter"],
          message: `check "${c.id}": mentorAfter (${mentorAfter}) must be below limit (${limit}), the check closes at its limit`,
        });
      }
      const rule = SUBMISSION_LIMIT_RULES[c.kind];
      if (rule !== undefined && limit !== undefined && limit > rule.cap) {
        ctx.addIssue({
          code: "custom",
          path: ["checks", index, "attempts", "limit"],
          message: `check "${c.id}" (${c.kind}): attempts.limit (${limit}) is above ${rule.cap}, the most scored submissions a ${c.kind} check may allow (${rule.source})`,
        });
      }
    });
    const ids = l.checks.map((c) => c.id);
    const dup = ids.find((id, i) => ids.indexOf(id) !== i);
    if (dup)
      ctx.addIssue({ code: "custom", path: ["checks"], message: `duplicate check id: ${dup}` });
  });
export type Lesson = z.infer<typeof Lesson>;

export const Module = z.object({
  id: slug,
  title: z.string().min(1),
  summary: z.string().min(1),
  outcomes: z.array(z.string().min(1)).default([]),
  status: Status,
  lessons: z.array(dirName).default([]),
});
export type Module = z.infer<typeof Module>;

export const Course = z.object({
  id: slug,
  title: z.string().min(1),
  description: z.string().min(1),
  modules: z.array(dirName).min(1),
});
export type Course = z.infer<typeof Course>;

/** Files a lesson directory must contain, by status. */
export const REQUIRED_LESSON_FILES: Record<Status, string[]> = {
  planned: ["lesson.yaml"],
  draft: ["lesson.yaml", "theory.md"],
  ready: ["lesson.yaml", "theory.md", "task.md"],
};

/** Directory with grader material. Must never be referenced from the learner-visible side. */
export const HIDDEN_DIR = "checks";
