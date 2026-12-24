// @vitest-environment node
import { rmSync } from "node:fs";
import { LESSON_PROGRESS_STATUSES, type LessonProgressStatus } from "@academy/db";
import type { Lesson } from "@academy/lesson-schema/schema";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  fixtureSource,
  makeBrokenCourseReadable,
  makeSecondLessonUncounted,
  readFixtureTree,
  THEORY_COURSE_TITLE,
  writeTheoryOnlyCourse,
} from "@/test/course-fixture";
import { readyLesson } from "@/test/integration/course-tree";
import { commandCheck, hiddenTaskCheck, quizCheck } from "@/test/progress-facts";
import type { CheckMark, CheckMarksRead } from "../progress/check-marks";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import { readEveryCourse } from "./courses";
import { CourseRootReadError } from "./errors";
import type { CourseTree } from "./read";
import {
  type CourseProgramView,
  type DashboardHomeView,
  type DashboardProjectView,
  type DashboardView,
  FIRST_RUN_PROGRESS,
  findLesson,
  type LessonLineView,
  LessonWithoutOutcomeError,
  NO_LESSON_STATUSES,
  toCourseProgram,
  toDashboardHome,
  toDashboardView,
  toFrameCourses,
  toLessonView,
  toModuleViews,
  toMyCourseRows,
  visibleLessonsOf,
} from "./view";

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
});

afterEach(() => {
  fixture.remove();
});

const read = (): Promise<CourseTree> => readFixtureTree(fixture.root);

/** A module.yaml that does not parse, so `fixture-course` fails after its course.yaml read. */
function breakFixtureModule(): void {
  fixture.write(`${FIXTURE_COURSE_ID}/00-basics/module.yaml`, "id: [unclosed\n");
}

const readOf = (courseId: string, rows: [string, LessonProgressStatus][]): ProgressRead => ({
  kind: "read",
  progress: new Map([[courseId, new Map(rows)]]),
});

const FAILED: ProgressRead = { kind: "failed" };
const NO_MARKS: CheckMarksRead = { kind: "read", marks: new Map() };
const NO_EXAMS: ReadonlySet<string> = new Set();

const linesOf = (view: CourseProgramView): LessonLineView[] =>
  view.modules.flatMap((module) => module.lessons);

describe("toCourseProgram over the fixture course", () => {
  it("lists only ready lessons of ready modules, with number, title and duration", async () => {
    const view = toCourseProgram(await read(), FIRST_RUN_PROGRESS);

    expect(view).toMatchObject({
      id: FIXTURE_COURSE_ID,
      title: "Fixture course",
      description: "A course for tests.",
    });
    expect(
      view.modules.map((module) => [
        module.id,
        module.number,
        module.outcomes,
        module.lessons.map((lesson) => [lesson.number, lesson.title, lesson.estimatedMinutes]),
      ]),
    ).toEqual([
      [
        "basics",
        "00",
        ["Knows the basics."],
        [
          ["01", "First lesson", 10],
          ["02", "Second lesson", 20],
        ],
      ],
      ["later", "01", [], []],
    ]);
  });

  it("gives each visible lesson its stored outcome, a lesson without a row not started", async () => {
    const stored = readOf(FIXTURE_COURSE_ID, [
      ["first-lesson", "completed"],
      ["second-lesson", "not-passed"],
    ]);

    const lines = linesOf(toCourseProgram(await read(), stored));
    const firstRun = linesOf(toCourseProgram(await read(), FIRST_RUN_PROGRESS));

    expect(lines.map((line) => line.status)).toEqual(["passed", "not-passed"]);
    expect(firstRun.map((line) => line.status)).toEqual(["not-started", "not-started"]);
  });

  it("takes the statuses of its own course only", async () => {
    const otherCourse = readOf(BROKEN_COURSE_ID, [["first-lesson", "completed"]]);

    const lines = linesOf(toCourseProgram(await read(), otherCourse));

    expect(lines.map((line) => line.status)).toEqual(["not-started", "not-started"]);
  });

  it("marks exactly the rule-8 next lesson, the one toDashboardView names (catalog AC4, dashboard AC4)", async () => {
    const tree = await read();

    const lines = linesOf(toCourseProgram(tree, FIRST_RUN_PROGRESS));

    const next = toDashboardView(tree, NO_LESSON_STATUSES).next;
    expect(lines.filter((line) => line.isNext).map((line) => line.id)).toEqual([next?.id]);
  });

  it("lists only visible prerequisites, and hides one stored as completed (catalog AC5)", async () => {
    const tree = await read();

    const firstRun = linesOf(toCourseProgram(tree, FIRST_RUN_PROGRESS));
    const passed = linesOf(
      toCourseProgram(tree, readOf(FIXTURE_COURSE_ID, [["first-lesson", "completed"]])),
    );

    expect(firstRun[1]?.prerequisites).toEqual([{ id: "first-lesson", title: "First lesson" }]);
    expect(passed[1]?.prerequisites).toEqual([]);
  });

  it("shows no status, marker, module line or note while progress cannot be read", async () => {
    const view = toCourseProgram(await read(), FAILED);

    expect(view.line).toEqual({ kind: "progress-unavailable" });
    expect(view.modules.map((module) => module.line)).toEqual([null, null]);
    expect(linesOf(view).map((line) => [line.status, line.isNext, line.prerequisites])).toEqual([
      [null, false, []],
      [null, false, []],
    ]);
  });

  it("counts the course line over counted lessons only", async () => {
    const view = toCourseProgram(
      await read(),
      readOf(FIXTURE_COURSE_ID, [["second-lesson", "completed"]]),
    );

    expect(view.line).toEqual({ kind: "count", passed: 1, total: 1 });
    expect(view.modules[0]?.line).toEqual({ kind: "count", passed: 1, total: 1, uncounted: 1 });
    expect(view.modules[1]?.line).toBeNull();
  });
});

