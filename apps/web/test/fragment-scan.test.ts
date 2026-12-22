// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement, memo } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { CourseTree } from "@/lib/course/read";
import { FIRST_RUN_PROGRESS, findLesson, toCourseProgram } from "@/lib/course/view";
import {
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  readFixtureTree,
} from "@/test/course-fixture";
import { REPO_COURSE_ROOT, repoCourses } from "../e2e/course";
import {
  FragmentScanner,
  forbiddenFragments,
  fragmentsOf,
  MIN_FRAGMENTS,
} from "../e2e/leak-fragments";
import {
  describeServedFragment,
  findServedFragments,
  type LearnerText,
  SERVED_FORMS,
  type ServedForm,
  type ServedFragment,
  servedLearnerTexts,
  servedStrings,
  UnsupportedServedNodeError,
} from "./fragment-scan";

// The e2e leak spec scans the bodies a browser receives, minutes later in CI. This scans the strings the
// pages serve from learner text against the spec's own forbidden set, in every escaped form, so that a grader
// run which only JSON escaping exposes (#193: a "\n" before an import line) is red in the checks job.

// Each bound is 5 times the slowest of 10 measured local runs (5 full-suite under turbo, 5 file-only),
// rounded up to the next 10 s: a CI runner up to 2x slower than the Mac, times up to 2.5x contention variance.
// Slowest measured: setup total 8641 ms, coverage 1 ms, scan 151 ms.
const SETUP_TIMEOUT_MS = 50_000;
const COVERAGE_TIMEOUT_MS = 10_000;
const SCAN_TIMEOUT_MS = 10_000;

const FIRST_LESSON_DIR = "fixture-course/00-basics/01-first";
const THEORY_FILE = `${FIRST_LESSON_DIR}/theory.md`;
const TASK_FILE = `${FIRST_LESSON_DIR}/task.md`;
const FIRST_LESSON_YAML = `${FIRST_LESSON_DIR}/lesson.yaml`;
const BASICS_MODULE_YAML = "fixture-course/00-basics/module.yaml";
const LEARNER_FILE_NAMES = new Set([
  "course.yaml",
  "module.yaml",
  "lesson.yaml",
  "theory.md",
  "task.md",
]);

const IMPORT_GRADER = '"import unittest\\nfrom unittest import mock\\n"';
const IMPORT_FRAGMENT = "nfrom unittest import mock";
const MOCK_FENCE = "```python\nimport datetime\nfrom unittest import mock\n```\n";
// Literals, not SERVED_FORMS: a form dropped from the model must turn the rows red.
const ALL_FORMS: readonly ServedForm[] = ["raw", "json", "html-inline-flight"];
const ESCAPED_FORMS: readonly ServedForm[] = ["json", "html-inline-flight"];

interface Arranged {
  trees: CourseTree[];
  /** The learner text as the e2e allowed corpus holds it (or a superset of it). */
  learnerSource: string;
}

interface FixtureRow {
  id: string;
  name: string;
  grader: string;
  fragment: string;
  arrange(fixture: CourseFixture): Promise<Arranged>;
  expected: ServedFragment[];
}

function findings(
  source: string,
  lessonId: string | null,
  forms: readonly ServedForm[],
  fragment: string,
): ServedFragment[] {
  return forms.map((form) => ({ courseId: FIXTURE_COURSE_ID, lessonId, source, form, fragment }));
}

async function fixtureTrees(fixture: CourseFixture): Promise<CourseTree[]> {
  return [await readFixtureTree(fixture.root)];
}

async function withFile(fixture: CourseFixture, rel: string, text: string): Promise<Arranged> {
  fixture.write(rel, text);
  return { trees: await fixtureTrees(fixture), learnerSource: text };
}

/** Rewrites one line of a fixture file; the line must be there, or the row would test nothing. */
function rewriteLine(fixture: CourseFixture, rel: string, line: string, replacement: string): void {
  const text = readFileSync(fixture.path(rel), "utf8");
  expect(text).toContain(`${line}\n`);
  fixture.write(rel, text.replace(`${line}\n`, `${replacement}\n`));
}

