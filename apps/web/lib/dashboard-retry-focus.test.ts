import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { courseErrorTitle, progressUnavailableTitle, rootErrorTitle } from "@/lib/copy";
import {
  type FocusPlace,
  newlyShownErrors,
  type RetryFocusBlock,
  type RetryFocusInput,
  type RetryFocusLayout,
  resolveRetryFocus,
  retryAnnouncement,
  type TakenRetry,
} from "./dashboard-retry-focus";

function readable(courseId: string, courseName = `${courseId} name`): RetryFocusBlock {
  return { courseId, headingId: `${courseId}-h2`, errorTitleId: null, courseName };
}

function failing(courseId: string, courseName = `${courseId} name`): RetryFocusBlock {
  return { courseId, headingId: `${courseId}-h2`, errorTitleId: `${courseId}-error`, courseName };
}

function layout(
  blocks: RetryFocusBlock[],
  card: boolean,
  rootError = false,
  progressError = false,
): RetryFocusLayout {
  return {
    blocks,
    cardHeadingId: card ? "card-h2" : null,
    rootErrorTitleId: rootError ? "root-error" : null,
    progressErrorTitleId: progressError ? "progress-error" : null,
  };
}

/** A Card with the progress error under it (ES3). */
function withProgressError(blocks: RetryFocusBlock[]): RetryFocusLayout {
  return layout(blocks, true, false, true);
}

const ROOT_ONLY = layout([], false, true);
const MAIN: FocusPlace = { kind: "main" };
const OUTSIDE: FocusPlace = { kind: "outside" };
const CARD: FocusPlace = { kind: "card" };

function inBlock(courseId: string, index: number): FocusPlace {
  return { kind: "block", courseId, index };
}

function blockRetry(courseId: string, index: number, isGuardPassed: boolean): TakenRetry {
  return {
    successTargetId: `${courseId}-h2`,
    errorTargetId: `${courseId}-error`,
    isGuardPassed,
    buttonPlace: inBlock(courseId, index),
  };
}

const PROGRESS_RETRY: TakenRetry = {
  successTargetId: "card-h2",
  errorTargetId: "progress-error",
  isGuardPassed: true,
  buttonPlace: CARD,
};

const ROOT_RETRY: TakenRetry = {
  successTargetId: "card-h2",
  errorTargetId: "root-error",
  isGuardPassed: true,
  buttonPlace: MAIN,
};

describe("resolveRetryFocus", () => {
  it.each<[string, RetryFocusInput, string | null]>([
    [
      "V1 RO1 the retried block loads",
      {
        retry: blockRetry("b", 1, true),
        focus: { place: inBlock("b", 1), isRemoved: true },
        after: layout([readable("a"), readable("b")], true),
      },
      "b-h2",
    ],
    [
      "V2 RO2 the retried block fails again",
      {
        retry: blockRetry("b", 1, true),
        focus: { place: inBlock("b", 1), isRemoved: false },
        after: layout([readable("a"), failing("b")], true),
      },
      "b-error",
    ],
    [
      "V3 RO3 the root retry loads a Card",
      {
        retry: ROOT_RETRY,
        focus: { place: MAIN, isRemoved: true },
        after: layout([readable("a")], true),
      },
      "card-h2",
    ],
    [
      "V4 RO4 the root retry loads no Card",
      {
        retry: ROOT_RETRY,
        focus: { place: MAIN, isRemoved: true },
        after: layout([readable("a"), readable("b")], false),
      },
      "a-h2",
    ],
    [
      "V5 RO5 the root retry fails again",
      { retry: ROOT_RETRY, focus: { place: MAIN, isRemoved: false }, after: ROOT_ONLY },
      "root-error",
    ],
    [
      "V6 a failed guard with focus kept moves nothing",
      {
        retry: blockRetry("b", 1, false),
        focus: { place: inBlock("a", 0), isRemoved: false },
        after: layout([readable("a"), readable("b")], true),
      },
      null,
    ],
    [
      "V7 FB1 a removed row of a remaining block",
      {
        retry: blockRetry("b", 1, false),
        focus: { place: inBlock("a", 0), isRemoved: true },
        after: layout([failing("a"), readable("b")], true),
      },
      "a-h2",
    ],
    [
      "V8 FB2 the n-th block when the retried course is renamed",
      {
        retry: blockRetry("b", 1, true),
        focus: { place: inBlock("b", 1), isRemoved: true },
        after: layout([readable("a"), readable("c")], true),
      },
      "c-h2",
    ],
    [
      "V9 FB2 the last block when fewer remain",
      {
        retry: blockRetry("b", 1, true),
        focus: { place: inBlock("b", 1), isRemoved: true },
        after: layout([readable("a")], true),
      },
      "a-h2",
    ],
    [
      "V10 FB2 with no block falls to FB7",
      {
        retry: blockRetry("b", 1, true),
        focus: { place: inBlock("b", 1), isRemoved: true },
        after: ROOT_ONLY,
      },
      "root-error",
    ],
    [
      "V11 FB5 the Card heading when the Card is shown",
      {
        retry: blockRetry("b", 1, false),
        focus: { place: CARD, isRemoved: true },
        after: layout([readable("a"), readable("b")], true),
      },
      "card-h2",
    ],
    [
      "V12 FB6 the first block when the Card is gone",
      {
        retry: blockRetry("b", 1, false),
        focus: { place: CARD, isRemoved: true },
        after: layout([readable("a"), readable("b")], false),
      },
      "a-h2",
    ],
    [
      "V13 FB6 from elsewhere in main",
      {
        retry: null,
        focus: { place: MAIN, isRemoved: true },
        after: layout([readable("a"), readable("b")], false),
      },
      "a-h2",
    ],
    [
      "V14 FB7 from main with only the root error",
      { retry: null, focus: { place: MAIN, isRemoved: true }, after: ROOT_ONLY },
      "root-error",
    ],
    [
      "V15 FB1 with no retry",
      {
        retry: null,
        focus: { place: inBlock("a", 0), isRemoved: true },
        after: layout([failing("a")], false),
      },
      "a-h2",
    ],
    [
      "V16 focus on body moves nothing",
      {
        retry: null,
        focus: { place: OUTSIDE, isRemoved: false },
        after: layout([readable("a")], false),
      },
      null,
    ],
    [
      "V17 a removed element outside main moves nothing",
      {
        retry: null,
        focus: { place: OUTSIDE, isRemoved: true },
        after: layout([readable("a")], false),
      },
      null,
    ],
    [
      "V18 rule 1 before rule 2",
      {
        retry: ROOT_RETRY,
        focus: { place: MAIN, isRemoved: true },
        after: layout([readable("a")], true),
      },
      "card-h2",
    ],
    [
      "V19 RO6 the progress retry loads progress",
      {
        retry: PROGRESS_RETRY,
        focus: { place: CARD, isRemoved: true },
        after: layout([readable("a")], true),
      },
      "card-h2",
    ],
    [
      "V20 RO7 the progress retry fails again",
      {
        retry: PROGRESS_RETRY,
        focus: { place: CARD, isRemoved: false },
        after: withProgressError([readable("a")]),
      },
      "progress-error",
    ],
  ])("%s", (_row, input, expected) => {
    expect(resolveRetryFocus(input)).toBe(expected);
  });
});

