import { createHash } from "node:crypto";
import { type Check, type QuizFile, requiredCorrect } from "@academy/lesson-schema/schema";

// Scoring of a quiz (ADR-0007 as amended by #36, item 3). Pure: an exam's send path checks the answers
// before its transaction opens, and the decisions under the lesson lock grade them.

export type QuizCheck = Extract<Check, { kind: "quiz" }>;

export type QuizQuestion = QuizFile["questions"][number];

/** Option ids per question id. Canonical when it comes from canonicalAnswers. */
export type QuizAnswers = Readonly<Record<string, readonly string[]>>;

export interface QuizGrade {
  correctCount: number;
  questionCount: number;
  hasPassed: boolean;
  /** correctCount / questionCount, stored in check_results.score (0..1). */
  score: number;
}

/**
 * The sent option ids in the question's option order; null when they do not fit it: none, an id unknown
 * or sent twice, or other than one option on a single-choice question.
 */
export function canonicalOptions(question: QuizQuestion, sent: readonly string[]): string[] | null {
  if (sent.length === 0) return null;
  if (new Set(sent).size !== sent.length) return null;
  const optionIds = question.options.map((option) => option.id);
  if (sent.some((optionId) => !optionIds.includes(optionId))) return null;
  if (question.type === "single" && sent.length !== 1) return null;
  return optionIds.filter((optionId) => sent.includes(optionId));
}

/** The answer to one question; undefined also for an id that names an inherited key (`constructor`). */
export function answerTo(answers: QuizAnswers, questionId: string): readonly string[] | undefined {
  return Object.hasOwn(answers, questionId) ? answers[questionId] : undefined;
}

/**
 * The answers with every question of the quiz and, per question, the sent option ids in the quiz's option
 * order; null when they do not fit the quiz: a question unanswered or unknown, or options that do not fit
 * their question (canonicalOptions). A null writes nothing (state grid rows 9, 10).
 */
export function canonicalAnswers(quiz: QuizFile, answers: QuizAnswers): QuizAnswers | null {
  const questionIds = new Set(quiz.questions.map((question) => question.id));
  if (Object.keys(answers).some((questionId) => !questionIds.has(questionId))) return null;
  const canonical: Record<string, string[]> = {};
  for (const question of quiz.questions) {
    const optionIds = canonicalOptions(question, answerTo(answers, question.id) ?? []);
    if (optionIds === null) return null;
    canonical[question.id] = optionIds;
  }
  return canonical;
}

/** Whether two answer sets hold the same options per question, in any key or option order. */
export function sameAnswers(left: QuizAnswers, right: QuizAnswers): boolean {
  const leftIds = Object.keys(left).sort();
  const rightIds = Object.keys(right).sort();
  if (leftIds.join("\n") !== rightIds.join("\n")) return false;
  return leftIds.every((questionId) => {
    const a = [...(left[questionId] ?? [])].sort();
    const b = [...(right[questionId] ?? [])].sort();
    return a.length === b.length && a.every((optionId, index) => optionId === b[index]);
  });
}

/** Whether the sent options equal the question's correct set; no partial credit. */
export function isRightAnswer(question: QuizQuestion, sent: readonly string[]): boolean {
  return (
    sent.length === question.correct.length &&
    question.correct.every((optionId) => sent.includes(optionId))
  );
}

/**
 * sha256 over what grading reads: per question in order its id, type, option ids and correct ids. A
 * change of wording keeps it. Derived from the key, so it is never sent to the browser or logged.
 */
export function quizHashOf(quiz: QuizFile): string {
  const gradedShape = quiz.questions.map((question) => [
    question.id,
    question.type,
    question.options.map((option) => option.id),
    question.correct,
  ]);
  return createHash("sha256").update(JSON.stringify(gradedShape), "utf8").digest("hex");
}

/**
 * A question is correct when its sent options equal its correct set. The quiz passes when the correct count
 * reaches requiredCorrect, which by its definition is the same as a score of at least passScore.
 */
export function gradeAnswers(quiz: QuizFile, check: QuizCheck, answers: QuizAnswers): QuizGrade {
  const correctCount = quiz.questions.filter((question) =>
    isRightAnswer(question, answerTo(answers, question.id) ?? []),
  ).length;
  const questionCount = quiz.questions.length;
  return {
    correctCount,
    questionCount,
    hasPassed: correctCount >= requiredCorrect(check.passScore, questionCount),
    score: correctCount / questionCount,
  };
}
