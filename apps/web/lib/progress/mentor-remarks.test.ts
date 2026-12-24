// @vitest-environment node
import type { Lesson } from "@academy/lesson-schema/schema";
import { describe, expect, it } from "vitest";
import type { ListedCourseRead } from "@/lib/course/courses";
import { CourseReadError } from "@/lib/course/errors";
import type { CourseTree } from "@/lib/course/read";
import { readyLesson, tree } from "@/test/integration/course-tree";
import { commandCheck, quizCheck, rubricCheck } from "@/test/progress-facts";
import {
  type MentorRemarkView,
  type RemarkLessons,
  type RemarkRow,
  RemarkRowOutsideFilterError,
  remarkLessonsOf,
  settleMentorRemarksRead,
  toMentorRemarkView,
} from "./mentor-remarks";
import { remarkExcerpt } from "./remark-excerpt";
import type { CheckKind } from "./shipped-kinds";

// The tree part of the remarks filter (#741 design 7.2): which lessons qualify, the view a row becomes, and the
// settle that turns any failure into the section's error. The row part of the filter (statuses, attempt state, user,
// order, cap) is SQL and is tested against Postgres in test/integration/mentor-remarks.int.test.ts.

const WORKSPACE = { image: "academy-workspace:dev", starter: "starter" };
const TAIL_SENTINEL = "remark-tail-sentinel-741";

function withWorkspace(lesson: Lesson): Lesson {
  return { ...lesson, workspace: WORKSPACE };
}

function courseRead(courseTree: CourseTree): ListedCourseRead {
  return { kind: "course", tree: courseTree };
}

function withModuleStatus(courseTree: CourseTree, status: "ready" | "planned"): CourseTree {
  return {
    ...courseTree,
    modules: courseTree.modules.map((node) => ({ ...node, module: { ...node.module, status } })),
  };
}

/** The qualifying lesson ids by course id, the shape the read builds its keys from. */
function lessonIds(lessons: RemarkLessons): Record<string, string[]> {
  return Object.fromEntries(
    [...lessons].map(([courseId, course]) => [courseId, [...course.lessonTitles.keys()]]),
  );
}

describe("remarkLessonsOf", () => {
  it("keeps a visible lesson with a workspace and a rubric check, with the course and lesson titles of the tree", () => {
    const lesson = {
      ...withWorkspace(readyLesson("rubric-lesson", [rubricCheck("review")])),
      title: "Rubric",
    };

    const lessons = remarkLessonsOf([
      courseRead({ ...tree([lesson], "course-a"), title: "Course A" }),
    ]);

    expect(lessons).toEqual(
      new Map([
        [
          "course-a",
          { courseTitle: "Course A", lessonTitles: new Map([["rubric-lesson", "Rubric"]]) },
        ],
      ]),
    );
  });

  it("drops a draft lesson and every lesson of a planned module", () => {
    const draft = withWorkspace(readyLesson("draft-lesson", [rubricCheck("review")], "draft"));
    const ready = withWorkspace(readyLesson("ready-lesson", [rubricCheck("review")]));

    const lessons = remarkLessonsOf([
      courseRead(tree([draft, ready], "course-a")),
      courseRead(withModuleStatus(tree([ready], "course-b"), "planned")),
    ]);

    expect(lessonIds(lessons)).toEqual({ "course-a": ["ready-lesson"] });
  });

  it("drops a theory-only lesson and a quiz-only lesson, which have no practice step", () => {
    const theoryOnly = readyLesson("theory-only", []);
    const quizOnly = readyLesson("quiz-only", [quizCheck("quiz")]);
    const practice = readyLesson("practice", [commandCheck("run")]);

    const lessons = remarkLessonsOf([
      courseRead(tree([theoryOnly, quizOnly, practice], "course-a")),
    ]);

    expect(lessonIds(lessons)).toEqual({ "course-a": ["practice"] });
  });

  it("drops a lesson with a practice step but no counted check", () => {
    const rubricOnly = withWorkspace(readyLesson("rubric-only", [rubricCheck("review")]));
    const counted = withWorkspace(readyLesson("counted", [commandCheck("run")]));

    const lessons = remarkLessonsOf(
      [courseRead(tree([rubricOnly, counted], "course-a"))],
      new Set<CheckKind>(["command"]),
    );

    expect(lessonIds(lessons)).toEqual({ "course-a": ["counted"] });
  });

  it("drops every lesson of a course whose read failed and keeps the other course", () => {
    const lesson = withWorkspace(readyLesson("rubric-lesson", [rubricCheck("review")]));

    const lessons = remarkLessonsOf([
      {
        kind: "course-failure",
        error: new CourseReadError("course-a", "course.yaml", "unreadable"),
      },
      courseRead(tree([lesson], "course-b")),
    ]);

    expect(lessonIds(lessons)).toEqual({ "course-b": ["rubric-lesson"] });
  });

  it("returns an empty map when no lesson qualifies, so the read builds no key", () => {
    const lessons = remarkLessonsOf([
      courseRead(tree([readyLesson("theory-only", [])], "course-a")),
    ]);

    expect(lessons.size).toBe(0);
  });
});

