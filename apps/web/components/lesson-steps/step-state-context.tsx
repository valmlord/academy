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
import type { NextLinkVariant } from "./next-link";

// The quiz step's quiz state, shared by the quiz and what reads it elsewhere on the page: the three
// "Далее" copies and the rail's "Квиз" mark (frame-and-steps.md A525-4, A525-12). A send that
// passes or closes the quiz lifts the gated "Далее" and turns it to the default variant at once,
// while focus stays on the result block.

export interface StepState {
  /** Null while the quiz could not be read. */
  quizState: QuizState | null;
  setQuizState(state: QuizState | null): void;
  /** Whether "Далее" opens a practice step that the ADR-0015 gate keeps closed now. */
  isNextGated: boolean;
  nextVariant: NextLinkVariant;
}

const StepStateContext = createContext<StepState | null>(null);

/** Null outside the quiz step: there the server's variant stands and nothing is gated. */
export function useStepState(): StepState | null {
  return useContext(StepStateContext);
}

export interface StepStateProviderProps {
  initialQuizState: QuizState | null;
  /**
   * The gate as the server read it; false when the lesson has no practice step or the read failed.
   */
  isPracticeLocked: boolean;
  children: ReactNode;
}

function isQuizDone(state: QuizState | null): boolean {
  return state === "passed" || state === "closed";
}

export function StepStateProvider({
  initialQuizState,
  isPracticeLocked,
  children,
}: StepStateProviderProps): ReactElement {
  const [quizState, setQuizState] = useState(initialQuizState);
  const value = useMemo<StepState>(
    () => ({
      quizState,
      setQuizState,
      // ADR-0015 2(a), 2(b): a pass or close on this page opens the gate; nothing on this page
      // closes it again.
      isNextGated: isPracticeLocked && !isQuizDone(quizState),
      nextVariant: isQuizDone(quizState) ? "default" : "outline",
    }),
    [quizState, isPracticeLocked],
  );
  return <StepStateContext value={value}>{children}</StepStateContext>;
}
