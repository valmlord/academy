// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type CourseFixture, createCourseFixture } from "@/test/course-fixture";
import { QuizFileReadError } from "./errors";
import { nodeCourseFs } from "./node-fs";
import { readQuizFile } from "./quiz-file";

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
});

afterEach(() => {
  fixture.remove();
});

const QUIZ_LESSON = "fixture-course/00-basics/02-second";
const QUIZ_PATH = `${QUIZ_LESSON}/quiz.yaml`;

async function quizError(lessonDir: string): Promise<unknown> {
  return readQuizFile(nodeCourseFs, fixture.root, lessonDir).catch((e: unknown) => e);
}

describe("readQuizFile", () => {
  it("parses a lesson's quiz.yaml with its answers", async () => {
    const quiz = await readQuizFile(nodeCourseFs, fixture.root, QUIZ_LESSON);

    expect(quiz.questions.map((question) => [question.id, question.correct])).toEqual([
      ["fixture-question", ["a"]],
    ]);
  });

  it("reports a missing quiz.yaml as a quiz file error", async () => {
    const error = await quizError("fixture-course/00-basics/01-first");

    expect(error).toBeInstanceOf(QuizFileReadError);
    expect(error).toMatchObject({
      file: "fixture-course/00-basics/01-first/quiz.yaml",
      reason: "missing",
    });
  });

  it("reports a quiz.yaml that is not a QuizFile by path and code, without its text", async () => {
    fixture.write(QUIZ_PATH, "version: 1\nquestions:\n  - { id: q1, hint: CANARY-QUIZ-HINT }\n");

    const error = await quizError(QUIZ_LESSON);

    expect(error).toBeInstanceOf(QuizFileReadError);
    expect(error).toMatchObject({ file: QUIZ_PATH });
    expect(String(error)).toMatch(/schema: questions\.0/);
    expect(String(error)).not.toContain("CANARY");
  });

  it("reports a quiz.yaml that is not valid YAML as a quiz file error", async () => {
    fixture.write(QUIZ_PATH, "version: 1\nquestions: [unclosed\n");

    const error = await quizError(QUIZ_LESSON);

    expect(error).toBeInstanceOf(QuizFileReadError);
    expect(error).toMatchObject({ file: QUIZ_PATH });
  });
});
