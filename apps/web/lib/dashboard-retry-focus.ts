// design/flows/ia.md RO1-RO7, RG1 and FB1, FB2, FB5-FB7 on the dashboard as one function of plain data, and AN1's
// newly shown errors, so the rules are tested without a DOM. FB3 and FB4 come with F18.3 and F18.4.

import { courseErrorStatus, progressUnavailableTitle, rootErrorTitle } from "@/lib/copy";

export interface RetryFocusBlock {
  courseId: string;
  headingId: string;
  /** The block's error title id, null unless the block is in the error form. */
  errorTitleId: string | null;
  /** The text the block's h2 shows: the course title, or the error form's name (ES10). */
  courseName: string;
}

export interface RetryFocusLayout {
  /** In list order. */
  blocks: readonly RetryFocusBlock[];
  cardHeadingId: string | null;
  rootErrorTitleId: string | null;
  /** The progress error's h2 (ES3), shown only beside a Card. */
  progressErrorTitleId: string | null;
}

export type FocusPlace =
  | { kind: "block"; courseId: string; index: number }
  | { kind: "card" }
  | { kind: "main" }
  | { kind: "outside" };

export interface TakenRetry {
  successTargetId: string;
  errorTargetId: string;
  isGuardPassed: boolean;
  buttonPlace: FocusPlace;
}

export interface RetryFocusInput {
  retry: TakenRetry | null;
  focus: { place: FocusPlace; isRemoved: boolean };
  after: RetryFocusLayout;
}

function shownIds(layout: RetryFocusLayout): Set<string> {
  const ids = new Set<string>();
  for (const block of layout.blocks) {
    ids.add(block.headingId);
    if (block.errorTitleId !== null) ids.add(block.errorTitleId);
  }
  if (layout.cardHeadingId !== null) ids.add(layout.cardHeadingId);
  if (layout.rootErrorTitleId !== null) ids.add(layout.rootErrorTitleId);
  if (layout.progressErrorTitleId !== null) ids.add(layout.progressErrorTitleId);
  return ids;
}

function fallback(place: FocusPlace, after: RetryFocusLayout): string | null {
  const { blocks } = after;
  switch (place.kind) {
    case "block": {
      const same = blocks.find((block) => block.courseId === place.courseId);
      if (same !== undefined) return same.headingId;
      const nth = blocks[Math.min(place.index, blocks.length - 1)];
      return nth === undefined ? after.rootErrorTitleId : nth.headingId;
    }
    case "card":
      return after.cardHeadingId ?? fallback({ kind: "main" }, after);
    case "main":
      return blocks[0]?.headingId ?? after.rootErrorTitleId;
    case "outside":
      return null;
  }
}

/** The id to focus after a refresh's commit, or null for no move. */
export function resolveRetryFocus({ retry, focus, after }: RetryFocusInput): string | null {
  const shown = shownIds(after);
  if (retry?.isGuardPassed === true) {
    if (shown.has(retry.errorTargetId)) return retry.errorTargetId;
    if (shown.has(retry.successTargetId)) return retry.successTargetId;
    return fallback(retry.buttonPlace, after);
  }
  if (focus.isRemoved && focus.place.kind !== "outside") return fallback(focus.place, after);
  return null;
}

/** One error a re-read shows: its title element's id and its AN1 text. */
export interface ShownError {
  titleId: string;
  text: string;
}

// AN1 joins the texts of several newly shown errors into one status text.
const STATUS_JOIN = ". ";

function hasErrorBlock(layout: RetryFocusLayout, courseId: string): boolean {
  return layout.blocks.some((block) => block.courseId === courseId && block.errorTitleId !== null);
}

/** AN1 (ia.md): the errors `after` shows that `before` did not, in DOM order. */
export function newlyShownErrors(before: RetryFocusLayout, after: RetryFocusLayout): ShownError[] {
  const shown: ShownError[] = [];
  // DOM order: the root error, the progress error between the Card and the blocks, then the blocks.
  // page.tsx's retryFocusLayoutOf never builds a layout with the root error and anything else.
  if (after.rootErrorTitleId !== null && before.rootErrorTitleId === null) {
    shown.push({ titleId: after.rootErrorTitleId, text: rootErrorTitle });
  }
  if (after.progressErrorTitleId !== null && before.progressErrorTitleId === null) {
    shown.push({ titleId: after.progressErrorTitleId, text: progressUnavailableTitle });
  }
  for (const block of after.blocks) {
    if (block.errorTitleId === null || hasErrorBlock(before, block.courseId)) continue;
    shown.push({ titleId: block.errorTitleId, text: courseErrorStatus(block.courseName) });
  }
  return shown;
}

/**
 * AN1: the dashboard status text after a re-read, or null when nothing is to be said. `landedTitleId` is the
 * element the re-read's focus move landed on, null when it moved nowhere.
 */
export function retryAnnouncement(
  before: RetryFocusLayout,
  after: RetryFocusLayout,
  landedTitleId: string | null,
): string | null {
  const texts = newlyShownErrors(before, after)
    .filter((error) => error.titleId !== landedTitleId)
    .map((error) => error.text);
  return texts.length === 0 ? null : texts.join(STATUS_JOIN);
}