const courseIdArb = fc.constantFrom("a", "b", "c", "d", "e");

const layoutArb: fc.Arbitrary<RetryFocusLayout> = fc.oneof(
  fc.constant(ROOT_ONLY),
  fc
    .record({
      ids: fc.uniqueArray(courseIdArb, { minLength: 1, maxLength: 4 }),
      failing: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
      card: fc.boolean(),
      progressError: fc.boolean(),
    })
    .map(({ ids, failing: isFailing, card, progressError }) =>
      layout(
        ids.map((id, index) => (isFailing[index] === true ? failing(id) : readable(id))),
        card,
        false,
        // The progress error is shown only under a Card (ES4).
        card && progressError,
      ),
    ),
);

const placeArb: fc.Arbitrary<FocusPlace> = fc.oneof(
  fc.record({
    kind: fc.constant("block" as const),
    courseId: courseIdArb,
    index: fc.integer({ min: 0, max: 3 }),
  }),
  fc.constant(CARD),
  fc.constant(MAIN),
  fc.constant(OUTSIDE),
);

const targetArb = fc.oneof(
  courseIdArb.map((id) => `${id}-h2`),
  courseIdArb.map((id) => `${id}-error`),
  fc.constantFrom("card-h2", "root-error", "progress-error", "missing"),
);

const retryArb: fc.Arbitrary<TakenRetry | null> = fc.option(
  fc.record({
    successTargetId: targetArb,
    errorTargetId: targetArb,
    isGuardPassed: fc.boolean(),
    buttonPlace: fc.oneof(
      fc.record({
        kind: fc.constant("block" as const),
        courseId: courseIdArb,
        index: fc.integer({ min: 0, max: 3 }),
      }),
      fc.constant(MAIN),
    ),
  }),
);

describe("resolveRetryFocus over drawn layouts", () => {
  it("lands on a shown id, and moves whenever the guard passed or a removed element was in main (P1)", () => {
    fc.assert(
      fc.property(retryArb, placeArb, fc.boolean(), layoutArb, (retry, place, isRemoved, after) => {
        const result = resolveRetryFocus({ retry, focus: { place, isRemoved }, after });
        const shown = [
          ...after.blocks.flatMap((block) => [block.headingId, block.errorTitleId]),
          after.cardHeadingId,
          after.rootErrorTitleId,
          after.progressErrorTitleId,
        ].filter((id): id is string => id !== null);
        if (result !== null) expect(shown).toContain(result);
        const mustMove = retry?.isGuardPassed === true || (isRemoved && place.kind !== "outside");
        if (mustMove) expect(result).not.toBeNull();
      }),
    );
  });
});

