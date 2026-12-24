// The course routes, built in one place for the pages and the e2e specs. A plain module:
// a function exported from a "use client" file reaches a server component as a client reference, not a
// function. Ids are slugs (lesson-schema), so they need no encoding. The pages also build sign-in return
// paths from route params, which Next hands over still percent-encoded (`/courses/a%3Fb` gives `a%3Fb`), so
// such a path is valid as it stands; encoding it again would double every escape.

import { LESSON_STEPS, type LessonStep } from "./lesson-steps/steps";

/** The my-courses page (design/flows/frame-and-steps.md A525-13). */
export const MY_COURSES_PATH = "/courses";

export function catalogPath(courseId: string): string {
  return `/courses/${courseId}`;
}

export function moduleAnchorPath(courseId: string, moduleId: string): string {
  return `${catalogPath(courseId)}#${moduleId}`;
}

export function lessonPath(courseId: string, lessonId: string): string {
  return `${catalogPath(courseId)}/lessons/${lessonId}`;
}

// #531's block: the step pages (A525-2).
export function lessonStepPath(courseId: string, lessonId: string, step: LessonStep): string {
  return `${lessonPath(courseId, lessonId)}/${step}`;
}

/** The practice step's checks tab with one attempt's deep link (design/flows/ia.md "Attempt deep link"). */
export function attemptDeepLinkPath(courseId: string, lessonId: string, attemptId: string): string {
  const query = new URLSearchParams({ tab: "checks", attempt: attemptId });
  return `${lessonStepPath(courseId, lessonId, "practice")}?${query.toString()}`;
}

// Exactly `/courses/<c>/lessons/<l>`, or one of its step pages: two non-empty segments, then at
// most a step.
const LESSON_PATH = new RegExp(
  `^/courses/([^/]+)/lessons/[^/]+(?:/(?:${LESSON_STEPS.join("|")}))?$`,
);

/**
 * The course segment of a lesson path or a lesson step path, raw as Next passes it in params, or
 * undefined for any other path.
 */
export function lessonPathCourseId(pathname: string | null): string | undefined {
  if (pathname === null) return undefined;
  return LESSON_PATH.exec(pathname)?.[1];
}

/** Whether the pathname is the course page of `courseId` or one of its lesson pages. */
export function isCoursePath(pathname: string | null, courseId: string): boolean {
  return pathname === catalogPath(courseId) || lessonPathCourseId(pathname) === courseId;
}

export interface LessonPathParts {
  /** `/courses/<c>/lessons/<l>`, the same for the bare URL and each of its steps. */
  lessonPathname: string;
  /** Null for the bare lesson URL. */
  step: LessonStep | null;
}

const LESSON_PATH_PARTS = new RegExp(
  `^(/courses/[^/]+/lessons/[^/]+)(?:/(${LESSON_STEPS.join("|")}))?$`,
);

function isLessonStep(segment: string): segment is LessonStep {
  return LESSON_STEPS.some((step) => step === segment);
}

/** Which lesson and step a pathname opens, or undefined for any other path. */
export function lessonPathParts(pathname: string): LessonPathParts | undefined {
  const match = LESSON_PATH_PARTS.exec(pathname);
  if (match === null || match[1] === undefined) return undefined;
  const segment = match[2];
  return {
    lessonPathname: match[1],
    step: segment !== undefined && isLessonStep(segment) ? segment : null,
  };
}

/** The account page (design/pages/account, #223). */
export const ACCOUNT_PATH = "/account";
/** Where the email-change link lands (F27.5); relative, as Better Auth's callback check requires. */
export const EMAIL_CHANGED_CALLBACK_PATH = `${ACCOUNT_PATH}?email=changed`;
