import "server-only";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { cache } from "react";
import type { CourseList, CourseLookup, EveryCourse, OtherCourseList } from "./courses";
import { LessonTextReadError, QuizFileReadError } from "./errors";
import { nodeCourseFs } from "./node-fs";
import { readQuizFile } from "./quiz-file";
import { createCourseReads } from "./reads";
import { courseRoot } from "./root";
import { type LessonTextKind, readLessonText } from "./text";

// Wiring only (ADR-0009 item 8): every getter is wrapped in React's cache(), so a repeated call with the same
// arguments in one request reads nothing again, and nothing is kept across requests, so the retry button and
// pnpm dev see the files as they are now. Failure lines are logged inside the cached reads.

const reads = createCourseReads({
  source: { fs: nodeCourseFs, root: () => courseRoot(process.env, process.cwd()) },
  logError: (line) => console.error(line),
});

export const getCourseById = cache(
  (courseId: unknown): Promise<CourseLookup> => reads.courseById(courseId),
);

// One listing and one read per listed course; cache() makes it once per request.
export const getEveryCourse = cache((): Promise<EveryCourse> => reads.everyCourse());

// One listing and each course.yaml alone, once per request: the frame's sidebar and its Sheet.
export const getCourseList = cache((): Promise<CourseList> => reads.courseList());

export const getOtherCourses = cache(
  (courseId: string): Promise<OtherCourseList> => reads.otherCourses(courseId),
);

export const getLessonText = cache(
  async (lessonDir: string, kind: LessonTextKind): Promise<string> => {
    try {
      return await readLessonText(
        nodeCourseFs,
        courseRoot(process.env, process.cwd()),
        lessonDir,
        kind,
      );
    } catch (error) {
      if (error instanceof LessonTextReadError) {
        console.error(`web: lesson text read failed: ${error.file}: ${error.reason}`);
      }
      throw error;
    }
  },
);

export const getQuizFile = cache(async (lessonDir: string): Promise<QuizFile> => {
  try {
    return await readQuizFile(nodeCourseFs, courseRoot(process.env, process.cwd()), lessonDir);
  } catch (error) {
    if (error instanceof QuizFileReadError) {
      console.error(`web: quiz file read failed: ${error.file}: ${error.reason}`);
    }
    throw error;
  }
});