describe("toDashboardView", () => {
  // D12: a course that counts no lesson has no next lesson, so no bar is drawn over 0 lessons.
  const expectNoNextWithoutCounted = (view: DashboardView): void => {
    if (view.totalLessons === 0) expect(view.next).toBeNull();
  };

  // second-lesson keeps only a hidden-task check, whose kind has not shipped, so no visible lesson is counted.
  const writeSecondLessonWithHiddenTaskOnly = (): void => {
    fixture.write(
      "fixture-course/00-basics/02-second/lesson.yaml",
      `id: second-lesson
title: Second lesson
type: artifact
outcomes:
  - Builds the artifact.
estimatedMinutes: 20
status: ready
sources:
  - { title: Source one, url: "https://example.com/one", checkedAt: "2026-10-01" }
workspace:
  image: CANARY-CHECKS-1-image
checks:
  - id: hidden-check
    kind: hidden-task
    title: Hidden check
    task: checks/CANARY-CHECKS-4-file.yaml
    verify: checks/verify.py
    timeoutSec: 600
    budgetUsd: 1
`,
    );
  };

  it("names the first lesson with a counted check as next and counts only such lessons", async () => {
    const view = toDashboardView(await read(), NO_LESSON_STATUSES);

    expect(view.courseId).toBe(FIXTURE_COURSE_ID);
    expect(view.next).toEqual({
      id: "second-lesson",
      title: "Second lesson",
      moduleTitle: "Basics",
      firstOutcome: "Builds the artifact.",
    });
    expect(view.totalLessons).toBe(1);
    expect(view.passedLessons).toBe(0);
    expect(view.modules.map((m) => [m.id, m.isAvailable, m.lessonCount])).toEqual([
      ["basics", true, 1],
      ["later", false, 0],
    ]);
    expectNoNextWithoutCounted(view);
  });

  it("does not count a lesson whose only check is of an unshipped kind", async () => {
    writeSecondLessonWithHiddenTaskOnly();

    const view = toDashboardView(await read(), NO_LESSON_STATUSES);

    expect(view.totalLessons).toBe(0);
    expectNoNextWithoutCounted(view);
  });

  it("has no next lesson and no course total when no visible lesson has a counted check", async () => {
    writeSecondLessonWithHiddenTaskOnly();

    const view = toDashboardView(await read(), NO_LESSON_STATUSES);

    expect(view.next).toBeNull();
    expect(view.totalLessons).toBe(0);
    expect(view.modules.map((m) => [m.id, m.isAvailable, m.lessonCount])).toEqual([
      ["basics", false, 0],
      ["later", false, 0],
    ]);
    expectNoNextWithoutCounted(view);
  });

  it("has no next lesson when nothing is visible", async () => {
    fixture.write(
      "fixture-course/00-basics/module.yaml",
      "id: basics\ntitle: Basics\nsummary: S.\nstatus: planned\nlessons:\n  - 01-first\n",
    );

    const view = toDashboardView(await read(), NO_LESSON_STATUSES);

    expect(view.next).toBeNull();
    expect(view.totalLessons).toBe(0);
    expectNoNextWithoutCounted(view);
  });
});