/** Every learner file of the courses, joined: a superset of what the allowed corpus holds of them. */
function learnerFilesText(fixture: CourseFixture, courseIds: readonly string[]): string {
  return courseIds
    .flatMap((courseId) =>
      readdirSync(fixture.path(courseId), { recursive: true, withFileTypes: true }),
    )
    .filter((entry) => entry.isFile() && LEARNER_FILE_NAMES.has(entry.name))
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), "utf8"))
    .join("\n");
}

const firstLessonRoute = "/courses/fixture-course/lessons/first-lesson";

const FIXTURE_ROWS: FixtureRow[] = [
  {
    id: "F1",
    name: "reports a grader run that only the JSON-escaped theory code holds (#193)",
    grader: IMPORT_GRADER,
    fragment: IMPORT_FRAGMENT,
    arrange: (fixture) =>
      withFile(fixture, THEORY_FILE, `# First lesson\n\n## Mocks\n\n${MOCK_FENCE}`),
    expected: findings(THEORY_FILE, "first-lesson", ESCAPED_FORMS, IMPORT_FRAGMENT),
  },
  {
    id: "F2",
    name: "reports the same run in the task text",
    grader: IMPORT_GRADER,
    fragment: IMPORT_FRAGMENT,
    arrange: (fixture) => withFile(fixture, TASK_FILE, `# Task\n\n${MOCK_FENCE}`),
    expected: findings(TASK_FILE, "first-lesson", ESCAPED_FORMS, IMPORT_FRAGMENT),
  },
  {
    id: "F3",
    name: "does not report a run that only a fence line's newline would create",
    grader: IMPORT_GRADER,
    fragment: IMPORT_FRAGMENT,
    arrange: async (fixture) => {
      const theory = "# First lesson\n\n```python\nfrom unittest import mock\n```\n";
      // The whole-file model would report it: the newline after the fence line precedes the import.
      expect(JSON.stringify(theory)).toContain(IMPORT_FRAGMENT);
      return withFile(fixture, THEORY_FILE, theory);
    },
    expected: [],
  },
  {
    id: "F4",
    name: "reports a run that a Markdown backslash escape creates in the served text",
    grader: "probe.assert_called_once_with(frozen_clock)",
    fragment: "probe.assert_called_once_with",
    arrange: (fixture) =>
      withFile(
        fixture,
        THEORY_FILE,
        "# First lesson\n\nCall probe.assert\\_called\\_once\\_with after the run.\n",
      ),
    expected: findings(THEORY_FILE, "first-lesson", ALL_FORMS, "probe.assert_called_once_with"),
  },
  {
    id: "F5",
    name: "reports a run that a newline in a lesson outcome creates in the lesson view",
    grader: IMPORT_GRADER,
    fragment: IMPORT_FRAGMENT,
    arrange: async (fixture) => {
      rewriteLine(
        fixture,
        FIRST_LESSON_YAML,
        "  - Reads the theory.",
        '  - "Reads the theory.\\nfrom unittest import mock"',
      );
      const tree = await readFixtureTree(fixture.root);
      const outcomes = findLesson(tree, "first-lesson")?.node.lesson.outcomes ?? [];
      expect(outcomes).toEqual(["Reads the theory.\nfrom unittest import mock"]);
      return { trees: [tree], learnerSource: outcomes.join("\n") };
    },
    expected: findings("lesson view", "first-lesson", ESCAPED_FORMS, IMPORT_FRAGMENT),
  },
  {
    id: "F6",
    name: "reports a run that only the table of contents joins from a heading with inline code",
    grader: 'HINT = "Patch datetime.now in the stamp module"',
    fragment: "Patch datetime.now in the stamp module",
    arrange: (fixture) =>
      withFile(
        fixture,
        THEORY_FILE,
        "# First lesson\n\n## Patch `datetime.now` in the stamp module\n\nText.\n",
      ),
    expected: findings(
      THEORY_FILE,
      "first-lesson",
      ALL_FORMS,
      "Patch datetime.now in the stamp module",
    ),
  },
  {
    id: "F7",
    name: "reports a run that the catalog, the step rail of every lesson of the module and the dashboard program join from the lesson number and title",
    grader: 'ROW = "01. First lesson of the basics"',
    fragment: "01. First lesson of the basics",
    arrange: async (fixture) => {
      rewriteLine(
        fixture,
        FIRST_LESSON_YAML,
        "title: First lesson",
        "title: First lesson of the basics module",
      );
      return {
        trees: await fixtureTrees(fixture),
        learnerSource: learnerFilesText(fixture, [FIXTURE_COURSE_ID]),
      };
    },
    expected: [
      ...findings("catalog page", null, ALL_FORMS, "01. First lesson of the basics"),
      ...findings("lesson page", "first-lesson", ALL_FORMS, "01. First lesson of the basics"),
      ...findings("lesson page", "second-lesson", ALL_FORMS, "01. First lesson of the basics"),
      ...findings("dashboard page", null, ALL_FORMS, "01. First lesson of the basics"),
    ],
  },
  {
    id: "F8",
    name: "reports a run that the catalog and the dashboard program join from the module number and title",
    grader: 'MODULE = "00. Basics of the stamp mod"',
    fragment: "00. Basics of the stamp mod",
    arrange: async (fixture) => {
      rewriteLine(
        fixture,
        BASICS_MODULE_YAML,
        "title: Basics",
        "title: Basics of the stamp module",
      );
      return {
        trees: await fixtureTrees(fixture),
        learnerSource: learnerFilesText(fixture, [FIXTURE_COURSE_ID]),
      };
    },
    expected: [
      ...findings("catalog page", null, ALL_FORMS, "00. Basics of the stamp mod"),
      ...findings("dashboard page", null, ALL_FORMS, "00. Basics of the stamp mod"),
    ],
  },
  {
    id: "F9",
    name: "reports a run that a lesson route joins from the course and lesson ids",
    grader: `URL = "${firstLessonRoute}"`,
    fragment: firstLessonRoute,
    // second-lesson's prerequisite links first-lesson, its own theory step's lesson crumb links it, and the catalog
    // line and the dashboard program link it.
    arrange: async (fixture) => ({
      trees: await fixtureTrees(fixture),
      learnerSource: learnerFilesText(fixture, [FIXTURE_COURSE_ID]),
    }),
    expected: [
      ...findings("catalog page", null, ALL_FORMS, firstLessonRoute),
      ...findings("lesson page", "first-lesson", ALL_FORMS, firstLessonRoute),
      ...findings("lesson page", "second-lesson", ALL_FORMS, firstLessonRoute),
      ...findings("dashboard page", null, ALL_FORMS, firstLessonRoute),
    ],
  },
];

