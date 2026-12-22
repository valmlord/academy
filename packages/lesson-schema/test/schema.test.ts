import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUIZ_FILE, QuizFile } from "../src/schema.js";
import { parseCourseYaml } from "../src/yaml.js";

const REPO_COURSE_ROOT = join(import.meta.dirname, "../../../course");

function repoQuizFiles(): string[] {
  return readdirSync(REPO_COURSE_ROOT, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === QUIZ_FILE)
    .map((entry) => join(entry.parentPath, entry.name));
}

const question = {
  id: "q1",
  type: "single",
  prompt: "Which?",
  options: [
    { id: "a", text: "A" },
    { id: "b", text: "B" },
  ],
  correct: ["a"],
  explanation: "A is right.",
};

function quizWith(changes: Record<string, unknown>): unknown {
  return { version: 1, questions: [{ ...question, ...changes }] };
}

function issueMessages(value: unknown): string[] {
  const result = QuizFile.safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

describe("QuizFile", () => {
  it("accepts every quiz file of the repository's course", () => {
    const files = repoQuizFiles();

    const failures = files.flatMap((file) => {
      const parsed = parseCourseYaml(readFileSync(file, "utf8"));
      if (parsed.kind !== "value") return [`${file}: ${parsed.kind}`];
      return issueMessages(parsed.value).map((message) => `${file}: ${message}`);
    });

    expect(files.length).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  it("accepts a multiple question with one correct option", () => {
    const quiz = quizWith({ type: "multiple" });

    expect(issueMessages(quiz)).toEqual([]);
  });

  it("rejects a correct id that is no option id", () => {
    const quiz = quizWith({ correct: ["z"] });

    expect(issueMessages(quiz)).toEqual(['questions.0.correct.0: correct "z" is no option id']);
  });

  it("rejects a single question with two correct options", () => {
    const quiz = quizWith({ correct: ["a", "b"] });

    expect(issueMessages(quiz)).toEqual([
      "questions.0.correct: single needs exactly one correct, got 2",
    ]);
  });

  it("rejects a repeated option id and a repeated correct id", () => {
    const quiz = quizWith({
      type: "multiple",
      options: [
        { id: "a", text: "A" },
        { id: "a", text: "A again" },
      ],
      correct: ["a", "a"],
    });

    expect(issueMessages(quiz)).toEqual([
      'questions.0.options: duplicate option id "a"',
      'questions.0.correct: duplicate correct id "a"',
    ]);
  });

  it("rejects a repeated question id", () => {
    const quiz = { version: 1, questions: [question, { ...question, prompt: "Again?" }] };

    expect(issueMessages(quiz)).toEqual(['questions: duplicate question id "q1"']);
  });

  it("rejects an unknown key, another version and an empty question list", () => {
    const withHint = quizWith({ hint: "look up" });
    const secondVersion = { version: 2, questions: [question] };
    const noQuestions = { version: 1, questions: [] };

    expect(issueMessages(withHint)).toEqual(['questions.0: Unrecognized key: "hint"']);
    expect(issueMessages(secondVersion)).toHaveLength(1);
    expect(issueMessages(secondVersion)[0]).toMatch(/^version: /);
    expect(issueMessages(noQuestions)).toHaveLength(1);
    expect(issueMessages(noQuestions)[0]).toMatch(/^questions: /);
  });
});
