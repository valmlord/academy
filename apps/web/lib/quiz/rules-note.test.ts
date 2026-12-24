// @vitest-environment node
import { describe, expect, it } from "vitest";
import { quizRulesLessonSentence } from "@/lib/copy";
import { type QuizRulesNoteInput, quizRulesNote } from "./rules-note";

const OPEN_FIRST_ATTEMPT: QuizRulesNoteInput["quiz"] = {
  state: "open",
  attemptNumber: 1,
  attemptLimit: 3,
};

describe("quizRulesNote", () => {
  it.each(["not-started", "in-progress"] as const)(
    "says what a closed exam costs before the first send on a %s lesson (V2)",
    (lessonOutcome) => {
      expect(quizRulesNote({ quiz: OPEN_FIRST_ATTEMPT, lessonOutcome })).toBe(
        quizRulesLessonSentence,
      );
    },
  );

  it.each<{ name: string; input: QuizRulesNoteInput }>([
    {
      name: "the exam is passed",
      input: {
        quiz: { ...OPEN_FIRST_ATTEMPT, state: "passed" },
        lessonOutcome: "in-progress",
      },
    },
    {
      name: "the exam is closed",
      input: { quiz: { ...OPEN_FIRST_ATTEMPT, state: "closed" }, lessonOutcome: "not-passed" },
    },
    {
      name: "the learner is on attempt 2",
      input: { quiz: { ...OPEN_FIRST_ATTEMPT, attemptNumber: 2 }, lessonOutcome: "in-progress" },
    },
    {
      name: "the exam has no limit and never closes",
      input: {
        quiz: { ...OPEN_FIRST_ATTEMPT, attemptLimit: null },
        lessonOutcome: "not-started",
      },
    },
    {
      name: "the lesson is completed (V3)",
      input: { quiz: OPEN_FIRST_ATTEMPT, lessonOutcome: "passed" },
    },
    {
      name: "the check state was not read (V3)",
      input: { quiz: OPEN_FIRST_ATTEMPT, lessonOutcome: null },
    },
  ])("shows no note when $name", ({ input }) => {
    expect(quizRulesNote(input)).toBeNull();
  });
});