describe("the served-string scan of a fixture course", () => {
  let fixture: CourseFixture;

  beforeEach(() => {
    fixture = createCourseFixture();
  });

  afterEach(() => {
    fixture.remove();
  });

  it.each(FIXTURE_ROWS)("$id $name", async ({ grader, fragment, arrange, expected }) => {
    expect(fragmentsOf(grader)).toEqual([fragment]);
    const { trees, learnerSource } = await arrange(fixture);
    // So the spec's allowed-corpus filter would keep the fragment.
    expect(learnerSource).not.toContain(fragment);
    const scanner = new FragmentScanner(fragmentsOf(grader));

    const found = findServedFragments(scanner, await servedLearnerTexts(trees, fixture.root));

    expect(found).toEqual(expected);
  });
});

class Box {
  label = "served";
}

describe("the served-string walk", () => {
  it("W1 refuses an element type it cannot serialize", () => {
    const Memoized = memo(function Empty(): null {
      return null;
    });

    expect(() => servedStrings(createElement(Memoized))).toThrow(UnsupportedServedNodeError);
  });

  it("W2 refuses an async component", () => {
    async function AsyncPart(): Promise<null> {
      return null;
    }

    expect(() => servedStrings(createElement(AsyncPart))).toThrow(UnsupportedServedNodeError);
  });

  it("W3 refuses a Map, which Flight writes by its contents", () => {
    expect(() => servedStrings({ m: new Map([["k", "v"]]) })).toThrow(UnsupportedServedNodeError);
  });

  it("W4 refuses a plain object that Flight writes through its iterator", () => {
    const iterable = {
      *[Symbol.iterator](): Generator<string> {
        yield "served";
      },
    };

    expect(() => servedStrings(iterable)).toThrow(UnsupportedServedNodeError);
  });

  it("W5 collects the element keys and property names Flight writes", () => {
    const strings = servedStrings({ "served-name": createElement("li", { key: "served-key" }) });

    expect(strings).toContain("served-name");
    expect(strings).toContain("served-key");
  });

  it("W6 refuses a class instance", () => {
    expect(() => servedStrings({ box: new Box() })).toThrow(UnsupportedServedNodeError);
  });

  it("W7 refuses a function value", () => {
    expect(() => servedStrings({ onSelect: () => undefined })).toThrow(UnsupportedServedNodeError);
  });
});

