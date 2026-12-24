"use client";

import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";
import type { QuizState } from "@/lib/quiz/view-data";

// The quiz step's quiz state, shared by the quiz and the rail's "Квиз" mark (frame-and-steps.md
// A525-12), which follows an answer at once, while focus stays on the result block.

export interface StepState {
  /** Null while the quiz could not be read. */
  quizState: QuizState | null;
  setQuizState(state: QuizState | null): void;
}

const StepStateContext = createContext<StepState | null>(null);

/** Null outside the quiz step. */
export function useStepState(): StepState | null {
  return useContext(StepStateContext);
}

export interface StepStateProviderProps {
  initialQuizState: QuizState | null;
  children: ReactNode;
}

export function StepStateProvider({
  initialQuizState,
  children,
}: StepStateProviderProps): ReactElement {
  const [quizState, setQuizState] = useState(initialQuizState);
  const value = useMemo<StepState>(() => ({ quizState, setQuizState }), [quizState]);
  return <StepStateContext value={value}>{children}</StepStateContext>;
}
