import { enrollments, type LessonProgressStatus, lessonProgress, users } from "@academy/db";
import type { Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import type { CourseTree } from "../lib/course/read";
import { isLessonVisible } from "../lib/course/view";
import { countedCheckCount } from "../lib/progress/rules";
import { repoCourses } from "./course";
import { createConfirmedUser, type TestUser, withDatabase } from "./fixtures";

// The all-done state of the frame pages: a fresh user who has completed every counted lesson of every course in
// course/. The rows are written by SQL through DATABASE_URL, so only on a disposable stack, like createConfirmedUser.

export class AllDoneUserLookupError extends Error {
  constructor(found: number) {
    super(`the fresh e2e user was found ${found} times in the DATABASE_URL database, not once`);
    this.name = "AllDoneUserLookupError";
  }
}

export interface AllDoneUser {
  user: TestUser;
  /** The number of counted visible lessons of each course of course/, by course id. */
  countedByCourse: Map<string, number>;
}

/** The ids of the course's visible lessons with at least one counted check, the lessons the course line counts. */
export function countedLessonIds(tree: CourseTree): string[] {
  return tree.modules.flatMap((module) =>
    module.lessons
      .filter((node) => isLessonVisible(module, node) && countedCheckCount(node.lesson) >= 1)
      .map((node) => node.lesson.id),
  );
}

/**
 * Signs a fresh user up and in, then, in one transaction, enrolls it in every course of course/ and stores every
 * counted visible lesson of each as completed.
 */
export async function createAllDoneUser(page: Page, address: string): Promise<AllDoneUser> {
  const courses = await repoCourses();
  const user = await createConfirmedUser(page, address);
  await withDatabase((db) =>
    db.transaction(async (tx) => {
      const found = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, user.email));
      const [row] = found;
      if (found.length !== 1 || row === undefined) throw new AllDoneUserLookupError(found.length);
      const completedAt = new Date();
      const status: LessonProgressStatus = "completed";
      for (const course of courses) {
        await tx.insert(enrollments).values({ userId: row.id, courseId: course.id });
        const lessonIds = countedLessonIds(course);
        if (lessonIds.length === 0) continue;
        await tx.insert(lessonProgress).values(
          lessonIds.map((lessonId) => ({
            userId: row.id,
            courseId: course.id,
            lessonId,
            status,
            completedAt,
          })),
        );
      }
    }),
  );
  const countedByCourse = new Map(
    courses.map((course) => [course.id, countedLessonIds(course).length]),
  );
  return { user, countedByCourse };
}
