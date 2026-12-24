import type { OrdinaryQuizView } from "@/lib/quiz/view";

// The ordinary quiz's choice that is not checked yet, kept in sessionStorage so a step change, a
// reload or a sign-in in the same tab returns to it (quiz.md "Ordinary mode (#525)", Return); the
// checked answers are on the server. Storage is the browser's, so a stored value is untrusted: every
// field is narrowed from unknown and checked against the view on the page. Storage that throws
// (disabled, full) leaves the quiz working with no draft.

const DRAFT_KEY_PREFIX = "academy:quiz-draft:";
// Version 1 held the answers of a whole attempt.
const DRAFT_VERSION = 2;

export interface QuizDraft {
  /** Null with nothing checked: no attempt is stored then, and every read shows a fresh id. */
  attemptId: string | null;
  questionId: string;
  optionIds: readonly string[];
}

/**
 * The user id is part of the key, so another learner signing in in the same tab never restores it.
 */
export function quizDraftKey(userId: string, courseId: string, lessonId: string): string {
  const owner = JSON.stringify([userId, courseId, lessonId]);
  return `${DRAFT_KEY_PREFIX}${DRAFT_VERSION}:${owner}`;
}

/** The attempt a draft of this view belongs to. */
export function draftAttemptId(view: OrdinaryQuizView): string | null {
  return view.checked.length === 0 ? null : view.attemptId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** The stored choice when it was made on this question of this attempt, else null. */
function parseQuizDraft(
  view: OrdinaryQuizView,
  questionId: string,
  text: string,
): readonly string[] | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.attemptId !== draftAttemptId(view)) return null;
  if (value.questionId !== questionId || !isStringList(value.optionIds)) return null;
  const question = view.questions.find((candidate) => candidate.id === questionId);
  const isFitting = value.optionIds.every((id) =>
    question?.options.some((option) => option.id === id),
  );
  return isFitting ? value.optionIds : null;
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The stored choice for the question shown, or null. One that does not fit stays stored: a page the
 * router restores from its cache shows an older attempt until its re-read brings the draft's own.
 */
export function readQuizDraft(
  key: string,
  view: OrdinaryQuizView,
  questionId: string,
): readonly string[] | null {
  try {
    const text = storage()?.getItem(key) ?? null;
    return text === null ? null : parseQuizDraft(view, questionId, text);
  } catch {
    return null;
  }
}

export function writeQuizDraft(key: string, draft: QuizDraft): void {
  try {
    storage()?.setItem(key, JSON.stringify(draft));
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
