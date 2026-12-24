import { afterEach, describe, expect, it, vi } from "vitest";
import { quizHashOf } from "@/lib/quiz/grade";
import { type OpenQuizAttempt, ordinaryQuizViewData } from "@/lib/quiz/ordinary-view-data";
import { type OrdinaryQuizView, toOrdinaryQuizView } from "@/lib/quiz/view";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import {
  clearAllQuizDrafts,
  type QuizDraft,
  quizDraftKey,
  readQuizDraft,
  writeQuizDraft,
} from "./quiz-draft";

// U-draft: the ordinary quiz's unchecked choice in sessionStorage. A stored value is untrusted, so every
// field is checked against the view on the page.

const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }, { correct: ["c"] }]);
const ATTEMPT_ID = "attempt-1";
const KEY = quizDraftKey("user", "course", "lesson");
const DRAFT: QuizDraft = { attemptId: ATTEMPT_ID, questionId: "q2", optionIds: ["b"] };

function viewOf(answers: OpenQuizAttempt["answers"], attemptId: string): OrdinaryQuizView {
  const open = { attemptId, answers, quizHash: quizHashOf(QUIZ) };
  const state = { hasPassed: false, open, newest: null };
  return toOrdinaryQuizView(ordinaryQuizViewData(QUIZ, quizCheckOf(), state, "unused"));
}

/** Question 1 checked, question 2 shown. */
const VIEW = viewOf({ q1: ["a"] }, ATTEMPT_ID);

afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("quiz draft", () => {
  it("restores the choice made on the same question of the same attempt", () => {
    writeQuizDraft(KEY, DRAFT);

    expect(readQuizDraft(KEY, VIEW, "q2")).toEqual(["b"]);
  });

  it("restores a choice made before the first check, whose attempt id is new on every load", () => {
    writeQuizDraft(KEY, { attemptId: null, questionId: "q1", optionIds: ["c"] });

    expect(readQuizDraft(KEY, viewOf({}, "another-load"), "q1")).toEqual(["c"]);
  });

  it("keys the draft by user, course and lesson", () => {
    writeQuizDraft(KEY, DRAFT);

    expect(readQuizDraft(quizDraftKey("other-user", "course", "lesson"), VIEW, "q2")).toBeNull();
    expect(readQuizDraft(quizDraftKey("user", "other-course", "lesson"), VIEW, "q2")).toBeNull();
    expect(readQuizDraft(quizDraftKey("user", "course", "other-lesson"), VIEW, "q2")).toBeNull();
  });

  it.each([
    { name: "another attempt", text: JSON.stringify({ ...DRAFT, attemptId: "attempt-2" }) },
    {
      name: "no attempt although one is open",
      text: JSON.stringify({ ...DRAFT, attemptId: null }),
    },
    { name: "another question", text: JSON.stringify({ ...DRAFT, questionId: "q3" }) },
    { name: "an unknown option", text: JSON.stringify({ ...DRAFT, optionIds: ["b", "z"] }) },
    { name: "options that are not a list", text: JSON.stringify({ ...DRAFT, optionIds: "b" }) },
    { name: "options that are not text", text: JSON.stringify({ ...DRAFT, optionIds: [2] }) },
    { name: "a value that is not an object", text: "[1, 2]" },
    { name: "text that is not JSON", text: "{" },
  ])("ignores a stored draft with $name", ({ text }) => {
    window.sessionStorage.setItem(KEY, text);

    expect(readQuizDraft(KEY, VIEW, "q2")).toBeNull();
  });

  it("leaves the quiz working with no draft when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("refused", "SecurityError");
    });

    expect(() => writeQuizDraft(KEY, DRAFT)).not.toThrow();
    expect(readQuizDraft(KEY, VIEW, "q2")).toBeNull();
  });

  it("clears every quiz draft on sign-out, those of the older version too, and nothing else", () => {
    writeQuizDraft(KEY, DRAFT);
    writeQuizDraft(quizDraftKey("other-user", "course", "lesson"), DRAFT);
    window.sessionStorage.setItem('academy:quiz-draft:["user","course","lesson"]', "{}");
    window.sessionStorage.setItem("unrelated", "kept");

    clearAllQuizDrafts();

    expect(window.sessionStorage.length).toBe(1);
    expect(window.sessionStorage.getItem("unrelated")).toBe("kept");
  });
});
