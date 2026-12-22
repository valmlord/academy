import { navigationGates } from "./lib/navigation-gate";
import { type RouterTransitionType, recordTransitionStart } from "./lib/router-transition-log";

// Next loads this file only in the browser, before hydration, so `window` exists at the top level. Next 16.4.5 runs
// every server action through the router's one useState, so an action dispatched between a navigation's start and its
// commit holds the navigation until the action ends (#451). This hook is the one place every client navigation passes
// (Link, router.push/replace, back/forward), synchronously and before the navigation is dispatched
// (sequential-router-queue.js:90 and :109), so it tells the page gates that their page is being left, and the
// transition log where the navigation goes and how (the step change focus and the retry hand-over read it).

export function onRouterTransitionStart(url: string, navigationType: RouterTransitionType): void {
  navigationGates.noteNavigationStart(url, window.location.href);
  recordTransitionStart(url, navigationType, window.location.href);
}

navigationGates.watchBfcacheRestore(window, () => window.location.href);
