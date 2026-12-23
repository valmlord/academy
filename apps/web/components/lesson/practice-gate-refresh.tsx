"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useTransition,
} from "react";
import {
  dropRetryFocusLater,
  leaveRetryFocus,
  type RetryFocusFlag,
} from "@/components/retry-button";

// The one refresh of the practice surface after a check start or a terminal ticket was refused
// `practice-locked` (design/pages/lesson-practice "Practice locked under an open page", AC9): the
// page renders again from the server, as `gated`, as the open step or as the load error. Focus
// goes through the retry flag with the page's `main` as the guard's block, so the step h1's
// StepArrival moves it to the h1 when focus is on `body` or inside `main` at its take, and leaves
// it anywhere else.

export interface PracticeGateRefreshValue {
  /** Refreshes the page; a call while a refresh is in flight does nothing. Stable identity. */
  request(): void;
  /** True from the request until the refreshed page commits. */
  isPending: boolean;
}

export const PracticeGateRefreshContext = createContext<PracticeGateRefreshValue | null>(null);

/** Null outside a practice surface: there is no gate refresh to request. */
export function usePracticeGateRefresh(): PracticeGateRefreshValue | null {
  return useContext(PracticeGateRefreshContext);
}

export interface PracticeGateRefreshProps {
  /** The step h1 the flag names. */
  targetId: string;
  children: ReactNode;
}

export function PracticeGateRefresh({
  targetId,
  children,
}: PracticeGateRefreshProps): ReactElement {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  // Read at the request, so `request` keeps one identity: the environment panel recreates its
  // terminal when a callback it lists changes.
  const routerRef = useRef(router);
  const targetIdRef = useRef(targetId);
  const isInFlightRef = useRef(false);
  const hasStartedRef = useRef(false);
  const ownFlagRef = useRef<RetryFocusFlag | null>(null);

  useEffect(() => {
    routerRef.current = router;
    targetIdRef.current = targetId;
  }, [router, targetId]);

  // Unmounted by the refresh's own commit when the page renders `gated` or an error. The drop
  // waits, so the taker of the view that replaced the surface, if it has one, runs first.
  useEffect(
    () => () => {
      const flag = ownFlagRef.current;
      if (flag !== null) dropRetryFocusLater(flag);
    },
    [],
  );

  // Still mounted when the open step renders again: its StepArrival took the flag in this commit.
  useEffect(() => {
    if (isPending) {
      hasStartedRef.current = true;
      return;
    }
    if (!hasStartedRef.current) return;
    hasStartedRef.current = false;
    isInFlightRef.current = false;
    const flag = ownFlagRef.current;
    ownFlagRef.current = null;
    if (flag !== null) dropRetryFocusLater(flag);
  }, [isPending]);

  const request = useCallback((): void => {
    if (isInFlightRef.current) return;
    isInFlightRef.current = true;
    // StepFrame's `main`. With none no flag is left, which fails closed: focus does not move.
    const main = document.getElementById("main");
    if (main !== null) {
      const flag: RetryFocusFlag = {
        targetId: targetIdRef.current,
        acceptedPathnames: [window.location.pathname],
        isHandedOver: false,
        block: main,
      };
      leaveRetryFocus(flag);
      ownFlagRef.current = flag;
    }
    startTransition(() => {
      routerRef.current.refresh();
    });
  }, []);

  const value = useMemo(() => ({ request, isPending }), [request, isPending]);
  return (
    <PracticeGateRefreshContext.Provider value={value}>
      {children}
    </PracticeGateRefreshContext.Provider>
  );
}
