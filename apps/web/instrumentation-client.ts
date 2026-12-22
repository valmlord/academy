import { navigationGates } from "./lib/navigation-gate";

// Next loads this file only in the browser, before hydration, so `window` exists at the top level. Next 16.4.5 runs
// every server action through the router's one useState, so an action dispatched between a navigation's start and its
// commit holds the navigation until the action ends (#451). This hook is the one place every client navigation passes
// (Link, router.push/replace, back/forward), synchronously and before the navigation is dispatched
// (sequential-router-queue.js:90 and :109), so it tells the page gates that their page is being left.

export function onRouterTransitionStart(url: string): void {
  navigationGates.noteNavigationStart(url, window.location.href);
}

navigationGates.watchBfcacheRestore(window, () => window.location.href);