/** A ready course of ready modules, each holding the given lessons in order. */
function courseOf(modules: readonly (readonly Lesson[])[]): CourseTree {
  return {
    id: "course",
    title: "Course",
    description: "A course.",
    dir: "course",
    modules: modules.map((lessons, index) => ({
      dir: `0${index}-module`,
      number: `0${index}`,
      module: {
        id: `module-${index}`,
        title: `Module ${index}`,
        summary: "S.",
        outcomes: [],
        status: "ready",
        lessons: lessons.map((lesson) => lesson.id),
      },
      lessons: lessons.map((lesson, position) => ({
        dir: `0${index}-module/${lesson.id}`,
        number: `0${position + 1}`,
        lesson,
      })),
    })),
  };
}

const counted = (id: string): Lesson => readyLesson(id, [commandCheck("a")]);

// Counted a, b | c; u has only a hidden-task check, which this release does not count.
const TWO_MODULES = courseOf([
  [readyLesson("u", [hiddenTaskCheck("t", 2)]), counted("a"), counted("b")],
  [counted("c")],
]);

/** The next lesson's id, the course's passed count, each module's passed count. */
type StatusesOutcome = [next: string | null, passed: number, modules: number[]];

describe("toDashboardView over stored statuses", () => {
  it.each<[string, Record<string, LessonProgressStatus>, StatusesOutcome]>([
    ["T1 no rows: a is next, nothing passed", {}, ["a", 0, [0, 0]]],
    ["T2 a in progress: a is still next", { a: "in-progress" }, ["a", 0, [0, 0]]],
    ["T3 a completed: b is next, one passed in module 0", { a: "completed" }, ["b", 1, [1, 0]]],
    [
      "T4 a not passed: b is next, a counts in the total only",
      { a: "not-passed" },
      ["b", 0, [0, 0]],
    ],
    [
      "T5 every lesson completed: no next, all passed",
      { a: "completed", b: "completed", c: "completed" },
      [null, 3, [2, 1]],
    ],
    [
      "T6 a completed and the rest not passed: no next, one passed",
      { a: "completed", b: "not-passed", c: "not-passed" },
      [null, 1, [1, 0]],
    ],
    [
      "T7 rows of an uncounted and an unknown lesson count nowhere",
      { u: "completed", gone: "completed" },
      ["a", 0, [0, 0]],
    ],
  ])("%s", (_row, rows, expected) => {
    const view = toDashboardView(TWO_MODULES, new Map(Object.entries(rows)));

    expect([
      view.next?.id ?? null,
      view.passedLessons,
      view.modules.map((module) => module.passedCount),
    ]).toEqual(expected);
    expect(view.totalLessons).toBe(3);
  });
});

const statusArb = fc.constantFrom(...LESSON_PROGRESS_STATUSES);

const drawnCourseArb = fc.record({
  modules: fc.array(fc.array(fc.option(statusArb), { maxLength: 4 }), {
    minLength: 1,
    maxLength: 3,
  }),
  unknownRows: fc.array(statusArb, { maxLength: 2 }),
});

describe("toDashboardView over drawn statuses", () => {
  it("counts completed lessons and picks the first unfinished one (P1-P4)", () => {
    fc.assert(
      fc.property(drawnCourseArb, ({ modules, unknownRows }) => {
        const lessons = modules.map((statuses, m) =>
          statuses.map((status, i) => ({ id: `m${m}-l${i}`, status })),
        );
        const statuses: LessonStatuses = new Map([
          ...lessons
            .flat()
            .flatMap(({ id, status }) => (status === null ? [] : [[id, status] as const])),
          ...unknownRows.map((status, i) => [`unknown-${i}`, status] as const),
        ]);
        const tree = courseOf(lessons.map((module) => module.map(({ id }) => counted(id))));

        const view = toDashboardView(tree, statuses);

        const all = lessons.flat();
        const completed = all.filter(({ status }) => status === "completed").length;
        const sum = view.modules.reduce((total, module) => total + module.passedCount, 0);
        expect(view.passedLessons).toBe(completed);
        expect(sum).toBe(completed);
        const unfinished = all.find(
          ({ status }) => status !== "completed" && status !== "not-passed",
        );
        expect(view.next?.id ?? null).toBe(unfinished?.id ?? null);
        expect(view.passedLessons).toBeGreaterThanOrEqual(0);
        expect(view.passedLessons).toBeLessThanOrEqual(view.totalLessons);
      }),
    );
  });
});

/** A ready lesson whose title is its id, with the given prerequisites, counted unless checks say otherwise. */
function lessonOf(
  id: string,
  prerequisites: string[] = [],
  checks = [commandCheck("a")],
  status: Lesson["status"] = "ready",
): Lesson {
  return { ...readyLesson(id, checks, status), title: id, prerequisites };
}

const link = (id: string): { id: string; title: string } => ({ id, title: id });

