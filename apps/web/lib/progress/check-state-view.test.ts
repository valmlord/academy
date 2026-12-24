// @vitest-environment node
import { inspect } from "node:util";
import type { Lesson } from "@academy/lesson-schema/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type CourseFixture,
  createCourseFixture,
  readFixtureTree,
  VISIBLE_CHECK_TITLE,
} from "@/test/course-fixture";
import { BASE_TIME, commandCheck, lessonFacts, quizCheck } from "@/test/progress-facts";
import {
  hasPracticeAttemptIn,
  latestAttemptRecordIdOf,
  toAttemptView,
  toCheckStateView,
} from "./check-state";
import { type AttemptFact, evaluateLesson, type LessonFacts, type ResultFact } from "./rules";
import { SHIPPED_CHECK_KINDS } from "./shipped-kinds";

// Layer 1 of the leak defence for the check-state views (ADR-0009 item 3 as amended by #101): over every
// lesson of the canary fixture, no grader field and no CANARY- string reaches a view, and the check title
// (learner text) does.

const FORBIDDEN_KEYS = new Set([
  "run",
  "file",
  "rubric",
  "task",
  "verify",
  "answers",
  "workspace",
  "score",
]);

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
});

afterEach(() => {
  fixture.remove();
});

async function fixtureLessons(): Promise<Lesson[]> {
  const tree = await readFixtureTree(fixture.root);
  return tree.modules.flatMap((module) => module.lessons.map((node) => node.lesson));
}

function emptyFacts(lesson: Lesson): LessonFacts {
  return {
    checks: lesson.checks,
    shippedKinds: SHIPPED_CHECK_KINDS,
    hasProgressRow: false,
    attempts: [],
    results: [],
    closures: [],
  };
}

/**
 * A failed attempt with a result for every check, so the result path of every check kind runs, then a
 * running attempt over every check, the first with a committed result carrying a message.
 */
function runningFacts(lesson: Lesson): LessonFacts {
  const startedAt = new Date(Date.UTC(2026, 10, 1, 9));
  const [first] = lesson.checks;
  const earlierStart = new Date(startedAt.getTime() - 60_000);
  const earlierEnd = new Date(startedAt.getTime() - 30_000);
  const earlier = lesson.checks.map(
    (check): ResultFact => ({
      attemptId: "attempt-0",
      attemptStartedAt: earlierStart,
      checkId: check.id,
      checkKind: check.kind,
      status: "failed",
      isFormatError: false,
      isBudgetExhausted: false,
      message: "earlier failure",
      rawError: null,
      costUsd: null,
      finishedAt: earlierEnd,
      quizQuestionCount: null,
    }),
  );
  const current: ResultFact[] =
    first === undefined
      ? []
      : [
          {
            attemptId: "attempt-1",
            attemptStartedAt: startedAt,
            checkId: first.id,
            checkKind: first.kind,
            status: "failed",
            isFormatError: false,
            isBudgetExhausted: false,
            message: "expected 3 lines, got 2",
            rawError: null,
            costUsd: "0.010000",
            quizQuestionCount: null,
            finishedAt: new Date(startedAt.getTime() + 1_000),
          },
        ];
  const included = lesson.checks.map((check) => ({ checkId: check.id, checkKind: check.kind }));
  return {
    ...emptyFacts(lesson),
    hasProgressRow: true,
    attempts: [
      {
        attemptId: "attempt-0",
        status: "failed",
        startedAt: earlierStart,
        finishedAt: earlierEnd,
        includedChecks: included,
      },
      {
        attemptId: "attempt-1",
        status: "running",
        startedAt,
        finishedAt: null,
        includedChecks: included,
      },
    ],
    results: [...earlier, ...current],
  };
}

