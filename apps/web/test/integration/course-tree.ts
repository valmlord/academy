import type { Check, Lesson } from "@academy/lesson-schema/schema";
import type { CourseTree } from "@/lib/course/read";
import { lessonWith } from "@/test/progress-facts";
import { COURSE_ID } from "./progress-seed";

export function readyLesson(
  id: string,
  checks: Check[],
  status: Lesson["status"] = "ready",
): Lesson {
  return { ...lessonWith(checks), id, status };
}

export function tree(lessons: Lesson[], courseId = COURSE_ID): CourseTree {
  return {
    id: courseId,
    title: "Course",
    description: "A course.",
    dir: courseId,
    modules: [
      {
        dir: "00-module",
        number: "00",
        module: {
          id: "module",
          title: "Module",
          summary: "S.",
          outcomes: [],
          status: "ready",
          lessons: lessons.map((_, index) => `0${index + 1}-lesson`),
        },
        lessons: lessons.map((lesson, index) => ({
          dir: `00-module/0${index + 1}-lesson`,
          number: `0${index + 1}`,
          lesson,
        })),
      },
    ],
  };
}