const LESSONS: RemarkLessons = new Map([
  ["course-a", { courseTitle: "Course A", lessonTitles: new Map([["lesson-a", "Lesson A"]]) }],
]);
const LONG_MESSAGE = `${"Good, but the tests are weak. ".repeat(10)}${TAIL_SENTINEL}`;

function row(overrides: Partial<RemarkRow> = {}): RemarkRow {
  return {
    attemptId: "3f1c8f4e-0000-4000-8000-000000000001",
    courseId: "course-a",
    lessonId: "lesson-a",
    startedAt: new Date("2025-03-14T15:30:00Z"),
    status: "failed",
    isFormatError: false,
    message: LONG_MESSAGE,
    ...overrides,
  };
}

describe("toMentorRemarkView", () => {
  it("copies exactly the view's fields with the excerpt and titles, and never the full message", () => {
    const view = toMentorRemarkView(row(), LESSONS);

    const expected: MentorRemarkView = {
      attemptId: "3f1c8f4e-0000-4000-8000-000000000001",
      courseId: "course-a",
      lessonId: "lesson-a",
      startedAt: new Date("2025-03-14T15:30:00Z"),
      status: "failed",
      isFormatError: false,
      excerpt: remarkExcerpt(LONG_MESSAGE),
      courseTitle: "Course A",
      lessonTitle: "Lesson A",
    };
    expect(Object.keys(view).sort()).toEqual(Object.keys(expected).sort());
    expect(view).toEqual(expected);
    expect(JSON.stringify(view)).not.toContain(TAIL_SENTINEL);
  });

  it.each([
    ["a timeout result", row({ status: "timeout" })],
    ["an error result", row({ status: "error" })],
    ["a result with no message", row({ message: null })],
    ["a lesson that does not qualify", row({ lessonId: "lesson-b" })],
    ["a course with no qualifying lesson", row({ courseId: "course-b" })],
  ])("rejects %s with an error that does not quote the message", (_case, outside) => {
    let thrown: unknown;
    try {
      toMentorRemarkView(outside, LESSONS);
    } catch (error: unknown) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(RemarkRowOutsideFilterError);
    expect(String(thrown)).toContain(outside.attemptId);
    expect(String(thrown)).not.toContain(TAIL_SENTINEL);
  });
});

/** A thrown error shaped as node-postgres raises it, its message holding a value the log must never print. */
function pgError(message: string): Error {
  return Object.assign(new Error(message), { name: "DatabaseError", code: "42P01" });
}

describe("settleMentorRemarksRead", () => {
  it("answers the remarks of a read that resolves and logs nothing", async () => {
    const lines: string[] = [];
    const remark = toMentorRemarkView(row(), LESSONS);

    const read = await settleMentorRemarksRead(
      async () => [remark],
      (line) => lines.push(line),
    );

    expect(read).toEqual({ kind: "read", remarks: [remark] });
    expect(lines).toEqual([]);
  });

  it("answers failed and logs one line with the error's name and code for a read that throws", async () => {
    const lines: string[] = [];

    const read = await settleMentorRemarksRead(
      async () => {
        throw pgError('relation "attempts" does not exist');
      },
      (line) => lines.push(line),
    );

    expect(read).toEqual({ kind: "failed" });
    expect(lines).toEqual(["web: mentor remarks read failed: DatabaseError (42P01)"]);
  });

  it("never logs the thrown error's message, which may hold a remark", async () => {
    const lines: string[] = [];

    await settleMentorRemarksRead(
      async () => {
        throw pgError(`failed near ${TAIL_SENTINEL}`);
      },
      (line) => lines.push(line),
    );

    expect(lines).toHaveLength(1);
    expect(lines.join("\n")).not.toContain(TAIL_SENTINEL);
  });
});
