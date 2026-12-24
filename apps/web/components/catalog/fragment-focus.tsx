"use client";

import { useEffect } from "react";

// Catalog AC4: arriving with `#<moduleId>`, or changing the hash, focuses that module's button, or its title when it
// has none, and scrolls it into view. The hash is untrusted input: a malformed escape does nothing, and the id is
// looked up with getElementById, never handed to a selector.

/** The element id `#<moduleId>` leads to. The suffix keeps a hash such as `#main` from naming another element. */
export function moduleHeadingId(moduleId: string): string {
  return `${moduleId}-heading`;
}

function headingOf(hash: string): HTMLElement | null {
  if (hash.length <= 1) return null;
  let id: string;
  try {
    id = decodeURIComponent(hash.slice(1));
  } catch {
    // A malformed escape (e.g. `#%E0%A4`) names no module.
    return null;
  }
  return document.getElementById(moduleHeadingId(id));
}

function focusHeading(): void {
  const heading = headingOf(window.location.hash);
  if (heading === null) return;
  heading.focus();
  heading.scrollIntoView();
}

export function FragmentFocus(): null {
  useEffect(() => {
    focusHeading();
    window.addEventListener("hashchange", focusHeading);
    return () => window.removeEventListener("hashchange", focusHeading);
  }, []);
  return null;
}
