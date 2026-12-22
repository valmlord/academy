import { afterEach, describe, expect, it, vi } from "vitest";
import { type QuizView, toQuizView } from "@/lib/quiz/view";
import { type QuizProgress, quizViewData } from "@/lib/quiz/view-data";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import {
  clearAllQuizDrafts,
  parseQuizDraft,
  type QuizDraft,
  quizDraftKey,
  readQuizDraft,
  writeQuizDraft,
} from "./quiz-draft";

// U-draft (#531): the ordinary mode's sessionStorage draft. A stored value is untrusted, so every
// field is checked against the open view on the page and a value that does not fit is dropped.

const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const PASSED: QuizProgress = { failedCount: 0, hasPassed: true, isClosed: false };
const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }, { correct: ["c"] }]);
const CHECK = quizCheckOf(0.5, 3);
const VIEW: QuizView = toQuizView(quizViewData(QUIZ, CHECK, OPEN, null));
const KEY = quizDraftKey("user", "course", "lesson");
const DRAFT: QuizDraft = { attemptNumber: 1, answers: { q1: ["a"], q3: ["b"] }, shownIndex: 2 };

/** The stored JSON of DRAFT with `fields` replaced. */
function stored(fields: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    attemptNumber: 1,
    questionIds: ["q1", "q2", "q3"],
    answers: { q1: ["a"], q3: ["b"] },
    shownIndex: 2,
    ...fields,
  });
}

afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("quiz draft", () => {
  it("restores what it wrote for the same open view", () => {
    writeQuizDraft(KEY, VIEW, DRAFT);

    expect(readQuizDraft(KEY, VIEW)).toEqual(DRAFT);
  });

  it("keys the draft by user, course and lesson", () => {
    writeQuizDraft(KEY, VIEW, DRAFT);

    expect(readQuizDraft(quizDraftKey("other-user", "course", "lesson"), VIEW)).toBeNull();
    expect(readQuizDraft(quizDraftKey("user", "other-course", "lesson"), VIEW)).toBeNull();
    expect(readQuizDraft(quizDraftKey("user", "course", "other-lesson"), VIEW)).toBeNull();
  });

  it.each([
    { name: "another version", text: stored({ version: 2 }) },
    { name: "another attempt", text: stored({ attemptNumber: 2 }) },
    { name: "a question list in another order", text: stored({ questionIds: ["q2", "q1", "q3"] }) },
    { name: "a shorter question list", text: stored({ questionIds: ["q1", "q2"] }) },
    { name: "a fractional shown index", text: stored({ shownIndex: 1.5 }) },
    { name: "a negative shown index", text: stored({ shownIndex: -1 }) },
    { name: "a shown index past the last question", text: stored({ shownIndex: 3 }) },
    { name: "a shown index as text", text: stored({ shownIndex: "1" }) },
    { name: "an unknown question", text: stored({ answers: { q9: ["a"] } }) },
    { name: "an unknown option", text: stored({ answers: { q1: ["z"] } }) },
    { name: "answers that are not lists", text: stored({ answers: { q1: "a" } }) },
    { name: "answers as a list", text: stored({ answers: [["a"]] }) },
    { name: "a value that is not an object", text: "[1, 2]" },
    { name: "text that is not JSON", text: "{" },
  ])("drops a stored draft with $name and removes it", ({ text }) => {
    window.sessionStorage.setItem(KEY, text);

    expect(readQuizDraft(KEY, VIEW)).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it("restores nothing for a quiz that is no longer open", () => {
    const passed = toQuizView(
      quizViewData(QUIZ, CHECK, PASSED, {
        attemptNumber: 1,
        answers: { q1: ["a"], q2: ["b"], q3: ["c"] },
        correctCount: 3,
        questionCount: 3,
      }),
    );

    expect(parseQuizDraft(passed, stored())).toBeNull();
  });

  it("leaves the quiz working with no draft when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("refused", "SecurityError");
    });

    expect(() => writeQuizDraft(KEY, VIEW, DRAFT)).not.toThrow();
    expect(readQuizDraft(KEY, VIEW)).toBeNull();
  });

  it("clears every quiz draft on sign-out and nothing else", () => {
    writeQuizDraft(KEY, VIEW, DRAFT);
    writeQuizDraft(quizDraftKey("other-user", "course", "lesson"), VIEW, DRAFT);
    window.sessionStorage.setItem("unrelated", "kept");

    clearAllQuizDrafts();

    expect(window.sessionStorage.length).toBe(1);
    expect(window.sessionStorage.getItem("unrelated")).toBe("kept");
  });
});
