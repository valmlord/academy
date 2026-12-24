// @vitest-environment node
import { inspect } from "node:util";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type StepRailView, toStepRailView } from "@/lib/lesson-steps/rail-view";
import type { CheckMark, CheckMarksRead } from "@/lib/progress/check-marks";
import { type QuizCheck, quizHashOf } from "@/lib/quiz/grade";
import { type OrdinaryQuizState, ordinaryQuizViewData } from "@/lib/quiz/ordinary-view-data";
import { type QuizView, toOrdinaryQuizView, toQuizView } from "@/lib/quiz/view";
import { type QuizProgress, quizViewData } from "@/lib/quiz/view-data";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  fixtureSource,
  makeBrokenCourseReadable,
  recordingCourseFs,
  VISIBLE_MARKER,
} from "@/test/course-fixture";
import { readCourseList, readEveryCourse } from "./courses";
import { learnerFiles } from "./files";
import type { CourseFs } from "./node-fs";
import { readQuizFile } from "./quiz-file";
import type { CourseTree } from "./read";
import { readLessonText } from "./text";
import {
  FIRST_RUN_PROGRESS,
  findLesson,
  NO_LESSON_STATUSES,
  toCourseProgram,
  toDashboardHome,
  toDashboardView,
  toLessonView,
  toModuleViews,
  toMyCourseRows,
} from "./view";

// Layer 1 of the leak defence (design 7): grader material in the fixture carries "CANARY-"; nothing built
// for a page may hold it, and the loader may request no file outside the learner listing. The root holds two
// courses, one failing, so the defence is checked per course (ADR-0009 item 10).

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
});

afterEach(() => {
  fixture.remove();
});

interface ScannedRail {
  view: StepRailView;
  /** The lesson's directory, which no view carries. */
  dir: string;
}

interface Scan {
  rendered: string;
  trees: CourseTree[];
  failingCourseIds: string[];
  rails: ScannedRail[];
}

// Every check of the courses with both marks, so the module views see a match for each check.
function everyMark(trees: readonly CourseTree[]): CheckMarksRead {
  const courses = trees.map((tree) => {
    const lessons = tree.modules
      .flatMap((module) => module.lessons)
      .map(({ lesson }): [string, CheckMark[]] => [
        lesson.id,
        lesson.checks.flatMap((check): CheckMark[] => [
          { checkId: check.id, checkKind: check.kind, mark: "passed" },
          { checkId: check.id, checkKind: check.kind, mark: "closed" },
        ]),
      ]);
    return [tree.id, new Map(lessons)] as const;
  });
  return { kind: "read", marks: new Map(courses) };
}

function everyLessonDir(trees: readonly CourseTree[]): ReadonlySet<string> {
  return new Set(
    trees.flatMap((tree) => tree.modules.flatMap((module) => module.lessons.map(({ dir }) => dir))),
  );
}

async function scanEveryCourse(fs: CourseFs): Promise<Scan> {
  const every = await readEveryCourse(fixtureSource(fixture.root, fs));
  if (every.kind === "root-failure") throw every.error;
  const trees: CourseTree[] = [];
  const failingCourseIds: string[] = [];
  const views: unknown[] = [];
  const texts: string[] = [];
  const rails: ScannedRail[] = [];
  for (const course of every.courses) {
    if (course.kind === "course-failure") {
      failingCourseIds.push(course.error.courseId);
      views.push(course.error);
      continue;
    }
    const { tree } = course;
    trees.push(tree);
    views.push(
      toCourseProgram(tree, FIRST_RUN_PROGRESS),
      toDashboardView(tree, NO_LESSON_STATUSES),
      toModuleViews(tree, FIRST_RUN_PROGRESS, everyMark([tree]), new Set()),
    );
    for (const module of tree.modules) {
      for (const node of module.lessons) {
        const found = findLesson(tree, node.lesson.id);
        if (found === undefined) continue;
        const { dir } = found.node;
        const view = toStepRailView({
          tree,
          lessonId: node.lesson.id,
          step: "theory",
          progress: FIRST_RUN_PROGRESS,
          marks: everyMark([tree]),
          closedExamDirs: new Set(),
        });
        rails.push({ view, dir });
        views.push(toLessonView(tree, found), view);
        texts.push(await readLessonText(fs, fixture.root, dir, "theory"));
        texts.push(await readLessonText(fs, fixture.root, dir, "task"));
      }
    }
  }
  views.push(
    toDashboardHome(every.courses, FIRST_RUN_PROGRESS, everyMark(trees), everyLessonDir(trees)),
    toMyCourseRows(every.courses, FIRST_RUN_PROGRESS),
  );
  return {
    rendered: inspect(views, { depth: Infinity }) + texts.join("\n"),
    trees,
    failingCourseIds,
    rails,
  };
}

