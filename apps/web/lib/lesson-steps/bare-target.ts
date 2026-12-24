import type { CheckStateResult } from "../check-run/reads";
import type { CheckStateView } from "../progress/check-state";
import { hasStep, type LessonStep, type StepSet } from "./steps";

// design/flows/frame-and-steps.md "Which step the bare URL opens": the bare lesson URL resumes at a
// step derived from the check state, and the `?tab=` of a link written before the steps existed is
// mapped onto a step instead of dropped, so older dashboard links and sign-in returns still land
// somewhere sensible.

/** A query value as Next hands it to a page: absent, once, or repeated. */
export type QueryValue = string | readonly string[] | undefined;

export interface OlderLinkParams {
  tab?: QueryValue;
  attempt?: QueryValue;
}

const OLDER_LINK_TABS = ["theory", "task", "checks", "quiz"] as const;
export type OlderLinkTab = (typeof OLDER_LINK_TABS)[number];

/**
 * Only the values a link could hold for a tab the step pages still map, and an attempt id for
 * `checks`.
 */
export interface OlderLinkQuery {
  tab: OlderLinkTab | null;
  attempt: string | null;
}

// Attempt ids are Postgres `uuid` values (packages/db attempts.id); the check keeps any other text
// out of the redirect target and the sign-in return path.
const ATTEMPT_ID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface BareTarget {
  step: LessonStep;
  /** Empty, or `tab=checks` with an optional `attempt`. */
  query: URLSearchParams;
}

function singleValue(value: QueryValue): string | null {
  return typeof value === "string" ? value : null;
}

function isOlderLinkTab(value: string): value is OlderLinkTab {
  return OLDER_LINK_TABS.some((tab) => tab === value);
}

export function readOlderLinkQuery(params: OlderLinkParams): OlderLinkQuery {
  const tabValue = singleValue(params.tab);
  const tab = tabValue !== null && isOlderLinkTab(tabValue) ? tabValue : null;
  const attemptValue = singleValue(params.attempt);
  const attempt =
    tab === "checks" && attemptValue !== null && ATTEMPT_ID_FORM.test(attemptValue)
      ? attemptValue
      : null;
  return { tab, attempt };
}

function isQuizOpen(state: CheckStateView): boolean {
  return state.checks.some((check) => check.kind === "quiz" && !check.hasPassed && !check.isClosed);
}

// Rows 1-5 of the table: a lesson in progress opens on its first step still open, so an open quiz
// comes before the practice. A null state is a lesson with no counted check; a failed or
// unauthenticated read opens theory (F37).
function derivedStep(steps: StepSet, checkState: CheckStateResult | null): LessonStep {
  if (checkState === null || checkState.kind !== "state") return "theory";
  const state = checkState.state;
  if (state.outcome !== "in-progress") return "theory";
  if (hasStep(steps, "quiz") && isQuizOpen(state)) return "quiz";
  if (hasStep(steps, "practice")) return "practice";
  return "theory";
}

/** The step an older `?tab=` names on this lesson, or null when the lesson lacks it. */
function olderTabStep(steps: StepSet, tab: OlderLinkTab): LessonStep | null {
  switch (tab) {
    case "theory":
      return "theory";
    case "task":
      if (hasStep(steps, "practice")) return "practice";
      return hasStep(steps, "quiz") ? "quiz" : null;
    case "checks":
      return hasStep(steps, "practice") ? "practice" : null;
    case "quiz":
      return hasStep(steps, "quiz") ? "quiz" : null;
  }
}

/**
 * `checkState` is not looked at when the older tab maps to a step of this lesson
 * (`needsCheckState`).
 */
export function bareLessonTarget(
  steps: StepSet,
  older: OlderLinkQuery,
  checkState: CheckStateResult | null,
): BareTarget {
  const mapped = older.tab === null ? null : olderTabStep(steps, older.tab);
  if (mapped === null)
    return { step: derivedStep(steps, checkState), query: new URLSearchParams() };
  const query = new URLSearchParams();
  if (older.tab === "checks") {
    query.set("tab", "checks");
    if (older.attempt !== null) query.set("attempt", older.attempt);
  }
  return { step: mapped, query };
}

/**
 * Whether `bareLessonTarget` needs the check state for this query, so the page can skip the read.
 */
export function needsCheckState(steps: StepSet, older: OlderLinkQuery): boolean {
  return older.tab === null || olderTabStep(steps, older.tab) === null;
}
