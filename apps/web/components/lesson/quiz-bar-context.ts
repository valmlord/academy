"use client";

import { createContext, useContext } from "react";

// What the lesson tabs share with the check bar of a lesson with no environment and a quiz (#521 D2): the bar
// holds only "Пройти квиз" and is not drawn while Квиз is selected (quiz.md, AC131), so it reads which tab is
// selected and calls the tabs' own "take the quiz" action.

export interface QuizBarContextValue {
  isQuizShown: boolean;
  setIsQuizShown(isQuizShown: boolean): void;
  /** Selects Квиз, writes `?tab=quiz` and focuses the quiz heading; null until the tabs set it. */
  takeQuiz: (() => void) | null;
  setTakeQuiz(takeQuiz: (() => void) | null): void;
}

export const QuizBarContext = createContext<QuizBarContextValue | null>(null);

/** Null outside a lesson with no environment, where the tabs publish nothing. */
export function useQuizBar(): QuizBarContextValue | null {
  return useContext(QuizBarContext);
}
