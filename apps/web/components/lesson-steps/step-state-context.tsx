"use client";

import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

// The quiz step's state shared across the page: the "Пройти заново" both copies of the rail's controls draw
// while the quiz session in `main` owns what it does.

export interface RestartControl {
  /** Why a press does nothing; null while it acts. */
  disabledReason: string | null;
  /** Null until a quiz session is mounted, and where the control is disabled. */
  run: (() => void) | null;
  /** The message of the last failed or refused restart. */
  errorText: string | null;
}

export interface StepState {
  /** Null while the quiz could not be read: nothing to start again. */
  restart: RestartControl | null;
  setRestart(update: (current: RestartControl | null) => RestartControl | null): void;
}

const StepStateContext = createContext<StepState | null>(null);

/** Null outside the quiz step. */
export function useStepState(): StepState | null {
  return useContext(StepStateContext);
}

/** Publishes the mounted session's restart; an unmount takes back only what it can no longer run. */
export function usePublishRestart(
  disabledReason: string | null,
  run: (() => void) | null,
  errorText: string | null,
): void {
  const setRestart = useStepState()?.setRestart;
  useEffect(() => {
    setRestart?.(() => ({ disabledReason, run, errorText }));
    return () => setRestart?.((current) => (current === null ? null : { ...current, run: null }));
  }, [setRestart, disabledReason, run, errorText]);
}

export interface StepStateProviderProps {
  /** The restart as the page read it, so the server HTML already shows it right. */
  initialRestart: Pick<RestartControl, "disabledReason"> | null;
  children: ReactNode;
}

export function StepStateProvider({
  initialRestart,
  children,
}: StepStateProviderProps): ReactElement {
  const [restart, setRestart] = useState<RestartControl | null>(
    initialRestart === null
      ? null
      : { disabledReason: initialRestart.disabledReason, run: null, errorText: null },
  );
  const value = useMemo<StepState>(() => ({ restart, setRestart }), [restart]);
  return <StepStateContext value={value}>{children}</StepStateContext>;
}