describe("course views and texts", () => {
  it("carry no grader material and request only learner files, beside a failing course", async () => {
    const { fs, calls } = recordingCourseFs();

    const { rendered, trees, failingCourseIds } = await scanEveryCourse(fs);

    const allowed = [
      ...trees.flatMap((tree) => learnerFiles(tree)),
      ...failingCourseIds.map((courseId) => `${courseId}/course.yaml`),
    ].map((rel) => `readText ${JSON.stringify(rel)}`);
    expect(failingCourseIds).toEqual([BROKEN_COURSE_ID]);
    expect(rendered).not.toContain("CANARY-");
    expect(rendered).toContain(VISIBLE_MARKER);
    expect(calls.filter((call) => !allowed.includes(call))).toEqual(['listDirs ""']);
  });

  it("carry no grader material of either course once both read", async () => {
    makeBrokenCourseReadable(fixture);
    const { fs, calls } = recordingCourseFs();

    const { rendered, trees } = await scanEveryCourse(fs);

    const allowed = trees
      .flatMap((tree) => learnerFiles(tree))
      .map((rel) => `readText ${JSON.stringify(rel)}`);
    expect(trees.map((tree) => tree.id)).toEqual([BROKEN_COURSE_ID, "fixture-course"]);
    expect(rendered).not.toContain("CANARY-");
    expect(rendered).toContain(VISIBLE_MARKER);
    expect(calls.filter((call) => !allowed.includes(call))).toEqual(['listDirs ""']);
  });
});

describe("the rail views", () => {
  it("carry no directory of their lesson", async () => {
    const { rails } = await scanEveryCourse(recordingCourseFs().fs);

    expect(rails.length).toBeGreaterThan(0);
    for (const { view, dir } of rails) {
      expect(inspect(view, { depth: Infinity })).not.toContain(dir);
    }
  });
});

describe("the course list read", () => {
  it("requests only each listed course's course.yaml, once both read", async () => {
    makeBrokenCourseReadable(fixture);
    const { fs, calls } = recordingCourseFs();

    const list = await readCourseList(fixtureSource(fixture.root, fs));

    expect(list.kind).toBe("courses");
    expect(calls).toEqual([
      'listDirs ""',
      'readText "broken-course/course.yaml"',
      'readText "fixture-course/course.yaml"',
    ]);
  });
});

// The fixture's quiz holds its canary only in the explanation (test/course-fixture.ts).
async function fixtureQuiz(): Promise<{ quiz: QuizFile; check: QuizCheck }> {
  const { fs } = recordingCourseFs();
  const every = await readEveryCourse(fixtureSource(fixture.root, fs));
  if (every.kind === "root-failure") throw every.error;
  const tree = every.courses.find((course) => course.kind === "course")?.tree;
  const found = tree === undefined ? undefined : findLesson(tree, "second-lesson");
  const check = found?.node.lesson.checks.find(
    (candidate): candidate is QuizCheck => candidate.kind === "quiz",
  );
  if (found === undefined || check === undefined) throw new Error("no fixture quiz");
  return { quiz: await readQuizFile(fs, fixture.root, found.node.dir), check };
}

describe("the quiz view", () => {
  async function renderedQuiz(progress: QuizProgress): Promise<string> {
    const { quiz, check } = await fixtureQuiz();
    const view = toQuizView(quizViewData(quiz, check, progress, null));
    return renderToStaticMarkup(createElement(Fragment, null, ...viewNodes(view)));
  }

  function viewNodes(view: QuizView): ReactNode[] {
    return [
      JSON.stringify({ ...view, questions: null, review: null }),
      ...view.questions.flatMap((question) => [
        question.prompt,
        ...question.options.map((o) => o.text),
      ]),
      ...(view.review ?? []).map((entry) => entry.explanation),
    ];
  }

  it("carries no explanation before the quiz is passed or closed", async () => {
    const rendered = await renderedQuiz({ failedCount: 0, hasPassed: false, isClosed: false });

    expect(rendered).not.toContain("CANARY-");
    expect(rendered).toContain("Which option is right?");
  });

  it("carries the explanation once the quiz is closed, so the canary can be found", async () => {
    const rendered = await renderedQuiz({ failedCount: 3, hasPassed: false, isClosed: true });

    expect(rendered).toContain("CANARY-CHECKS-7");
  });
});

describe("the ordinary quiz view", () => {
  const NOTHING_CHECKED: OrdinaryQuizState = { hasPassed: false, open: null, newest: null };

  // A React element holds its Markdown as a prop, so inspect shows every string the view carries.
  async function serialisedQuiz(stateOf: (quiz: QuizFile) => OrdinaryQuizState): Promise<string> {
    const { quiz, check } = await fixtureQuiz();
    const data = ordinaryQuizViewData(quiz, check, stateOf(quiz), "fresh-attempt");
    return inspect(toOrdinaryQuizView(data), { depth: Infinity });
  }

  it("carries no explanation while nothing is checked", async () => {
    const serialised = await serialisedQuiz(() => NOTHING_CHECKED);

    expect(serialised).not.toContain("CANARY-");
    expect(serialised).toContain("Which option is right?");
  });

  it("carries no explanation of a question answered wrong", async () => {
    const serialised = await serialisedQuiz((quiz) => ({
      ...NOTHING_CHECKED,
      open: {
        attemptId: "open-attempt",
        answers: { "fixture-question": ["b"] },
        quizHash: quizHashOf(quiz),
      },
    }));

    expect(serialised).not.toContain("CANARY-");
    expect(serialised).toContain("isCorrect: false");
  });

  it("carries the explanation with the result of a passed attempt, so the canary can be found", async () => {
    const serialised = await serialisedQuiz(() => ({
      hasPassed: true,
      open: null,
      newest: {
        attemptNumber: 1,
        answers: { "fixture-question": ["a"] },
        correctCount: 1,
        questionCount: 1,
        isPassed: true,
      },
    }));

    expect(serialised).toContain("CANARY-CHECKS-7");
  });
});
