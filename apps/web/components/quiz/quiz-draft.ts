import type { QuizView } from "@/lib/quiz/view";
import type { QuizAnswers } from "./quiz-derive";

// The ordinary mode's answers and shown question, kept in sessionStorage so a step change, a reload
// or a sign-in in the same tab returns to them (quiz.md "Ordinary mode (#525)", Return). Storage is
// the browser's, so a stored value is untrusted: every field is narrowed from unknown and checked
// against the view on the page, and anything that does not fit is removed. Storage that throws
// (disabled, full) leaves the quiz working with no draft.

const DRAFT_KEY_PREFIX = "academy:quiz-draft:";
const DRAFT_VERSION = 1;

export interface QuizDraft {
  attemptNumber: number;
  answers: QuizAnswers;
  /** 0-based. */
  shownIndex: number;
}

/**
 * The user id is part of the key, so another learner signing in in the same tab never restores it.
 */
export function quizDraftKey(userId: string, courseId: string, lessonId: string): string {
  return `${DRAFT_KEY_PREFIX}${JSON.stringify([userId, courseId, lessonId])}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function answersFor(view: QuizView, value: unknown): QuizAnswers | null {
  if (!isRecord(value)) return null;
  const answers: Record<string, readonly string[]> = {};
  for (const [questionId, optionIds] of Object.entries(value)) {
    const question = view.questions.find((candidate) => candidate.id === questionId);
    if (question === undefined || !isStringList(optionIds)) return null;
    const known = optionIds.every((id) => question.options.some((option) => option.id === id));
    if (!known) return null;
    answers[questionId] = optionIds;
  }
  return answers;
}

/** The draft when it fits the open view shown, else null. */
export function parseQuizDraft(view: QuizView, text: string): QuizDraft | null {
  if (view.state !== "open") return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.version !== DRAFT_VERSION) return null;
  const { attemptNumber, questionIds, shownIndex } = value;
  if (attemptNumber !== view.attemptNumber) return null;
  const viewIds = view.questions.map((question) => question.id);
  const isSameList =
    isStringList(questionIds) &&
    questionIds.length === viewIds.length &&
    questionIds.every((id, index) => id === viewIds[index]);
  if (!isSameList) return null;
  if (typeof shownIndex !== "number" || !Number.isInteger(shownIndex)) return null;
  if (shownIndex < 0 || shownIndex > viewIds.length - 1) return null;
  const answers = answersFor(view, value.answers);
  return answers === null ? null : { attemptNumber, answers, shownIndex };
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Reads the draft for this view; a stored value that does not fit is removed. */
export function readQuizDraft(key: string, view: QuizView): QuizDraft | null {
  try {
    const store = storage();
    const text = store?.getItem(key) ?? null;
    if (store === null || text === null) return null;
    const draft = parseQuizDraft(view, text);
    if (draft === null) store.removeItem(key);
    return draft;
  } catch {
    return null;
  }
}

export function writeQuizDraft(key: string, view: QuizView, draft: QuizDraft): void {
  const value = {
    version: DRAFT_VERSION,
    attemptNumber: draft.attemptNumber,
    questionIds: view.questions.map((question) => question.id),
    answers: draft.answers,
    shownIndex: draft.shownIndex,
  };
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Full or refused storage: the quiz goes on without a draft.
  }
}

export function clearQuizDraft(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // Refused storage holds no draft to clear.
  }
}

/** Removes every quiz draft of this tab, whoever's: an explicit sign-out. */
export function clearAllQuizDrafts(): void {
  try {
    const store = storage();
    if (store === null) return;
    const keys = Array.from({ length: store.length }, (_, index) => store.key(index));
    for (const key of keys) {
      if (key?.startsWith(DRAFT_KEY_PREFIX) === true) store.removeItem(key);
    }
  } catch {
    // Refused storage holds no draft to clear.
  }
}
