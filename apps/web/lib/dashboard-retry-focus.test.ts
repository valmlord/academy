import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type FocusPlace,
  type RetryFocusBlock,
  type RetryFocusInput,
  type RetryFocusLayout,
  resolveRetryFocus,
  type TakenRetry,
} from "./dashboard-retry-focus";

function readable(courseId: string): RetryFocusBlock {
  return { courseId, headingId: `${courseId}-h2`, errorTitleId: null };
}

function failing(courseId: string): RetryFocusBlock {
  return { courseId, headingId: `${courseId}-h2`, errorTitleId: `${courseId}-error` };
}

function layout(blocks: RetryFocusBlock[], card: boolean, rootError = false): RetryFocusLayout {
  return {
    blocks,
    cardHeadingId: card ? "card-h2" : null,
    rootErrorTitleId: rootError ? "root-error" : null,
  };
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
    })
    .map(({ ids, failing: isFailing, card }) =>
      layout(
        ids.map((id, index) => (isFailing[index] === true ? failing(id) : readable(id))),
        card,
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
  fc.constantFrom("card-h2", "root-error", "missing"),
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
        ].filter((id): id is string => id !== null);
        if (result !== null) expect(shown).toContain(result);
        const mustMove = retry?.isGuardPassed === true || (isRemoved && place.kind !== "outside");
        if (mustMove) expect(result).not.toBeNull();
      }),
    );
  });
});
