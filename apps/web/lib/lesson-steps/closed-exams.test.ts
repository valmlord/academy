// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readyLesson, tree } from "@/test/integration/course-tree";
import { quizCheck } from "@/test/progress-facts";
import { QuizFileReadError } from "../course/errors";
import { getQuizFile } from "../course/server";
import type { CheckMark, CheckMarksRead } from "../progress/check-marks";
import { QUIZ_EXAM_SCREEN_ABOVE } from "../quiz/mode";
import { closedExams } from "./closed-exams";

// #781: quiz.yaml is opened only where the answer changes a dot, so a page of a course does not read its every quiz.

vi.mock("server-only", () => ({}));
vi.mock("../course/server", () => ({ getQuizFile: vi.fn() }));

const COURSE = tree(["closed", "passed", "open"].map((id) => readyLesson(id, [quizCheck("quiz")])));
const dirOf = (lessonId: string): string => {
  const node = COURSE.modules[0]?.lessons.find(({ lesson }) => lesson.id === lessonId);
  if (node === undefined) throw new Error(`no lesson ${lessonId}`);
  return node.dir;
};

const mark = (state: CheckMark["mark"]): CheckMark => ({
  checkId: "quiz",
  checkKind: "quiz",
  mark: state,
});
const MARKS: CheckMarksRead = {
  kind: "read",
  marks: new Map([
    [
      COURSE.id,
      new Map([
        ["closed", [mark("closed")]],
        ["passed", [mark("closed"), mark("passed")]],
      ]),
    ],
  ]),
};

function answerQuestions(count: number): void {
  vi.mocked(getQuizFile).mockResolvedValue({
    version: 1,
    questions: Array.from({ length: count }, (_, index) => ({
      id: `q${index}`,
      type: "single" as const,
      prompt: "Prompt",
      options: [
        { id: "a", text: "A" },
        { id: "b", text: "B" },
      ],
      correct: ["a"],
      explanation: "Because.",
    })),
  });
}

beforeEach(() => {
  vi.mocked(getQuizFile).mockReset();
});

describe("closedExams", () => {
  it("reads quiz.yaml of the closed and not passed quiz only", async () => {
    answerQuestions(QUIZ_EXAM_SCREEN_ABOVE + 1);

    const dirs = await closedExams([COURSE], MARKS);

    expect(vi.mocked(getQuizFile).mock.calls).toEqual([[dirOf("closed")]]);
    expect(dirs).toEqual(new Set([dirOf("closed")]));
  });

  it("leaves a closed ordinary quiz out", async () => {
    answerQuestions(QUIZ_EXAM_SCREEN_ABOVE);

    expect(await closedExams([COURSE], MARKS)).toEqual(new Set());
  });

  it("leaves a quiz out whose file cannot be read", async () => {
    vi.mocked(getQuizFile).mockRejectedValue(new QuizFileReadError("quiz.yaml", "missing"));

    expect(await closedExams([COURSE], MARKS)).toEqual(new Set());
  });

  it("does not hide any other error", async () => {
    vi.mocked(getQuizFile).mockRejectedValue(new TypeError("unexpected"));

    await expect(closedExams([COURSE], MARKS)).rejects.toThrow(TypeError);
  });

  it("reads nothing when the marks cannot be read", async () => {
    expect(await closedExams([COURSE], { kind: "failed" })).toEqual(new Set());
    expect(getQuizFile).not.toHaveBeenCalled();
  });
});
