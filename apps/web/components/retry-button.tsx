"use client";

import { useRouter } from "next/navigation";
import { type MouseEvent, type ReactElement, useEffect, useRef, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { retryLabel } from "@/lib/copy";
import { subscribeTransitionStarts } from "@/lib/router-transition-log";

// design/flows/ia.md R2, the retry action, names where focus goes after a retry whose move the retry focus guard
// (below) allows. The page re-renders on the server, so the button cannot see the outcome directly: it leaves a
// one-shot flag naming the success target and the pathname it was pressed on, and a taker in the commit that ends the
// refresh decides. Off the dashboard the takers run in a passive effect of that commit: the success view's FocusOnMount
// takes a flag naming its id, the not-found page's FocusOnAnyRetry takes any flag, and a button still mounted (the
// error view again) takes a flag naming its success target (R2's fails-again move). On the dashboard,
// components/dashboard/retry-focus.tsx takes the flag in getSnapshotBeforeUpdate of that commit, before those effects,
// and decides the move itself by the rules in lib/dashboard-retry-focus.ts (RG1 in ia.md). It decides only in a commit
// that updates it, so the refresh must update it, not remount it, and the content it wraps must commit with it (no
// Suspense boundary inside it); a commit that does not update it leaves the flag to the button's own effect. A taker
// makes the retry's move only for a flag accepted on the pathname that window.location holds when it takes the flag
// (the press pathname, plus a redirect's, below), and drops any other. The button drops its own flag in a later
// macrotask after the commit that removes it, so a flag no taker took there never moves focus later. FocusOnMount,
// FocusOnAnyRetry and the button must therefore run in the refresh's own commit: the first two mount there, the button
// stays mounted there (no Suspense boundary between a page and its taker). `retry()` also dispatches
// RETRY_START_EVENT on window at each press, which the dashboard's coordinator listens to.
//
// The press focuses the button (Safari leaves focus where it was on a pointer press) and stores the retry's
// block in the flag. The retry focus guard then lets FocusOnMount and the button move focus only when, at the
// take, focus is on `body` or still inside that block; a learner who moved elsewhere before the answer keeps
// their place. An element marked `data-retry-guard-outside` counts as outside the block it sits in; the marker
// goes only inside a block, never on an ancestor of one, where it would turn every move off.
//
// A retry whose page answers with a redirect (the bare lesson URL's course error, design/flows/frame-and-steps.md
// F37) unmounts its button in the commit before the one that shows the success target, so the drop above would
// clear the flag before any taker runs. Such a button names the pathnames the redirect may reach: its flag is
// accepted on each of them, its unmount drops nothing, and the next router transition that is a Back or Forward,
// or that goes to none of them, drops it instead.

interface RetryFocusFlag {
  /** The success target the retry named. */
  targetId: string;
  /** The error target the retry named, for the dashboard's coordinator (components/dashboard/retry-focus.tsx). */
  errorTargetId: string;
  /** `window.location.pathname` when the retry was pressed, then the pathnames its page may redirect to. */
  acceptedPathnames: readonly string[];
  /** Kept across the button's unmount until a taker or an unrelated router transition drops it. */
  isHandedOver: boolean;
  /** The retry's block for the guard, found from the button at the press. */
  block: Element;
}

// components/ui/alert.tsx sets it: the block of a retry whose caller names none is the error's own Alert.
const ALERT_BLOCK_SELECTOR = '[data-slot="alert"]';
// RG2 (ia.md): the catalog's block is `main` without its other-courses section, which carries this marker.
const GUARD_OUTSIDE_SELECTOR = "[data-retry-guard-outside]";

let pendingRetryFocus: RetryFocusFlag | null = null;

/** Dispatched on window when a retry's re-read starts, before its refresh is requested. */
export const RETRY_START_EVENT = "academy:retry-start";

// For a router navigation or refresh, Next writes the URL in an insertion effect of the commit that shows the
// route (app-router.js HistoryUpdater), so a passive effect of that commit reads that route's pathname. Back and
// forward differ: the browser changes the URL first and Next commits the restored route later, so a taker in a
// commit between the two reads the new pathname under the old view and drops the flag without moving focus.
function isSetOnShownPage(flag: RetryFocusFlag): boolean {
  return flag.acceptedPathnames.includes(window.location.pathname);
}

subscribeTransitionStarts((start) => {
  const flag = pendingRetryFocus;
  if (flag === null || !flag.isHandedOver) return;
  if (start.type === "traverse" || !flag.acceptedPathnames.includes(start.pathname)) {
    pendingRetryFocus = null;
  }
});

// Read in a passive effect after the commit that ends the refresh, an element that render removed has left focus on
// `body` (jsdom and Chromium), which allows the move, as RG1 (ia.md) gives it off the dashboard. In a commit that
// updates it, the dashboard's coordinator calls this in getSnapshotBeforeUpdate instead, on the element focused before
// React changes the DOM. The press-focused button is inside its own block, so focus still on the button needs no branch
// of its own.
export function isFocusLeftToRetry(block: Element, active: Element | null): boolean {
  if (active === null || active === document.body) return true;
  return block.contains(active) && active.closest(GUARD_OUTSIDE_SELECTOR) === null;
}

/**
 * Takes the flag when it names `id` and is accepted on the pathname window.location holds now, and returns true only
 * when the retry focus guard also allows the move. A flag naming `id` is taken either way, so a guarded "no move"
 * leaves nothing stale. A flag from another pathname is dropped and moves no focus; a flag naming another id on
 * this pathname is left for its own taker.
 */
export function takeRetryFocus(id: string): boolean {
  return takeRetryFocusOutcome(id) === "move";
}

/**
 * takeRetryFocus, telling a flag the guard kept from moving ("stay") apart from no flag for `id` here ("none"), for
 * a taker that moves focus by another rule when no retry claims the commit.
 */
export function takeRetryFocusOutcome(id: string): "none" | "move" | "stay" {
  const flag = pendingRetryFocus;
  if (flag === null) return "none";
  if (!isSetOnShownPage(flag)) {
    pendingRetryFocus = null;
    return "none";
  }
  if (flag.targetId !== id) return "none";
  pendingRetryFocus = null;
  return isFocusLeftToRetry(flag.block, document.activeElement) ? "move" : "stay";
}

export interface PendingRetry {
  successTargetId: string;
  errorTargetId: string;
  block: Element;
}

/**
 * Takes the flag for the dashboard's coordinator, whatever it named, and hands over both targets and the retry's
 * block. A flag not accepted on the shown pathname is dropped and gives null.
 */
export function takePendingRetry(): PendingRetry | null {
  const flag = pendingRetryFocus;
  pendingRetryFocus = null;
  if (flag === null || !isSetOnShownPage(flag)) return null;
  return { successTargetId: flag.targetId, errorTargetId: flag.errorTargetId, block: flag.block };
}

/** Drops the flag, whatever it named, and reports whether it is accepted on the pathname window.location holds now. */
export function takeAnyRetryFocus(): boolean {
  const flag = pendingRetryFocus;
  pendingRetryFocus = null;
  return flag !== null && isSetOnShownPage(flag);
}

export interface RetryButtonProps {
  /**
   * The success target id the flag names (a heading or a panel with `tabindex="-1"`); who moves focus: this
   * file's header.
   */
  successTargetId: string;
  /** The error target id the flag names; who moves focus: this file's header. */
  errorTargetId: string;
  /**
   * A stable id that addresses the button itself, e.g. as a locator. Do not pass it as the error target: a retry that
   * fails again with focus still on the button would move focus onto itself and announce nothing, so the error
   * target is a separate element.
   */
  id?: string;
  /** The id of the element whose text describes the button, as its `aria-describedby`. */
  describedById?: string;
  /**
   * The retry's block for the retry focus guard (ia.md R2): the nearest ancestor of the button matching it at
   * the press; the error's own Alert when omitted; the button alone when nothing matches.
   */
  guardBlockSelector?: string;
  /**
   * The pathnames the page may redirect to once the retry reads it again; the success target's taker runs on one
   * of them (this file's header).
   */
  redirectPathnames?: readonly string[];
}

export function RetryButton({
  successTargetId,
  errorTargetId,
  id,
  describedById,
  guardBlockSelector,
  redirectPathnames = [],
}: RetryButtonProps): ReactElement {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const hasStarted = useRef(false);
  const ownFlag = useRef<RetryFocusFlag | null>(null);

  // Passive unmount effects run before the mount effects of the same commit, so clearing here at once would beat
  // the taker of the view that replaced this button. The drop waits for a later macrotask, and touches the flag
  // only if it is still the one this button set.
  useEffect(
    () => () => {
      const flag = ownFlag.current;
      if (flag?.isHandedOver === true) return;
      setTimeout(() => {
        if (pendingRetryFocus === flag) pendingRetryFocus = null;
      }, 0);
    },
    [],
  );

  useEffect(() => {
    if (isPending) {
      hasStarted.current = true;
      return;
    }
    if (!hasStarted.current) return;
    hasStarted.current = false;
    if (takeRetryFocus(successTargetId)) document.getElementById(errorTargetId)?.focus();
  }, [isPending, successTargetId, errorTargetId]);

  function retry(event: MouseEvent<HTMLButtonElement>): void {
    const button = event.currentTarget;
    // A no-op when the button already has focus; moves it there after a pointer press that did not.
    button.focus();
    // No match falls back to the button itself, which fails closed: only focus on it or on `body` allows a move.
    const block = button.closest(guardBlockSelector ?? ALERT_BLOCK_SELECTOR) ?? button;
    const flag = {
      targetId: successTargetId,
      errorTargetId,
      acceptedPathnames: [window.location.pathname, ...redirectPathnames],
      isHandedOver: redirectPathnames.length > 0,
      block,
    };
    pendingRetryFocus = flag;
    ownFlag.current = flag;
    // AN1: the dashboard's coordinator empties its status container.
    window.dispatchEvent(new Event(RETRY_START_EVENT));
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <Button
      id={id}
      type="button"
      variant="secondary"
      size="sm"
      aria-describedby={describedById}
      onClick={retry}
    >
      {retryLabel}
    </Button>
  );
}