// Written out, not built with courseErrorStatus or the module's join, so a wrong builder or join goes red.
function courseText(name: string): string {
  return `${courseErrorTitle}: ${name}`;
}

describe("retryAnnouncement", () => {
  it.each<[string, RetryFocusLayout, RetryFocusLayout, string | null, string | null]>([
    [
      "U1 errors shown before are not said again",
      layout([failing("a"), failing("b")], false),
      layout([failing("a"), failing("b")], false),
      null,
      null,
    ],
    [
      "U2 a retried block that loads says nothing",
      layout([readable("a"), failing("b")], true),
      layout([readable("a"), readable("b")], true),
      "b-h2",
      null,
    ],
    [
      "U3 a course that broke meanwhile is said",
      layout([readable("a"), failing("b")], true),
      layout([failing("a"), readable("b")], false),
      "b-h2",
      courseText("a name"),
    ],
    [
      "U4 a newly broken course beside a retried error that fails again",
      layout([readable("a"), failing("b")], false),
      layout([failing("a"), failing("b")], false),
      "b-error",
      courseText("a name"),
    ],
    [
      "U5 the root error focus landed on is not said",
      layout([readable("a"), failing("b")], false),
      ROOT_ONLY,
      "root-error",
      null,
    ],
    [
      "U6 the root error is said when focus landed nowhere",
      layout([readable("a"), failing("b")], false),
      ROOT_ONLY,
      null,
      rootErrorTitle,
    ],
    [
      "U7 every error block after a root error, in list order",
      ROOT_ONLY,
      layout([failing("a"), failing("b")], false),
      "a-h2",
      `${courseText("a name")}. ${courseText("b name")}`,
    ],
    [
      "U8 the error block after a root error beside a Card",
      ROOT_ONLY,
      layout([readable("a"), failing("b")], true),
      "card-h2",
      courseText("b name"),
    ],
    [
      "U9 a renamed course still failing counts as newly shown",
      layout([readable("a"), failing("b")], false),
      layout([readable("a"), failing("b2")], false),
      "b2-h2",
      courseText("b2 name"),
    ],
    [
      "U10 a removed course says nothing",
      layout([readable("a"), failing("b")], false),
      layout([readable("a")], false),
      "a-h2",
      null,
    ],
    [
      "U11a the root error failing again where focus landed",
      ROOT_ONLY,
      ROOT_ONLY,
      "root-error",
      null,
    ],
    ["U11b the root error failing again with no move", ROOT_ONLY, ROOT_ONLY, null, null],
    [
      "U12 the landed title is dropped and the other said",
      layout([readable("a"), readable("b")], false),
      layout([failing("a"), failing("b")], false),
      "a-error",
      courseText("b name"),
    ],
    [
      "U13 a name ending in a full stop is joined literally",
      ROOT_ONLY,
      layout([failing("a", "v1."), failing("b")], false),
      "a-h2",
      `${courseText("v1.")}. ${courseText("b name")}`,
    ],
    [
      "U14 a newly shown progress error is said when focus landed on a block",
      layout([readable("a"), failing("b")], true),
      withProgressError([readable("a"), failing("b")]),
      "b-error",
      progressUnavailableTitle,
    ],
    [
      "U15 the progress error focus landed on is not said",
      layout([readable("a")], true),
      withProgressError([readable("a")]),
      "progress-error",
      null,
    ],
  ])("%s (AN1)", (_row, before, after, landed, expected) => {
    expect(retryAnnouncement(before, after, landed)).toBe(expected);
  });
});

describe("retryAnnouncement over drawn layouts", () => {
  it("says nothing when the layout did not change (P2)", () => {
    fc.assert(
      fc.property(layoutArb, fc.option(targetArb), (shown, landed) => {
        expect(retryAnnouncement(shown, shown, landed)).toBeNull();
      }),
    );
  });

  it("lists only errors of after that before did not show, in after's order (P3)", () => {
    fc.assert(
      fc.property(layoutArb, layoutArb, (before, after) => {
        const titleIds = newlyShownErrors(before, after).map((error) => error.titleId);
        const order = [
          after.rootErrorTitleId,
          after.progressErrorTitleId,
          ...after.blocks.map((block) => block.errorTitleId),
        ].filter((id): id is string => id !== null);
        let next = 0;
        for (const titleId of titleIds) {
          const found = order.indexOf(titleId, next);
          expect(found).toBeGreaterThanOrEqual(next);
          next = found + 1;
        }
        for (const titleId of titleIds) {
          if (titleId === after.rootErrorTitleId) {
            expect(before.rootErrorTitleId).toBeNull();
            continue;
          }
          if (titleId === after.progressErrorTitleId) {
            expect(before.progressErrorTitleId).toBeNull();
            continue;
          }
          const block = after.blocks.find((shown) => shown.errorTitleId === titleId);
          const wasFailing = before.blocks.some(
            (old) => old.courseId === block?.courseId && old.errorTitleId !== null,
          );
          expect(wasFailing).toBe(false);
        }
      }),
    );
  });
});
