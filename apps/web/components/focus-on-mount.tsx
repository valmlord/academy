"use client";

import { useEffect } from "react";
import { takeAnyRetryFocus, takeRetryFocus } from "./retry-button";

export interface FocusOnMountProps {
  /** The element to focus. */
  id: string;
}

/**
 * Rendered next to a retry's success target: focuses it when a retry pressed on this pathname left its id in the
 * flag and the retry focus guard allows it.
 */
export function FocusOnMount({ id }: FocusOnMountProps): null {
  useEffect(() => {
    if (takeRetryFocus(id)) document.getElementById(id)?.focus();
  }, [id]);
  return null;
}

export interface FocusOnAnyRetryProps {
  /** The element to focus. */
  id: string;
}

/**
 * Rendered by the not-found page, which replaces the content under the (app) layout (the top bar stays) when a
 * catalog, lesson or lesson text retry finds that the URL no longer names a course or lesson. It takes the flag
 * whatever it named and focuses `id` only when the retry was pressed on the pathname in the address bar now; a
 * flag from another pathname (a retry overtaken by a navigation here) is dropped without moving focus.
 */
export function FocusOnAnyRetry({ id }: FocusOnAnyRetryProps): null {
  useEffect(() => {
    if (takeAnyRetryFocus()) document.getElementById(id)?.focus();
  }, [id]);
  return null;
}