describe("the repository course", () => {
  let fragments: string[];
  let theoryFragments: Map<string, string[]>;
  let scanner: FragmentScanner;
  let trees: CourseTree[];
  let texts: LearnerText[];

  beforeAll(async () => {
    const started = performance.now();
    ({ fragments, theoryFragments } = await forbiddenFragments());
    const built = performance.now();
    scanner = new FragmentScanner(fragments);
    const indexed = performance.now();
    trees = await repoCourses();
    texts = await servedLearnerTexts(trees, REPO_COURSE_ROOT);
    const finished = performance.now();
    const stringCount = texts.reduce((count, text) => count + text.strings.length, 0);
    // Lesson ids are unique within a course only.
    const lessonCount = new Set(
      texts.flatMap((text) =>
        text.lessonId === null ? [] : [`${text.courseId}/${text.lessonId}`],
      ),
    ).size;
    console.log(
      `fragment scan setup: ${fragments.length} fragments in ${Math.round(built - started)} ms, ` +
        `scanner in ${Math.round(indexed - built)} ms, ${texts.length} texts (${stringCount} strings, ` +
        `${lessonCount} lessons) in ${Math.round(finished - indexed)} ms, ` +
        `total ${Math.round(finished - started)} ms`,
    );
  }, SETUP_TIMEOUT_MS);

  it(
    "C1 every visible lesson's theory reaches the scan",
    () => {
      const started = performance.now();
      const lessons = trees.flatMap((tree) =>
        toCourseProgram(tree, FIRST_RUN_PROGRESS)
          .modules.flatMap((module) => module.lessons)
          .map((lesson) => ({ courseId: tree.id, lessonId: lesson.id })),
      );
      const unreached = lessons.filter(({ courseId, lessonId }) => {
        const theoryStrings = texts
          .filter(
            (text) =>
              text.courseId === courseId &&
              text.lessonId === lessonId &&
              text.source.endsWith("/theory.md"),
          )
          .flatMap((text) => text.strings);
        const expectedFragments = theoryFragments.get(lessonId) ?? [];
        return !expectedFragments.some((fragment) =>
          theoryStrings.some((text) => text.includes(fragment)),
        );
      });

      expect(lessons.length).toBeGreaterThan(0);
      expect(unreached, "lessons none of whose theory fragments is in a scanned string").toEqual(
        [],
      );
      console.log(
        `fragment scan coverage: ${lessons.length} lessons in ${Math.round(performance.now() - started)} ms`,
      );
    },
    COVERAGE_TIMEOUT_MS,
  );

  it(
    "C2 the repository course serves no grader fragment in any form",
    () => {
      const started = performance.now();
      expect(fragments.length).toBeGreaterThanOrEqual(MIN_FRAGMENTS);

      const lines = findServedFragments(scanner, texts).map(describeServedFragment);
      for (const line of lines) console.log(`fragment scan finding: ${line}`);

      expect(
        lines,
        "grader fragments in strings the pages serve; the e2e leak spec may fail on the same. `json` and " +
          "`html-inline-flight` hits exist only after JSON escaping (a newline or tab before the run). Find " +
          "the grader source with `rg -F '<fragment>' course/`",
      ).toEqual([]);
      const stringCount = texts.reduce((count, text) => count + text.strings.length, 0);
      console.log(
        `fragment scan: ${stringCount} strings scanned in ${SERVED_FORMS.length} forms in ` +
          `${Math.round(performance.now() - started)} ms`,
      );
    },
    SCAN_TIMEOUT_MS,
  );
});
