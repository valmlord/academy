import { noPassedLessonsMessage, passedLessonsLine } from "../copy";

// The visible text of the course line. It lives outside the component that renders it, so the e2e specs build their
// expected text from the same function without importing a component.

/** Copy "course line" of the count form: the passed count once a counted lesson is completed, else first-run text. */
export function courseLineText(passed: number, total: number): string {
  return passed >= 1 ? passedLessonsLine(passed, total) : noPassedLessonsMessage;
}
