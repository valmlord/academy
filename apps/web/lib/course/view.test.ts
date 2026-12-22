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
import { commandCheck, hiddenTaskCheck } from "@/test/progress-facts";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import { readEveryCourse } from "./courses";
import { CourseRootReadError } from "./errors";
import type { CourseTree } from "./read";
import {
  type CatalogLessonView,
  type CatalogView,
  type DashboardPageView,
  type DashboardView,
  FIRST_RUN_PROGRESS,
  findLesson,
  NO_LESSON_STATUSES,
  toCatalogView,
  toDashboardPage,
  toDashboardView,
  toFrameCourses,
  toLessonView,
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

describe("toCatalogView", () => {
  it("shows only ready lessons of ready modules, and a module without one as not available", async () => {
    const view = toCatalogView(await read(), FIRST_RUN_PROGRESS);

    expect(view.modules.map((m) => [m.id, m.isAvailable, m.lessons.map((l) => l.id)])).toEqual([
      ["basics", true, ["first-lesson", "second-lesson"]],
      ["later", false, []],
    ]);
  });

  it("keeps a ready module with no ready lesson as not available", async () => {
    fixture.write(
      "fixture-course/00-basics/module.yaml",
      "id: basics\ntitle: Basics\nsummary: S.\nstatus: ready\nlessons:\n  - 03-draft\n",
    );

    const view = toCatalogView(await read(), FIRST_RUN_PROGRESS);

    expect(view.modules[0]).toMatchObject({ isAvailable: false, lessons: [] });
  });

  it("lists only visible prerequisites, in lesson.yaml order", async () => {
    const view = toCatalogView(await read(), FIRST_RUN_PROGRESS);

    const second = view.modules[0]?.lessons[1];

    expect(second?.prerequisites).toEqual([{ id: "first-lesson", title: "First lesson" }]);
  });

  const catalogReadOf = (
    courseId: string,
    rows: [string, LessonProgressStatus][],
  ): ProgressRead => ({
    kind: "read",
    progress: new Map([[courseId, new Map(rows)]]),
  });
  const lessonsOf = async (progress: ProgressRead): Promise<CatalogLessonView[]> =>
    toCatalogView(await read(), progress).modules.flatMap((module) => module.lessons);

  it("gives each visible lesson its stored outcome, and a lesson without a row not started", async () => {
    const stored = catalogReadOf(FIXTURE_COURSE_ID, [
      ["first-lesson", "completed"],
      ["second-lesson", "not-passed"],
    ]);

    const view = toCatalogView(await read(), stored);
    const firstRun = await lessonsOf(FIRST_RUN_PROGRESS);

    expect(view.isProgressUnavailable).toBe(false);
    expect(view.modules.flatMap((m) => m.lessons.map((l) => l.status))).toEqual([
      "passed",
      "not-passed",
    ]);
    expect(firstRun.map((l) => l.status)).toEqual(["not-started", "not-started"]);
  });

  it.each<[string, LessonProgressStatus | null]>([
    ["no row", null],
    ["in-progress", "in-progress"],
    ["not-passed", "not-passed"],
  ])("lists a prerequisite stored as %s (AC5)", async (_name, status) => {
    const rows: [string, LessonProgressStatus][] =
      status === null ? [] : [["first-lesson", status]];

    const lessons = await lessonsOf(catalogReadOf(FIXTURE_COURSE_ID, rows));

    expect(lessons[1]?.prerequisites).toEqual([{ id: "first-lesson", title: "First lesson" }]);
  });

  it("hides a prerequisite stored as completed (AC5)", async () => {
    const stored = catalogReadOf(FIXTURE_COURSE_ID, [["first-lesson", "completed"]]);

    const lessons = await lessonsOf(stored);

    expect(lessons[1]?.prerequisites).toEqual([]);
  });

  it("takes the statuses of its own course only", async () => {
    const otherCourse = catalogReadOf(BROKEN_COURSE_ID, [["first-lesson", "completed"]]);

    const lessons = await lessonsOf(otherCourse);

    expect(lessons.map((l) => l.status)).toEqual(["not-started", "not-started"]);
    expect(lessons[1]?.prerequisites).toEqual([{ id: "first-lesson", title: "First lesson" }]);
  });

  it("shows no status and no prerequisite when progress cannot be read (AC9)", async () => {
    const tree = await read();

    const failed = toCatalogView(tree, { kind: "failed" });
    const readView = toCatalogView(tree, FIRST_RUN_PROGRESS);

    expect(failed.isProgressUnavailable).toBe(true);
    const lessons = failed.modules.flatMap((module) => module.lessons);
    expect(lessons.map((l) => [l.status, l.prerequisites])).toEqual([
      [null, []],
      [null, []],
    ]);
    const withoutProgress = (view: CatalogView): unknown =>
      view.modules.map((m) => ({
        ...m,
        lessons: m.lessons.map(({ status: _s, prerequisites: _p, ...lesson }) => lesson),
      }));
    expect(withoutProgress(failed)).toEqual(withoutProgress(readView));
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
      type: "artifact",
      estimatedMinutes: 20,
      moduleTitle: "Basics",
      isStarted: false,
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

describe("toDashboardPage", () => {
  it("takes the Card course as the first course in list order with a next lesson", async () => {
    makeBrokenCourseReadable(fixture);
    writeTheoryOnlyCourse(fixture, "a-theory-course");
    const every = await readEveryCourse(fixtureSource(fixture.root));

    const page = toDashboardPage(every.kind === "courses" ? every.courses : [], FIRST_RUN_PROGRESS);

    const brokenLesson = {
      id: "broken-lesson",
      title: "Broken lesson",
      type: "artifact",
      estimatedMinutes: 10,
      moduleTitle: "Only module",
      isStarted: false,
    };
    expect(page.card).toEqual({
      kind: "next",
      courseId: BROKEN_COURSE_ID,
      courseTitle: "Broken course",
      lesson: brokenLesson,
      isProgressUnavailable: false,
    });
    expect(page.isProgressUnavailable).toBe(false);
    expect(page.blocks).toEqual([
      { form: "empty", courseId: "a-theory-course", courseTitle: THEORY_COURSE_TITLE },
      {
        form: "readable",
        courseId: BROKEN_COURSE_ID,
        courseTitle: "Broken course",
        nextLesson: null,
        progress: {
          passedLessons: 0,
          totalLessons: 1,
          modules: [
            { id: "only", title: "Only module", isAvailable: true, lessonCount: 1, passedCount: 0 },
          ],
        },
      },
      {
        form: "readable",
        courseId: FIXTURE_COURSE_ID,
        courseTitle: "Fixture course",
        nextLesson: {
          id: "second-lesson",
          title: "Second lesson",
          type: "artifact",
          estimatedMinutes: 20,
          moduleTitle: "Basics",
          isStarted: false,
        },
        progress: {
          passedLessons: 0,
          totalLessons: 1,
          modules: [
            { id: "basics", title: "Basics", isAvailable: true, lessonCount: 1, passedCount: 0 },
            { id: "later", title: "Later", isAvailable: false, lessonCount: 0, passedCount: 0 },
          ],
        },
      },
    ]);
  });

  it("puts each failing course in its list place as an error block, named by its title or else its id", async () => {
    breakFixtureModule();
    writeTheoryOnlyCourse(fixture, "z-theory-course");
    const every = await readEveryCourse(fixtureSource(fixture.root));

    const page = toDashboardPage(every.kind === "courses" ? every.courses : [], FIRST_RUN_PROGRESS);

    expect(page.card).toBeNull();
    expect(page.blocks).toEqual([
      { form: "error", courseId: BROKEN_COURSE_ID, courseName: BROKEN_COURSE_ID },
      { form: "error", courseId: FIXTURE_COURSE_ID, courseName: "Fixture course" },
      { form: "empty", courseId: "z-theory-course", courseTitle: THEORY_COURSE_TITLE },
    ]);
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

/** The next lesson's id and whether it is started, the course's passed count, each module's passed count. */
type StatusesOutcome = [next: string | null, isStarted: boolean, passed: number, modules: number[]];

describe("toDashboardView over stored statuses", () => {
  it.each<[string, Record<string, LessonProgressStatus>, StatusesOutcome]>([
    ["T1 no rows: a is next, not started, nothing passed", {}, ["a", false, 0, [0, 0]]],
    ["T2 a in progress: a is next and started", { a: "in-progress" }, ["a", true, 0, [0, 0]]],
    [
      "T3 a completed: b is next, one passed in module 0",
      { a: "completed" },
      ["b", false, 1, [1, 0]],
    ],
    [
      "T4 a not passed: b is next, a counts in the total only",
      { a: "not-passed" },
      ["b", false, 0, [0, 0]],
    ],
    [
      "T5 every lesson completed: no next, all passed",
      { a: "completed", b: "completed", c: "completed" },
      [null, false, 3, [2, 1]],
    ],
    [
      "T6 a completed and the rest not passed: no next, one passed",
      { a: "completed", b: "not-passed", c: "not-passed" },
      [null, false, 1, [1, 0]],
    ],
    [
      "T7 rows of an uncounted and an unknown lesson count nowhere",
      { u: "completed", gone: "completed" },
      ["a", false, 0, [0, 0]],
    ],
  ])("%s", (_row, rows, expected) => {
    const view = toDashboardView(TWO_MODULES, new Map(Object.entries(rows)));

    expect([
      view.next?.id ?? null,
      view.next?.isStarted ?? false,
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
  it("counts completed lessons, picks the first unfinished one and marks it started by its row (P1-P4)", () => {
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
        if (unfinished !== undefined) {
          expect(view.next?.isStarted).toBe(unfinished.status !== null);
        }
        expect(view.passedLessons).toBeGreaterThanOrEqual(0);
        expect(view.passedLessons).toBeLessThanOrEqual(view.totalLessons);
      }),
    );
  });
});

describe("toDashboardPage over a progress read", () => {
  const pageOf = async (progress: ProgressRead): Promise<DashboardPageView> => {
    const every = await readEveryCourse(fixtureSource(fixture.root));
    return toDashboardPage(every.kind === "courses" ? every.courses : [], progress);
  };

  const readOf = (courseId: string, rows: [string, LessonProgressStatus][]): ProgressRead => ({
    kind: "read",
    progress: new Map([[courseId, new Map(rows)]]),
  });

  const FAILED: ProgressRead = { kind: "failed" };

  const fixtureBlock = (passedLessons: number) => ({
    form: "readable",
    courseId: FIXTURE_COURSE_ID,
    courseTitle: "Fixture course",
    nextLesson: null,
    progress: {
      passedLessons,
      totalLessons: 1,
      modules: [
        {
          id: "basics",
          title: "Basics",
          isAvailable: true,
          lessonCount: 1,
          passedCount: passedLessons,
        },
        { id: "later", title: "Later", isAvailable: false, lessonCount: 0, passedCount: 0 },
      ],
    },
  });

  it("E1 shows the end Card as passed when the only counted lesson is completed", async () => {
    const page = await pageOf(readOf(FIXTURE_COURSE_ID, [["second-lesson", "completed"]]));

    expect(page.card).toEqual({
      kind: "end",
      courseId: FIXTURE_COURSE_ID,
      courseTitle: "Fixture course",
      isAllPassed: true,
    });
    expect(page.blocks[1]).toEqual(fixtureBlock(1));
  });

  it("E2 shows the end Card as finished when the only counted lesson is not passed", async () => {
    const page = await pageOf(readOf(FIXTURE_COURSE_ID, [["second-lesson", "not-passed"]]));

    expect(page.card).toMatchObject({ kind: "end", isAllPassed: false });
    expect(page.blocks[1]).toEqual(fixtureBlock(0));
  });

  it("E3 takes the Card from the next course when the first one has every lesson finished", async () => {
    makeBrokenCourseReadable(fixture);

    const page = await pageOf(readOf(BROKEN_COURSE_ID, [["broken-lesson", "completed"]]));

    expect(page.card).toMatchObject({
      kind: "next",
      courseId: FIXTURE_COURSE_ID,
      lesson: { id: "second-lesson", isStarted: false },
    });
  });

  it("F1 shows the first counted lesson and heading-only blocks when the read failed (ES3)", async () => {
    makeBrokenCourseReadable(fixture);
    writeTheoryOnlyCourse(fixture, "a-theory-course");

    const page = await pageOf(FAILED);

    expect(page.card).toMatchObject({
      kind: "next",
      courseId: BROKEN_COURSE_ID,
      lesson: { id: "broken-lesson", isStarted: false },
      isProgressUnavailable: true,
    });
    expect(page.isProgressUnavailable).toBe(true);
    expect(page.blocks).toEqual([
      { form: "empty", courseId: "a-theory-course", courseTitle: THEORY_COURSE_TITLE },
      {
        form: "readable",
        courseId: BROKEN_COURSE_ID,
        courseTitle: "Broken course",
        nextLesson: null,
        progress: null,
      },
      {
        form: "readable",
        courseId: FIXTURE_COURSE_ID,
        courseTitle: "Fixture course",
        nextLesson: null,
        progress: null,
      },
    ]);
  });

  it("F2 shows no progress error when the read failed and no Card is shown (ES4)", async () => {
    // Only the theory course: fixture-course would count a lesson and bring a Card.
    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, "a-theory-course");

    const page = await pageOf(FAILED);

    expect(page.card).toBeNull();
    expect(page.isProgressUnavailable).toBe(false);
    expect(page.blocks).toEqual([
      { form: "empty", courseId: "a-theory-course", courseTitle: THEORY_COURSE_TITLE },
    ]);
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
