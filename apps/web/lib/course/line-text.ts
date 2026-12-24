import { noPassedLessonsMessage, passedLessonsLine } from "../copy";

// The visible text of the course line. It lives outside the component that renders it because the e2e specs build
// their expected texts from the same template, and Playwright's loader cannot load a
// component module: it resolves `next/link` as a bare ESM path and fails, which stops the whole e2e collection.

/** Copy "course line" of the count form: the passed count once a counted lesson is completed, else first-run text. */
export function courseLineText(passed: number, total: number): string {
  return passed >= 1 ? passedLessonsLine(passed, total) : noPassedLessonsMessage;
}
