// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  quizRulesAnswersNoLimitSentence,
  quizRulesAnswersSentence,
  quizRulesClosesLessonSentence,
  quizRulesClosesSentence,
  quizRulesLessonSentence,
  quizRulesScoreOnlySentence,
} from "@/lib/copy";
import { type QuizRulesNoteInput, quizRulesNote } from "./rules-note";

const OPEN_FIRST_ATTEMPT: NonNullable<QuizRulesNoteInput["quiz"]> = {
  state: "open",
  attemptNumber: 1,
  attemptLimit: 3,
};

const LESSON_CLAUSE_NOTE = [
  quizRulesScoreOnlySentence,
  quizRulesAnswersSentence,
  quizRulesClosesLessonSentence,
].join(" ");
const NO_LESSON_CLAUSE_NOTE = [
  quizRulesScoreOnlySentence,
  quizRulesAnswersSentence,
  quizRulesClosesSentence,
].join(" ");

describe("quizRulesNote", () => {
  it.each<{ name: string; input: QuizRulesNoteInput }>([
    {
      name: "the quiz failed to load",
      input: { quiz: null, hasPractice: true, lessonOutcome: "not-started" },
    },
    {
      name: "the quiz is passed",
      input: {
        quiz: { ...OPEN_FIRST_ATTEMPT, state: "passed" },
        hasPractice: true,
        lessonOutcome: "in-progress",
      },
    },
    {
      name: "the quiz is closed",
      input: {
        quiz: { ...OPEN_FIRST_ATTEMPT, state: "closed" },
        hasPractice: false,
        lessonOutcome: "not-passed",
      },
    },
    {
      name: "the learner is on attempt 2",
      input: {
        quiz: { ...OPEN_FIRST_ATTEMPT, attemptNumber: 2 },
        hasPractice: true,
        lessonOutcome: "in-progress",
      },
    },
  ])("shows no note when $name (V0)", ({ input }) => {
    expect(quizRulesNote(input)).toBeNull();
  });

  it("shows the score-only and no-limit answers sentences when the limit is unknown on a lesson with practice (V1)", () => {
    const note = quizRulesNote({
      quiz: { ...OPEN_FIRST_ATTEMPT, attemptLimit: null },
      hasPractice: true,
      lessonOutcome: "not-started",
    });

    expect(note).toBe(`${quizRulesScoreOnlySentence} ${quizRulesAnswersNoLimitSentence}`);
  });

  it("shows no note when the limit is unknown on a lesson with no practice (V1)", () => {
    const note = quizRulesNote({
      quiz: { ...OPEN_FIRST_ATTEMPT, attemptLimit: null },
      hasPractice: false,
      lessonOutcome: "not-started",
    });

    expect(note).toBeNull();
  });

  it("shows only the lesson sentence on a lesson with no practice that is not completed (V2)", () => {
    const note = quizRulesNote({
      quiz: OPEN_FIRST_ATTEMPT,
      hasPractice: false,
      lessonOutcome: "in-progress",
    });

    expect(note).toBe(quizRulesLessonSentence);
  });

  it.each([
    { name: "completed", lessonOutcome: "passed" as const },
    { name: "of an unread check state", lessonOutcome: null },
  ])("shows no note on a lesson with no practice that is $name (V3)", ({ lessonOutcome }) => {
    const note = quizRulesNote({ quiz: OPEN_FIRST_ATTEMPT, hasPractice: false, lessonOutcome });

    expect(note).toBeNull();
  });

  it.each(["not-started", "in-progress"] as const)(
    "shows the three sentences with the lesson clause on a %s lesson with practice (V4)",
    (lessonOutcome) => {
      const note = quizRulesNote({ quiz: OPEN_FIRST_ATTEMPT, hasPractice: true, lessonOutcome });

      expect(note).toBe(LESSON_CLAUSE_NOTE);
    },
  );

  it("drops the lesson clause on a completed lesson with practice (V5)", () => {
    const note = quizRulesNote({
      quiz: OPEN_FIRST_ATTEMPT,
      hasPractice: true,
      lessonOutcome: "passed",
    });

    expect(note).toBe(NO_LESSON_CLAUSE_NOTE);
  });

  it("drops the lesson clause on a lesson with practice whose check state was not read (V6)", () => {
    const note = quizRulesNote({
      quiz: OPEN_FIRST_ATTEMPT,
      hasPractice: true,
      lessonOutcome: null,
    });

    expect(note).toBe(NO_LESSON_CLAUSE_NOTE);
  });
});