function viewsOf(lesson: Lesson): unknown[] {
  const empty = evaluateLesson(emptyFacts(lesson));
  const facts = runningFacts(lesson);
  const running = evaluateLesson(facts);
  const live = new Map(lesson.checks.slice(1).map((check) => [check.id, new Date()]));
  // Every attempt's view, as readAttempt returns it, and the running one inside the check-state view.
  const attemptViews = facts.attempts.map((attempt) => toAttemptView(attempt, running, live));
  const runningView = attemptViews.find((view) => view.status === "running") ?? null;
  return [
    toCheckStateView(lesson, empty, null, null, false, null),
    toCheckStateView(
      lesson,
      running,
      "in-progress",
      runningView,
      hasPracticeAttemptIn(facts.attempts),
      latestAttemptRecordIdOf(facts.attempts),
    ),
    ...attemptViews,
  ];
}

function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value === null || typeof value !== "object" || value instanceof Date) return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...keysOf(child)]);
}

describe("check-state views", () => {
  it("carry no CANARY- string of any fixture lesson and show the check title", async () => {
    const views = (await fixtureLessons()).flatMap(viewsOf);

    const printed = views
      .map((view) => inspect(view, { depth: Number.POSITIVE_INFINITY }))
      .join("\n");

    expect(printed).not.toContain("CANARY-");
    expect(printed).toContain(VISIBLE_CHECK_TITLE);
  });

  it("carry no key named after a grader field", async () => {
    const views = (await fixtureLessons()).flatMap(viewsOf);

    const keys = new Set(views.flatMap(keysOf));

    expect([...keys].filter((key) => FORBIDDEN_KEYS.has(key))).toEqual([]);
    expect(keys.has("title")).toBe(true);
  });
});

describe("hasPracticeAttemptIn", () => {
  const checks = [quizCheck("q"), commandCheck("c")];

  it.each<[string, Parameters<typeof lessonFacts>[1], boolean]>([
    [
      "a quiz-only attempt",
      [{ results: [{ checkId: "q", kind: "quiz", status: "failed" }] }],
      false,
    ],
    ["an attempt with no included check", [{ results: [] }], false],
    [
      "a running attempt with a command check",
      [{ status: "running", results: [], missing: [{ checkId: "c", checkKind: "command" }] }],
      true,
    ],
    [
      "an older finished command attempt behind a newer quiz-only one",
      [
        { results: [{ checkId: "c", kind: "command", status: "failed" }] },
        { results: [{ checkId: "q", kind: "quiz", status: "passed" }] },
      ],
      true,
    ],
  ])("reads %s as %s", (_case, attempts, expected) => {
    const facts = lessonFacts(checks, attempts);

    expect(hasPracticeAttemptIn(facts.attempts)).toBe(expected);
  });
});

describe("latestAttemptRecordIdOf", () => {
  function attemptAt(
    attemptId: string,
    kind: "command" | "quiz",
    startedMinute: number,
    finishedMinute: number | null,
  ): AttemptFact {
    return {
      attemptId,
      status: finishedMinute === null ? "running" : "failed",
      startedAt: new Date(BASE_TIME + startedMinute * 60_000),
      // The DB check attempts_finished_check: finished_at is null exactly while the attempt runs.
      finishedAt: finishedMinute === null ? null : new Date(BASE_TIME + finishedMinute * 60_000),
      includedChecks: [{ checkId: kind === "quiz" ? "q" : "c", checkKind: kind }],
    };
  }

  it.each<[string, AttemptFact[], string | null]>([
    ["no attempts", [], null],
    [
      "a finished run, then a running attempt started after it",
      [attemptAt("run-1", "command", 0, 1), attemptAt("run-2", "command", 2, null)],
      "run-1",
    ],
    [
      "a quiz record finished after a run",
      [attemptAt("run-1", "command", 0, 1), attemptAt("quiz-2", "quiz", 2, 3)],
      "quiz-2",
    ],
    [
      "a run started before a quiz record and finished after it",
      [attemptAt("run-1", "command", 0, 5), attemptAt("quiz-2", "quiz", 2, 3)],
      "run-1",
    ],
    [
      "two records with the same finishedAt, the greater id first",
      [attemptAt("record-b", "command", 0, 4), attemptAt("record-a", "quiz", 1, 4)],
      "record-b",
    ],
  ])("picks the newest finished record given %s", (_case, attempts, expected) => {
    expect(latestAttemptRecordIdOf(attempts)).toBe(expected);
  });
});