const statusRead = (rows: Record<string, LessonProgressStatus>): ProgressRead => ({
  kind: "read",
  progress: new Map([["course", new Map(Object.entries(rows))]]),
});

const notesOf = (tree: CourseTree, progress: ProgressRead): Record<string, unknown> =>
  Object.fromEntries(
    linesOf(toCourseProgram(tree, progress)).map((line) => [line.id, line.prerequisites]),
  );

describe("the prerequisite note (catalog AC5, Q4)", () => {
  it("P1 shows on the next lesson whose only missing prerequisite is directly above", () => {
    const tree = courseOf([[lessonOf("a"), lessonOf("b", ["a"])]]);

    const notes = notesOf(tree, statusRead({ a: "not-passed" }));

    expect(notes).toEqual({ a: [], b: [link("a")] });
  });

  it("P2 shows none on a lesson that is not next when its only missing prerequisite is directly above", () => {
    const tree = courseOf([[lessonOf("a"), lessonOf("b", ["a"])]]);

    const notes = notesOf(tree, FIRST_RUN_PROGRESS);

    expect(notes).toEqual({ a: [], b: [] });
  });

  it("P3 shows every missing prerequisite when one of them is not directly above", () => {
    const tree = courseOf([[lessonOf("a"), lessonOf("b"), lessonOf("c", ["a", "b"])]]);

    const notes = notesOf(tree, FIRST_RUN_PROGRESS);

    expect(notes.c).toEqual([link("a"), link("b")]);
  });

  it("P4 counts the last lesson of the module before as directly above the first lesson of a module", () => {
    const tree = courseOf([[lessonOf("a")], [lessonOf("b", ["a"])]]);

    const notes = notesOf(tree, FIRST_RUN_PROGRESS);

    expect(notes.b).toEqual([]);
  });

  it("P5 skips a lesson that is not visible when it finds the lesson directly above", () => {
    const tree = courseOf([
      [lessonOf("a"), lessonOf("x", [], [commandCheck("a")], "draft"), lessonOf("b", ["a"])],
    ]);

    const notes = notesOf(tree, FIRST_RUN_PROGRESS);

    expect(notes).toEqual({ a: [], b: [] });
  });

  it("P6 shows no note anywhere while progress cannot be read", () => {
    const tree = courseOf([[lessonOf("a"), lessonOf("b"), lessonOf("c", ["a"])]]);

    const notes = notesOf(tree, FAILED);

    expect(notes).toEqual({ a: [], b: [], c: [] });
  });
});

describe("the module line (#351 items 1-4)", () => {
  const uncounted = (id: string): Lesson => lessonOf(id, [], [hiddenTaskCheck("t", 2)]);

  it.each<[string, Lesson[], Record<string, LessonProgressStatus>, unknown]>([
    [
      "no uncounted lesson: the count alone",
      [lessonOf("a"), lessonOf("b")],
      { a: "completed" },
      { kind: "count", passed: 1, total: 2, uncounted: 0 },
    ],
    [
      "one uncounted lesson: the count and a caption for one",
      [uncounted("u"), lessonOf("a")],
      {},
      { kind: "count", passed: 0, total: 1, uncounted: 1 },
    ],
    [
      "two uncounted lessons: the count and a caption for two",
      [uncounted("u"), uncounted("v"), lessonOf("a")],
      {},
      { kind: "count", passed: 0, total: 1, uncounted: 2 },
    ],
    [
      "no counted lesson: the caption alone",
      [uncounted("u")],
      {},
      { kind: "uncounted", uncounted: 1 },
    ],
    [
      "a stored completion of an uncounted lesson counts nowhere",
      [uncounted("u"), lessonOf("a")],
      { u: "completed" },
      { kind: "count", passed: 0, total: 1, uncounted: 1 },
    ],
  ])("%s", (_name, lessons, rows, expected) => {
    const view = toCourseProgram(courseOf([lessons]), statusRead(rows));

    expect(view.modules[0]?.line).toEqual(expected);
  });

  it("has no line for a module with no visible lesson", () => {
    const view = toCourseProgram(
      courseOf([[lessonOf("x", [], [commandCheck("a")], "draft")], [lessonOf("a")]]),
      FIRST_RUN_PROGRESS,
    );

    expect(view.modules.map((module) => module.line)).toEqual([
      null,
      { kind: "count", passed: 0, total: 1, uncounted: 0 },
    ]);
  });
});

