import "server-only";
import { QuizFileReadError } from "../course/errors";
import type { CourseTree } from "../course/read";
import { getQuizFile } from "../course/server";
import { visibleLessonsOf } from "../course/view";
import type { CheckMarksRead } from "../progress/check-marks";
import { quizModeOf } from "../quiz/mode";
import { stepDots } from "./step-dots";

/**
 * The dirs (`LessonNode.dir`) of the visible lessons whose quiz is closed, not passed and an exam. The course tree
 * does not hold the question count, so quiz.yaml is opened, and only for a quiz that is closed and not passed.
 */
export async function closedExams(
  trees: readonly CourseTree[],
  read: CheckMarksRead,
): Promise<ReadonlySet<string>> {
  if (read.kind === "failed") return new Set();
  const closedQuizDirs = trees.flatMap((tree) =>
    visibleLessonsOf(tree)
      .filter(({ node: { lesson } }) => {
        const marks = read.marks.get(tree.id)?.get(lesson.id) ?? [];
        return stepDots(lesson, marks, true).quiz === "closed";
      })
      .map(({ node }) => node.dir),
  );
  const isExam = await Promise.all(closedQuizDirs.map(isExamQuiz));
  return new Set(closedQuizDirs.filter((_, index) => isExam[index]));
}

async function isExamQuiz(lessonDir: string): Promise<boolean> {
  try {
    const { questions } = await getQuizFile(lessonDir);
    return quizModeOf(questions.length) === "exam";
  } catch (error: unknown) {
    // Logged by getQuizFile. The quiz's dot stays empty, and the page renders.
    if (error instanceof QuizFileReadError) return false;
    throw error;
  }
}
