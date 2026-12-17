import type { QuizFile } from "@academy/lesson-schema/schema";
import type { QuizCheck } from "@/lib/quiz/grade";

// Small quizzes for the unit tests of lib/quiz: questions with options a, b, c and the given correct ids.

export function quizCheckOf(passScore = 0.5, limit = 3): QuizCheck {
  return {
    id: "quiz",
    title: "Quiz",
    kind: "quiz",
    file: "quiz.yaml",
    passScore,
    weight: 1,
    attempts: { limit },
  };
}

export interface QuestionSpec {
  type?: "single" | "multiple";
  correct: string[];
  explanation?: string;
}

export function quizOf(questions: readonly QuestionSpec[]): QuizFile {
  return {
    version: 1,
    questions: questions.map((spec, index) => ({
      id: `q${index + 1}`,
      type: spec.type ?? "single",
      prompt: `Prompt ${index + 1}`,
      options: ["a", "b", "c"].map((id) => ({ id, text: `Option ${id.toUpperCase()}` })),
      correct: spec.correct,
      explanation: spec.explanation ?? `Explanation ${index + 1}`,
    })),
  };
}
