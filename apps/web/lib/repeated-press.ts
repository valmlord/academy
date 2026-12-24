import type { KeyboardEvent, MouseEvent } from "react";

// A control that changes its meaning in place, or appears where another one was, must not take the rest
// of the press before it: that press would act on something the learner has not seen yet.

/** The second and later presses of a double click. Keyboard clicks have `detail` 0. */
export function isMultiClickRepeat(event: MouseEvent): boolean {
  return event.detail > 1;
}

/** For `onMouseDown`: the browser focuses a control on the press, before its click. */
export function preventRepeatedPressFocus(event: MouseEvent): void {
  if (isMultiClickRepeat(event)) event.preventDefault();
}

/** A held Enter clicks once per key repeat, unlike Space, which clicks once on release. */
export function preventHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === "Enter") event.preventDefault();
}
