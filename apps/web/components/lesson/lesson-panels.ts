// The lesson's tab values and panel ids, shared by the client tabs and the server page. A plain module:
// a constant exported from a "use client" file reaches a server component as a client reference.

import type { LessonTextKind } from "@/lib/course/text";

/**
 * The text tabs show one lesson text each; the checks tab shows the check results, and only a
 * lesson the platform checks has it (AC2, AC103). The quiz is a step of its own (A525-2).
 */
export type LessonTab = LessonTextKind | "checks";

/** Fixed ids, so a retry can name the panel it focuses (as the prototype's `panel-theory`). */
export const LESSON_PANEL_IDS: Record<LessonTab, string> = {
  theory: "panel-theory",
  task: "panel-task",
  checks: "panel-checks",
};

export const LESSON_TRIGGER_IDS: Record<LessonTab, string> = {
  theory: "tab-theory",
  task: "tab-task",
  checks: "tab-checks",
};

/** The checks tab's heading, which the results button focuses (B25, prototype's id). */
export const CHECKS_HEADING_ID = "checks-heading";
/** The trigger of the quiz step's "Задание" block: the success target of its task text's retry. */
export const TASK_BLOCK_TRIGGER_ID = "task-block-trigger";

/**
 * A `?tab=` value naming a tab of this release, or undefined (missing or unknown). Whether the
 * lesson has that tab is for `shownLessonTab` to decide.
 */
export function lessonTabOf(value: unknown): LessonTab | undefined {
  return value === "theory" || value === "task" || value === "checks" ? value : undefined;
}

/**
 * The tab a lesson opens on (AC4): the one `?tab=` names when the lesson has it, else the theory
 * tab, so a lesson without the checks tab (M0, AC103) falls back from `?tab=checks`, and any
 * other value (`?tab=quiz` included, now a step of its own) from the theory tab.
 */
export function shownLessonTab(value: unknown, hasChecksTab: boolean): LessonTab {
  const tab = lessonTabOf(value);
  if (tab === undefined) return "theory";
  if (tab === "checks" && !hasChecksTab) return "theory";
  return tab;
}

/** The two panes of the lesson layout (#106 design 2.2), the values of `data-pane` and of the one-pane switch. */
export type LessonPane = "lesson" | "environment";

/** The pane sections' ids, which the switch tabs name in `aria-controls`; the page renders the lesson one. */
export const LESSON_PANE_IDS: Record<LessonPane, string> = {
  lesson: "lesson-pane",
  environment: "environment-pane",
};