describe("the course line (Module and course lines)", () => {
  it.each<[string, CourseTree, ProgressRead, unknown]>([
    [
      "no visible lesson, whatever the read",
      courseOf([[lessonOf("x", [], [commandCheck("a")], "draft")]]),
      FAILED,
      { kind: "no-visible" },
    ],
    [
      "visible lessons and none counted, whatever the read",
      courseOf([[lessonOf("u", [], [hiddenTaskCheck("t", 2)])]]),
      FAILED,
      { kind: "no-counted" },
    ],
    [
      "a counted lesson and no read",
      courseOf([[lessonOf("a")]]),
      FAILED,
      { kind: "progress-unavailable" },
    ],
    [
      "a counted lesson and the read",
      courseOf([[lessonOf("a"), lessonOf("b")]]),
      statusRead({ b: "completed" }),
      { kind: "count", passed: 1, total: 2 },
    ],
  ])("%s", (_name, tree, progress, expected) => {
    expect(toCourseProgram(tree, progress).line).toEqual(expected);
  });
});

describe("the next lesson's first outcome", () => {
  it("is the lesson's first outcome in lesson.yaml order", () => {
    const tree = courseOf([[{ ...lessonOf("a"), outcomes: ["First.", "Second."] }]]);

    expect(toDashboardView(tree, NO_LESSON_STATUSES).next?.firstOutcome).toBe("First.");
  });

  it("throws a dedicated error for a lesson with no outcome, which the schema rules out", () => {
    const tree = courseOf([[{ ...lessonOf("a"), outcomes: [] }]]);

    expect(() => toDashboardView(tree, NO_LESSON_STATUSES)).toThrow(LessonWithoutOutcomeError);
  });
});

/** The home view of a page that shows courses; any other kind fails the test. */
function shownHome(home: DashboardHomeView): Extract<DashboardHomeView, { kind: "course" }> {
  if (home.kind !== "course") throw new Error(`the dashboard shows ${home.kind}, not its courses`);
  return home;
}

describe("toDashboardHome", () => {
  const homeOf = async (progress: ProgressRead): Promise<DashboardHomeView> => {
    const every = await readEveryCourse(fixtureSource(fixture.root));
    return toDashboardHome(
      every.kind === "courses" ? every.courses : [],
      progress,
      NO_MARKS,
      NO_EXAMS,
    );
  };

  it("shows the next lesson of the first readable course that has one, with that course's count", async () => {
    const { card } = shownHome(await homeOf(FIRST_RUN_PROGRESS));

    expect(card).toEqual({
      kind: "next",
      courseId: FIXTURE_COURSE_ID,
      lesson: {
        id: "second-lesson",
        title: "Second lesson",
        moduleTitle: "Basics",
        firstOutcome: "Builds the artifact.",
      },
      count: { passed: 0, total: 1 },
    });
  });

  it("takes the card and the project from the next course when the first one has every lesson finished", async () => {
    makeBrokenCourseReadable(fixture);

    const { card, project } = shownHome(
      await homeOf(readOf(BROKEN_COURSE_ID, [["broken-lesson", "completed"]])),
    );

    expect(card).toMatchObject({ kind: "next", courseId: FIXTURE_COURSE_ID });
    expect(project).toBeNull();
  });

  it("marks the card's lesson, and no other, in the group of the card's course", async () => {
    const { card, groups } = shownHome(await homeOf(FIRST_RUN_PROGRESS));

    const cardLessonId = card?.kind === "next" ? card.lesson.id : null;
    const markers = groups.flatMap((group) =>
      "isUnreadable" in group ? [] : group.modules.map((module) => module.marker?.lessonId ?? null),
    );
    expect(cardLessonId).toBe("second-lesson");
    expect(markers).toEqual([cardLessonId, null]);
  });

  it.each<[LessonProgressStatus, boolean, number]>([
    ["completed", true, 1],
    ["not-passed", false, 0],
  ])(
    "shows the end card and keeps the groups when the only counted lesson is %s",
    async (status, isAllPassed, passed) => {
      const { card, groups } = shownHome(
        await homeOf(readOf(FIXTURE_COURSE_ID, [["second-lesson", status]])),
      );

      expect(card).toEqual({
        kind: "end",
        courseId: FIXTURE_COURSE_ID,
        courseTitle: "Fixture course",
        isAllPassed,
        count: { passed, total: 1 },
      });
      expect(groups).toHaveLength(2);
    },
  );

  it("shows the first counted lesson with no count, dot or marker while progress cannot be read", async () => {
    makeBrokenCourseReadable(fixture);

    const { card, project, groups } = shownHome(await homeOf(FAILED));

    expect(card).toMatchObject({
      kind: "next",
      courseId: BROKEN_COURSE_ID,
      lesson: { id: "broken-lesson" },
      count: null,
    });
    expect(project).toMatchObject({ lessonId: "broken-lesson", state: null });
    const modules = groups.flatMap((group) => ("isUnreadable" in group ? [] : group.modules));
    expect(modules.map(({ id, dot, marker }) => [id, dot, marker])).toEqual([
      ["only", null, null],
      ["basics", null, null],
      ["later", null, null],
    ]);
  });

  it("shows the groups and no card when no visible lesson is counted", async () => {
    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, "a-theory-course");

    const { card, project, groups } = shownHome(await homeOf(FIRST_RUN_PROGRESS));

    expect([card, project]).toEqual([null, null]);
    expect(groups.map((group) => group.title)).toEqual([THEORY_COURSE_TITLE, BROKEN_COURSE_ID]);
  });

  it("says that no lesson is ready when no readable course has a visible one, also beside a failing course", async () => {
    fixture.write(
      `${FIXTURE_COURSE_ID}/00-basics/module.yaml`,
      "id: basics\ntitle: Basics\nsummary: S.\nstatus: planned\nlessons:\n  - 01-first\n",
    );

    expect(await homeOf(FIRST_RUN_PROGRESS)).toEqual({ kind: "no-lessons" });
  });

  it("says that no lesson is ready when the listing is empty", () => {
    expect(toDashboardHome([], FIRST_RUN_PROGRESS, NO_MARKS, NO_EXAMS)).toEqual({
      kind: "no-lessons",
    });
  });

  it("is the course error when every listed course fails", async () => {
    breakFixtureModule();

    expect(await homeOf(FIRST_RUN_PROGRESS)).toEqual({ kind: "course-error" });
  });

  it("gives every listed course its group in list order, a course that cannot be read named by its id", async () => {
    const { groups } = shownHome(await homeOf(FIRST_RUN_PROGRESS));

    expect(groups).toEqual([
      { courseId: BROKEN_COURSE_ID, title: BROKEN_COURSE_ID, isUnreadable: true },
      {
        courseId: FIXTURE_COURSE_ID,
        title: "Fixture course",
        modules: [
          {
            id: "basics",
            title: "Basics",
            isProject: false,
            dot: "empty",
            lessons: [
              { id: "first-lesson", title: "First lesson", quiz: null, practice: null },
              { id: "second-lesson", title: "Second lesson", quiz: "open", practice: "open" },
            ],
            marker: { kind: "next", lessonId: "second-lesson" },
          },
          { id: "later", title: "Later", isProject: false, dot: null, lessons: [], marker: null },
        ],
      },
    ]);
  });

  it("names a course that cannot be read by its course.yaml title when that file reads", async () => {
    makeBrokenCourseReadable(fixture);
    breakFixtureModule();

    const { groups } = shownHome(await homeOf(FIRST_RUN_PROGRESS));

    expect(groups[1]).toEqual({
      courseId: FIXTURE_COURSE_ID,
      title: "Fixture course",
      isUnreadable: true,
    });
  });
});

