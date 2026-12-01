// design/flows/ia.md RO1-RO5, RG1 and FB1, FB2, FB5-FB7 on the dashboard as one function of plain data, so the
// rules are tested without a DOM. FB3, FB4 and the progress error's part of FB5 come with #35.

export interface RetryFocusBlock {
  courseId: string;
  headingId: string;
  /** The block's error title id, null unless the block is in the error form. */
  errorTitleId: string | null;
}

export interface RetryFocusLayout {
  /** In list order. */
  blocks: readonly RetryFocusBlock[];
  cardHeadingId: string | null;
  rootErrorTitleId: string | null;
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
