// @vitest-environment node
import { describe, expect, it } from "vitest";
import { attemptDeepLinkPath, lessonPathCourseId, lessonStepPath } from "./routes";

describe("lessonPathCourseId", () => {
  it.each([
    ["/courses/fixture-course/lessons/first-lesson", "fixture-course"],
    // Raw, as Next passes route params: the per-course read rejects the encoded form.
    ["/courses/..%2Fcourse-b/lessons/x", "..%2Fcourse-b"],
    ["/courses/fixture-course/lessons/first-lesson/theory", "fixture-course"],
    ["/courses/fixture-course/lessons/first-lesson/quiz", "fixture-course"],
    ["/courses/fixture-course/lessons/first-lesson/practice", "fixture-course"],
  ])("takes the course segment of %s", (pathname, courseId) => {
    expect(lessonPathCourseId(pathname)).toBe(courseId);
  });

  it.each([
    "/courses/fixture-course",
    "/courses/a/lessons",
    "/courses/a/lessons/",
    "/courses/a/lessons/b/c",
    "/courses/a/lessons/b/theory/",
    "/courses/a/lessons/b/theory/c",
    "/courses/a/lessons/b/practices",
    "/courses/a/lessons/b/task",
    "/no/such/path",
    null,
  ])("takes nothing from %s", (pathname) => {
    expect(lessonPathCourseId(pathname)).toBeUndefined();
  });
});

describe("lessonStepPath", () => {
  it("puts the step after the bare lesson path", () => {
    expect(lessonStepPath("course", "lesson", "practice")).toBe(
      "/courses/course/lessons/lesson/practice",
    );
  });
});

describe("attemptDeepLinkPath", () => {
  it("opens the practice step's checks tab with the attempt in the query", () => {
    const attemptId = "5e1f0c2a-7b3d-4c8e-9a6f-000000000105";

    expect(attemptDeepLinkPath("c", "l", attemptId)).toBe(
      `/courses/c/lessons/l/practice?tab=checks&attempt=${attemptId}`,
    );
  });
});