describe("the project card (A764-11)", () => {
  const projectOf = (tree: CourseTree, progress: ProgressRead): DashboardProjectView | null =>
    shownHome(toDashboardHome([{ kind: "course", tree }], progress, NO_MARKS, NO_EXAMS)).project;

  // Every lesson of these courses is of type project unless it says otherwise.
  const uncounted = readyLesson("u", [hiddenTaskCheck("t", 2)]);
  const theory = (id: string): Lesson => ({ ...counted(id), type: "theory" });
  const PROJECT_COURSE = courseOf([[theory("t")], [uncounted, counted("a"), counted("b")]]);

  it.each<[string, ProgressRead, string, DashboardProjectView["state"]]>([
    [
      "the first counted lesson, past an uncounted one, when nothing is started",
      statusRead({}),
      "a",
      { dot: "empty", passed: 0, total: 2 },
    ],
    [
      "the lesson after one that is not passed",
      statusRead({ a: "not-passed" }),
      "b",
      { dot: "half", passed: 0, total: 2 },
    ],
    [
      "the first visible lesson when every counted one is passed",
      statusRead({ a: "completed", b: "completed" }),
      "u",
      { dot: "full", passed: 2, total: 2 },
    ],
    [
      "the first visible lesson when every counted one is finished and one is not passed",
      statusRead({ a: "completed", b: "not-passed" }),
      "u",
      { dot: "half", passed: 1, total: 2 },
    ],
    ["the first counted lesson, with no state, while progress cannot be read", FAILED, "a", null],
  ])("opens %s", (_name, progress, lessonId, state) => {
    expect(projectOf(PROJECT_COURSE, progress)).toEqual({
      courseId: "course",
      lessonId,
      title: "Module 1",
      state,
    });
  });

  it("has no state for a project with no counted lesson", () => {
    const tree = courseOf([[theory("t")], [uncounted]]);

    expect(projectOf(tree, statusRead({ u: "completed" }))).toEqual({
      courseId: "course",
      lessonId: "u",
      title: "Module 1",
      state: null,
    });
  });

  it("is absent when no module has more than half project lessons", () => {
    expect(projectOf(courseOf([[theory("t"), counted("a")]]), statusRead({}))).toBeNull();
  });
});

