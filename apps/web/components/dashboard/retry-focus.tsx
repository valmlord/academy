"use client";

import { Component, createRef, type ReactNode } from "react";
import { isFocusLeftToRetry, takePendingRetry } from "@/components/retry-button";
import {
  type FocusPlace,
  type RetryFocusLayout,
  resolveRetryFocus,
  type TakenRetry,
} from "@/lib/dashboard-retry-focus";

// RG1 (design/flows/ia.md) asks that on the dashboard the retry focus guard be judged on the element focused
// immediately before a refresh's result renders. In a commit that updates this component, getSnapshotBeforeUpdate
// runs before React changes the DOM, so the focused element and the retry's block are both still attached: this
// component takes a pending retry flag there, ahead of the fails-again effect of a pressed RetryButton that stays
// mounted, a passive effect of the same commit, judges that retry's guard, and records where the element is: its
// block, the Card, elsewhere in main, or outside main. componentDidUpdate then resolves the move with
// lib/dashboard-retry-focus.ts, which holds the rules (ia.md RG1, RO1-RO5, FB1, FB2, FB5-FB7). It wraps both the
// root error and the content, so a retry that turns one into the other updates it instead of remounting it: a
// remount gets no snapshot and moves no focus.
//
// ES6's status container is rendered here, before the children (#263 design D8), so it follows the h1 in every state.

export interface DashboardRetryFocusProps {
  layout: RetryFocusLayout;
  children: ReactNode;
}

interface FocusSnapshot {
  retry: TakenRetry | null;
  focused: Element | null;
  place: FocusPlace;
}

const OUTSIDE: FocusPlace = { kind: "outside" };

function sectionOf(headingId: string): Element | null {
  return document.getElementById(headingId)?.closest("section") ?? null;
}

function placeOf(element: Element | null, layout: RetryFocusLayout): FocusPlace {
  if (element === null || element === document.body) return OUTSIDE;
  for (const [index, block] of layout.blocks.entries()) {
    if (sectionOf(block.headingId)?.contains(element) === true) {
      return { kind: "block", courseId: block.courseId, index };
    }
  }
  if (
    layout.cardHeadingId !== null &&
    sectionOf(layout.cardHeadingId)?.contains(element) === true
  ) {
    return { kind: "card" };
  }
  return element.closest("main") === null ? OUTSIDE : { kind: "main" };
}

export class DashboardRetryFocus extends Component<DashboardRetryFocusProps> {
  private readonly status = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(prevProps: DashboardRetryFocusProps): FocusSnapshot {
    const focused = document.activeElement;
    const flag = takePendingRetry();
    const retry =
      flag === null
        ? null
        : {
            successTargetId: flag.successTargetId,
            errorTargetId: flag.errorTargetId,
            isGuardPassed: isFocusLeftToRetry(flag.block, focused),
            buttonPlace: placeOf(flag.block, prevProps.layout),
          };
    return { retry, focused, place: placeOf(focused, prevProps.layout) };
  }

  componentDidUpdate(
    _prevProps: DashboardRetryFocusProps,
    _prevState: unknown,
    snapshot: FocusSnapshot,
  ): void {
    const isRemoved = snapshot.focused !== null && !snapshot.focused.isConnected;
    const targetId = resolveRetryFocus({
      retry: snapshot.retry,
      focus: { place: snapshot.place, isRemoved },
      after: this.props.layout,
    });
    if (targetId !== null) document.getElementById(targetId)?.focus();
  }

  render(): ReactNode {
    return (
      <>
        {/* Its text is not React's, so it gets no children. */}
        <div
          ref={this.status}
          id="dashboard-status"
          role="status"
          aria-live="polite"
          className="sr-only"
        />
        {this.props.children}
      </>
    );
  }
}
