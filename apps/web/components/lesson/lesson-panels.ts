// The lesson's tab values and panel ids, shared by the client tabs and the server page. A plain module:
// a constant exported from a "use client" file reaches a server component as a client reference.

/**
 * The practice step's tabs (A525-18): the task text, and the check output, which only a lesson
 * the platform checks has (AC2, AC103). Theory and the quiz are steps of their own (A525-2).
 */
export type LessonTab = "task" | "checks";

/** The practice tab a `?tab=` value opens: the output tab when it names it and the lesson has it, else the task. */
export function practiceTabOf(tabValue: string | null, hasChecksTab: boolean): LessonTab {
  return tabValue === "checks" && hasChecksTab ? "checks" : "task";
}

/** Fixed ids, so a retry can name the panel it focuses (the prototype's `panel-*` ids). */
export const LESSON_PANEL_IDS: Record<LessonTab, string> = {
  task: "panel-task",
  checks: "panel-checks",
};

/** The bottom panel's copy of the task, which has a retry of its own. */
export const BOTTOM_TASK_PANEL_ID = "panel-bottom-task";

export const LESSON_TRIGGER_IDS: Record<LessonTab, string> = {
  task: "tab-task",
  checks: "tab-checks",
};

/**
 * The theory text's container, on the theory step and in the theory dialog of the other two: what its load error's
 * retry focuses.
 */
export const THEORY_TEXT_ID = "theory-text";
/** The output tab's hidden heading, which names the check rows and takes the focus of a state read again (B28). */
export const CHECKS_HEADING_ID = "checks-heading";
/** The trigger of the quiz step's "Задание" block: the success target of its task text's retry. */
export const TASK_BLOCK_TRIGGER_ID = "task-block-trigger";

/** A tab value as the tab list hands it over, or undefined for any other. */
export function lessonTabOf(value: unknown): LessonTab | undefined {
  return value === "task" || value === "checks" ? value : undefined;
}

/** The two regions the notifications return focus to, the values of `data-pane`. */
export type LessonPane = "lesson" | "environment";

/** The ids of those two sections; the page renders the lesson one. */
export const LESSON_PANE_IDS: Record<LessonPane, string> = {
  lesson: "lesson-pane",
  environment: "environment-pane",
};