describe("toMyCourseRows (Q2)", () => {
  const rowsOf = async (progress: ProgressRead) => {
    const every = await readEveryCourse(fixtureSource(fixture.root));
    return toMyCourseRows(every.kind === "courses" ? every.courses : [], progress);
  };

  it("gives one row per listed course in root order, a failing course named by its id", async () => {
    const rows = await rowsOf(readOf(FIXTURE_COURSE_ID, [["second-lesson", "completed"]]));

    expect(rows).toEqual([
      { kind: "error", id: BROKEN_COURSE_ID, name: BROKEN_COURSE_ID },
      {
        kind: "course",
        id: FIXTURE_COURSE_ID,
        title: "Fixture course",
        line: { kind: "count", passed: 1, total: 1 },
      },
    ]);
  });

  it("names a failing course by its course.yaml title when that file reads", async () => {
    breakFixtureModule();

    const rows = await rowsOf(FIRST_RUN_PROGRESS);

    expect(rows[1]).toEqual({ kind: "error", id: FIXTURE_COURSE_ID, name: "Fixture course" });
  });

  it("gives each readable row the progress-unavailable line when the read failed", async () => {
    const rows = await rowsOf(FAILED);

    expect(rows[1]).toMatchObject({ kind: "course", line: { kind: "progress-unavailable" } });
  });
});

describe("findLesson and toLessonView", () => {
  it("does not find a ready lesson inside a module that is not ready", async () => {
    const tree = await read();

    expect(findLesson(tree, "hidden-lesson")).toBeUndefined();
    expect(findLesson(tree, "draft-lesson")).toBeUndefined();
  });

  it("keeps only http and https sources", async () => {
    fixture.write(
      "fixture-course/00-basics/01-first/lesson.yaml",
      `id: first-lesson
title: First lesson
type: theory
outcomes: [Reads.]
estimatedMinutes: 10
status: ready
sources:
  - { title: Script, url: "javascript:alert(1)", checkedAt: "2026-10-01" }
  - { title: Web, url: "https://example.com/web", checkedAt: "2026-10-02" }
`,
    );
    const tree = await read();
    const found = findLesson(tree, "first-lesson");
    if (found === undefined) throw new Error("first-lesson not found");

    const view = toLessonView(tree, found);

    expect(view.sources).toEqual([
      { title: "Web", url: "https://example.com/web", checkedAt: "2026-10-02" },
    ]);
    expect(view.module).toEqual({ id: "basics", title: "Basics" });
    expect(view.courseTitle).toBe("Fixture course");
  });

  it("V-hcc-1 marks a lesson with a counted check, not one with no check (FU27)", async () => {
    const tree = await read();

    const marks = ["first-lesson", "second-lesson"].map((id) => {
      const found = findLesson(tree, id);
      if (found === undefined) throw new Error(`${id} not found`);
      return toLessonView(tree, found).hasCountedCheck;
    });

    expect(marks).toEqual([false, true]);
  });

  it("V-hcc-2 leaves a lesson unmarked whose only check is not counted yet (FU27)", async () => {
    makeSecondLessonUncounted(fixture);
    const tree = await read();
    const found = findLesson(tree, "second-lesson");
    if (found === undefined) throw new Error("second-lesson not found");

    const view = toLessonView(tree, found);

    expect(view.hasCountedCheck).toBe(false);
  });
});

describe("toFrameCourses", () => {
  it("names each listed course by its title, or by its id when its course.yaml failed, in list order", () => {
    const frameCourses = toFrameCourses({
      kind: "courses",
      courses: [
        { id: "zzz-course", title: "Zzz course" },
        { id: "aaa-course", title: undefined },
      ],
    });

    expect(frameCourses).toEqual([
      { id: "zzz-course", name: "Zzz course" },
      { id: "aaa-course", name: "aaa-course" },
    ]);
  });

  it("gives no list for a root failure, so the frame shows its two fixed places", () => {
    expect(
      toFrameCourses({ kind: "root-failure", error: new CourseRootReadError(".", "missing") }),
    ).toBeNull();
  });
});

