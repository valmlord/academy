"use client";

import { CircleXIcon } from "lucide-react";
import { Component, type MouseEvent, type ReactElement, type ReactNode, useId } from "react";
import { isFocusLeftToRetry } from "@/components/retry-button";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { RetryReadOutcome } from "@/lib/check-bar/machine";
import { checkStateErrorTitle, retryLabel, signInAgainFirstReason } from "@/lib/copy";
import { useLessonLayout } from "./lesson-layout-context";
import { CHECKS_HEADING_ID, LESSON_PANEL_IDS } from "./lesson-panels";

// The check-state error of the checks tab (checks.md B28, acceptance.md "Not drawn (#406)"): the
// dashboard's load error with an h3, under the panel heading. Its retry is a read of the check
// bar's machine, not a refresh of the page, so RetryButton cannot drive it.

/** The error's h3, where a retry that fails again moves focus (ia.md R2). */
export const CHECK_STATE_ERROR_TITLE_ID = "check-state-error-title";

const ERROR_SELECTOR = "[data-check-state-error]";

// ia.md R2, page-level retry row "lesson check state". A 401 is no failure here (B35). A dropped
// answer moves nothing: after the session expired focus stays (B35); after another read left B28,
// that read's own B29 focus rule has already applied.
const RETRY_TARGET_IDS: Record<RetryReadOutcome, string | null> = {
  loaded: CHECKS_HEADING_ID,
  failed: CHECK_STATE_ERROR_TITLE_ID,
  unauthenticated: null,
  dropped: null,
};

/**
 * Ends a retry under the retry focus guard, with the checks panel as its block. A hidden target
 * takes no focus (HTML focusing steps), and a tab Radix has emptied holds neither target.
 */
export function focusAfterCheckStateRetry(outcome: RetryReadOutcome): void {
  const targetId = RETRY_TARGET_IDS[outcome];
  const block = document.getElementById(LESSON_PANEL_IDS.checks);
  if (targetId === null || block === null) return;
  if (!isFocusLeftToRetry(block, document.activeElement)) return;
  document.getElementById(targetId)?.focus();
}

/**
 * B29: a read that replaces the error while focus is inside it sends focus to the panel heading.
 * React documents getSnapshotBeforeUpdate as running before it changes the DOM, so the focused
 * element is still inside the error there; a ref cleanup would depend on React's internal order.
 */
export class KeepFocusInChecksPanel extends Component<{ children: ReactNode }> {
  getSnapshotBeforeUpdate(): Element | null {
    const focused = document.activeElement;
    return focused !== null && focused.closest(ERROR_SELECTOR) !== null ? focused : null;
  }

  componentDidUpdate(_props: unknown, _state: unknown, focusedInError: Element | null): void {
    if (focusedInError !== null && !focusedInError.isConnected) {
      document.getElementById(CHECKS_HEADING_ID)?.focus();
    }
  }

  render(): ReactNode {
    return this.props.children;
  }
}

export interface CheckStateErrorProps {
  /** B35: the session ended, so the retry button stays, `aria-disabled`, and reads nothing. */
  isSessionExpired: boolean;
}

export function CheckStateError({ isSessionExpired }: CheckStateErrorProps): ReactElement {
  const retryCheckStateRead = useLessonLayout()?.retryCheckStateRead;
  const reasonId = useId();

  function retry(event: MouseEvent<HTMLButtonElement>): void {
    // R1: an aria-disabled button stays focusable and its press does nothing.
    if (isSessionExpired) return;
    // A no-op when the button already has focus; a pointer press may not give it (ia.md R2).
    event.currentTarget.focus();
    retryCheckStateRead?.();
  }

  return (
    <Alert
      variant="destructive"
      role={undefined}
      data-check-state-error
      // The notifications read it when a focused element of the error is gone (AC30).
      data-focus-fallback={`#${CHECKS_HEADING_ID}`}
    >
      <CircleXIcon aria-hidden />
      <AlertTitle>
        <h3 id={CHECK_STATE_ERROR_TITLE_ID} tabIndex={-1} className="text-sm font-semibold">
          {checkStateErrorTitle}
        </h3>
      </AlertTitle>
      <div className="col-start-2 mt-2">
        {/* The same element before and after a 401, so focus on it stays (B35). */}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-disabled={isSessionExpired ? true : undefined}
          aria-describedby={
            isSessionExpired
              ? `${reasonId} ${CHECK_STATE_ERROR_TITLE_ID}`
              : CHECK_STATE_ERROR_TITLE_ID
          }
          onClick={retry}
        >
          {retryLabel}
        </Button>
      </div>
      {isSessionExpired ? (
        <p id={reasonId} className="col-start-2 text-muted-foreground">
          {signInAgainFirstReason}
        </p>
      ) : null}
    </Alert>
  );
}
