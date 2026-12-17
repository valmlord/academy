import { QUIZ_FILE, QuizFile } from "@academy/lesson-schema/schema";
import { CourseFileError, QuizFileReadError } from "./errors";
import type { CourseFs } from "./node-fs";
import { parseFile } from "./read";

/**
 * The parsed quiz.yaml of a lesson, with its answers and explanations: server-side data that no view may
 * carry whole (ADR-0009 as amended by #36). Every failure, a file-system refusal, invalid YAML or a value
 * that is not a `QuizFile`, is a `QuizFileReadError` with the file relative to the root and a closed reason.
 */
export async function readQuizFile(
  fs: CourseFs,
  root: string,
  lessonDir: string,
): Promise<QuizFile> {
  try {
    return await parseFile(fs, root, `${lessonDir}/${QUIZ_FILE}`, QuizFile);
  } catch (error) {
    if (error instanceof CourseFileError) throw new QuizFileReadError(error.file, error.reason);
    throw error;
  }
}
