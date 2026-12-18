"use client";

import { type ReactElement, type ReactNode, useCallback, useMemo, useState } from "react";
import { QuizBarContext, type QuizBarContextValue } from "./quiz-bar-context";
import { QuizCheckBar } from "./quiz-check-bar";

export interface NoEnvironmentLayoutProps {
  /** The lesson pane section. */
  lesson: ReactNode;
  /** Only a lesson with a quiz check has the bar with "Пройти квиз". */
  hasQuiz: boolean;
  /** Whether the server opened Квиз (`?tab=quiz`): the first render then has no bar, as the server HTML. */
  initialIsQuizShown: boolean;
}

// The lesson grid of a lesson with no `workspace` (#521 D3, proto.css `.lesson-layout[data-environment="none"]`):
// one column, the lesson pane scrolling in its row and the check bar row under it. No environment, split handle
// or pane switch, so none of LessonLayout's state applies.
export function NoEnvironmentLayout({
  lesson,
  hasQuiz,
  initialIsQuizShown,
}: NoEnvironmentLayoutProps): ReactElement {
  const [isQuizShown, setIsQuizShown] = useState(initialIsQuizShown);
  const [takeQuiz, setTakeQuizState] = useState<(() => void) | null>(null);
  // A function given to a state setter is called as an updater, so it is wrapped.
  const setTakeQuiz = useCallback((next: (() => void) | null): void => {
    setTakeQuizState(() => next);
  }, []);
  const bar = useMemo<QuizBarContextValue>(
    () => ({ isQuizShown, setIsQuizShown, takeQuiz, setTakeQuiz }),
    [isQuizShown, takeQuiz, setTakeQuiz],
  );
  return (
    <QuizBarContext value={bar}>
      <main id="main" tabIndex={-1} className="lesson-layout" data-environment="none">
        {lesson}
        {hasQuiz ? <QuizCheckBar /> : null}
      </main>
    </QuizBarContext>
  );
}
