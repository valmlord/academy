import { lessonPathParts } from "./routes";

// Every client navigation passes instrumentation-client.ts's onRouterTransitionStart, synchronously and before
// it is dispatched, so this is where a step change is recognised: the control that was pressed leaves with its
// page (design/flows/frame-and-steps.md "Focus after a step change"), and only the hook still sees where the
// navigation came from. The arriving step page takes the mark and focuses its h1. A plain module, no React, so
// the unit tests drive it directly. A router replace started from a null-state popstate (NullStateTraversal) is
// recorded as a traversal.

/** Next's navigation types (next/dist/client/router-transition-types.d.ts). */
export type RouterTransitionType = "push" | "replace" | "traverse";

export interface RouterTransitionStart {
  /** The pathname the navigation goes to. */
  pathname: string;
  type: RouterTransitionType;
  /** The pathname in the address bar when the navigation started. */
  currentPathname: string;
}

export type RouterTransitionListener = (start: RouterTransitionStart) => void;

const listeners = new Set<RouterTransitionListener>();

/** The target pathname of the step change in flight; null when the last start was no step change. */
let stepChangeTarget: string | null = null;

/** True while runAsTraversal runs its navigation; a start recorded then gets the type "traverse". */
let isTraversalReplaceRunning = false;

// A link from a step page to a step page or to a bare lesson URL sets the mark. The bare URL answers with a
// redirect that Next follows with a `replace` from the bare URL to a step of the same lesson; that leg keeps
// whatever the start before it left. Back and Forward, and every start from any other page, clear it.
function markAfter(mark: string | null, start: RouterTransitionStart): string | null {
  const from = lessonPathParts(start.currentPathname);
  const to = lessonPathParts(start.pathname);
  if (start.type !== "traverse" && from !== undefined && from.step !== null && to !== undefined) {
    return start.pathname;
  }
  const isRedirectLeg =
    start.type === "replace" &&
    from !== undefined &&
    from.step === null &&
    to !== undefined &&
    to.step !== null &&
    to.lessonPathname === from.lessonPathname;
  return isRedirectLeg ? mark : null;
}

export function recordTransitionStart(
  url: string,
  type: RouterTransitionType,
  currentHref: string,
): void {
  const current = new URL(currentHref);
  const start: RouterTransitionStart = {
    pathname: new URL(url, current).pathname,
    type: isTraversalReplaceRunning ? "traverse" : type,
    currentPathname: current.pathname,
  };
  stepChangeTarget = markAfter(stepChangeTarget, start);
  for (const listener of listeners) listener(start);
}

/** Runs `navigate`; every transition start recorded while it runs gets the type "traverse". */
export function runAsTraversal(navigate: () => void): void {
  isTraversalReplaceRunning = true;
  try {
    navigate();
  } finally {
    isTraversalReplaceRunning = false;
  }
}

export function subscribeTransitionStarts(listener: RouterTransitionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Takes the mark when the page shown at `pathname` is where the step change went: its target itself, or a step
 * of the lesson whose bare URL it targeted. A mark for another page stays for that page.
 */
export function takeStepChangeMark(pathname: string): boolean {
  if (stepChangeTarget === null) return false;
  const target = lessonPathParts(stepChangeTarget);
  const shown = lessonPathParts(pathname);
  const hasArrived =
    stepChangeTarget === pathname ||
    (target?.step === null && shown?.lessonPathname === target.lessonPathname);
  if (!hasArrived) return false;
  stepChangeTarget = null;
  return true;
}

export function clearStepChangeMark(): void {
  stepChangeTarget = null;
}
