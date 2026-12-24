import type { KeyboardEvent, MouseEvent } from "react";

// A button that changes its meaning in place, or appears where another one was, must not take the rest
// of the press before it: that press would act on something the learner has not seen yet.

/** The second and later clicks of a double click. Keyboard clicks have `detail` 0. */
export function isMultiClickRepeat(event: MouseEvent): boolean {
  return event.detail > 1;
}

/** A held Enter clicks once per key repeat, unlike Space, which clicks once on release. */
export function preventHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === "Enter") event.preventDefault();
}