describe("toModuleViews", () => {
  it.each<[string, Record<string, LessonProgressStatus>, (string | null)[]]>([
    ["no row", {}, ["empty", "empty"]],
    ["only an uncounted lesson's row", { u: "completed" }, ["empty", "empty"]],
    ["one lesson started", { a: "in-progress" }, ["half", "empty"]],
    ["one not passed, the other passed", { a: "completed", b: "not-passed" }, ["half", "empty"]],
    ["every counted lesson passed", { a: "completed", b: "completed" }, ["full", "empty"]],
  ])("fills each module's dot from its counted lessons: %s", (_label, rows, dots) => {
    const views = toModuleViews(
      TWO_MODULES,
      readOf("course", Object.entries(rows)),
      NO_MARKS,
      NO_EXAMS,
    );

    expect(views.map((view) => view.dot)).toEqual(dots);
  });

  it("marks the course's next lesson in its own module only", () => {
    const progress = readOf("course", [
      ["a", "completed"],
      ["b", "completed"],
    ]);

    const views = toModuleViews(TWO_MODULES, progress, NO_MARKS, NO_EXAMS);

    expect(views.map((view) => view.marker)).toEqual([null, { kind: "next", lessonId: "c" }]);
  });

  // Each lesson is named by the one step, beside theory, it has; the exam is a quiz whose dir closedExams returned.
  const STEPS = courseOf([
    [
      readyLesson("practice", [commandCheck("c")]),
      readyLesson("quiz", [quizCheck("c")]),
      readyLesson("exam", [quizCheck("c")]),
      readyLesson("theory", []),
    ],
  ]);
  const closed = (checkKind: CheckMark["checkKind"]): CheckMark[] => [
    { checkId: "c", checkKind, mark: "closed" },
  ];
  const CLOSED_MARKS: CheckMarksRead = {
    kind: "read",
    marks: new Map([
      [
        "course",
        new Map([
          ["practice", closed("command")],
          ["quiz", closed("quiz")],
          ["exam", closed("quiz")],
        ]),
      ],
    ]),
  };
  const EXAM_DIRS = new Set(["00-module/exam"]);
  const dotsOf = (progress: ProgressRead, marks: CheckMarksRead): unknown =>
    toModuleViews(STEPS, progress, marks, EXAM_DIRS)[0]?.lessons.map((lesson) => [
      lesson.quiz,
      lesson.practice,
    ]);
  const OPEN_DOTS = [
    [null, "open"],
    ["open", null],
    ["open", null],
    [null, null],
  ];

  it("crosses a closed practice and a closed exam, not a closed ordinary quiz, and leaves a missing step null", () => {
    expect(dotsOf(FIRST_RUN_PROGRESS, CLOSED_MARKS)).toEqual([
      [null, "closed"],
      ["open", null],
      ["closed", null],
      [null, null],
    ]);
  });

  it("keeps every step dot open and the module dot and marker when the marks cannot be read", () => {
    const progress = readOf("course", [["practice", "in-progress"]]);

    const [view] = toModuleViews(STEPS, progress, { kind: "failed" }, NO_EXAMS);

    expect(dotsOf(progress, { kind: "failed" })).toEqual(OPEN_DOTS);
    expect([view?.dot, view?.marker?.lessonId]).toEqual(["half", "practice"]);
  });

  it("shows no module dot, marker or mark while progress cannot be read", () => {
    const [view] = toModuleViews(STEPS, FAILED, CLOSED_MARKS, EXAM_DIRS);

    expect(dotsOf(FAILED, CLOSED_MARKS)).toEqual(OPEN_DOTS);
    expect([view?.dot, view?.marker]).toEqual([null, null]);
  });

  it("names the first module with more than half project lessons as the project", () => {
    const project = (id: string): Lesson => counted(id);
    const other = (id: string): Lesson => ({ ...counted(id), type: "theory" });
    const course = courseOf([
      [project("a"), other("b")],
      [project("c"), project("d"), other("e")],
      [project("f")],
    ]);

    const views = toModuleViews(course, FIRST_RUN_PROGRESS, NO_MARKS, NO_EXAMS);

    expect(views.map((view) => view.isProject)).toEqual([false, true, false]);
  });

  it("keeps a module with no visible lesson, with no lesson, dot or marker", async () => {
    const views = toModuleViews(await read(), FIRST_RUN_PROGRESS, NO_MARKS, NO_EXAMS);

    expect(views[1]).toEqual({
      id: "later",
      title: "Later",
      isProject: false,
      dot: null,
      lessons: [],
      marker: null,
    });
  });
});

describe("visibleLessonsOf", () => {
  it("lists the ready lessons of ready modules in course order with their module", async () => {
    const lessons = visibleLessonsOf(await read());

    expect(lessons.map(({ module, node }) => [module.module.id, node.lesson.id])).toEqual([
      ["basics", "first-lesson"],
      ["basics", "second-lesson"],
    ]);
  });
});
