// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MENTOR_REMARK_EXCERPT_MAX_CHARS,
  NOT_ONLY_WHITESPACE_PATTERN,
  remarkExcerpt,
} from "./remark-excerpt";

const PAIR = "😀";
const CUT_MARK = "...";
const MAX = MENTOR_REMARK_EXCERPT_MAX_CHARS;
const HIGHEST_BMP_UNIT = 0xffff;

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

// The examples of the excerpt rule (#741 design 4.3), each pinning one step of it.
describe("remarkExcerpt", () => {
  it("E1 collapses every whitespace run to one space and trims both ends", () => {
    expect(remarkExcerpt("  Хорошо.\n\n Но  тесты\tслабые ")).toBe("Хорошо. Но тесты слабые");
  });

  it("E2 keeps a 160-character message whole, with no cut mark", () => {
    const message = "a".repeat(160);

    expect(remarkExcerpt(message)).toBe(message);
  });

  it("E3 cuts after 160 characters when the only space is the 161st character", () => {
    expect(remarkExcerpt(`${"a".repeat(160)} b`)).toBe(`${"a".repeat(160)}${CUT_MARK}`);
  });

  it("E3b does not cut at a space that is the 161st character, but at the last space before it", () => {
    const message = `${"a".repeat(100)} ${"b".repeat(59)} c`;

    expect(remarkExcerpt(message)).toBe(`${"a".repeat(100)}${CUT_MARK}`);
  });

  it("E3c cuts at a space that is the 160th character", () => {
    const message = `${"a".repeat(100)} ${"b".repeat(58)} ${"c".repeat(10)}`;

    expect(remarkExcerpt(message)).toBe(`${"a".repeat(100)} ${"b".repeat(58)}${CUT_MARK}`);
  });

  it("E4 cuts at the last space when it is the 159th character", () => {
    expect(remarkExcerpt(`${"a".repeat(158)} ${"b".repeat(10)}`)).toBe(
      `${"a".repeat(158)}${CUT_MARK}`,
    );
  });

  it("E5 cuts a text with no space after 160 characters", () => {
    expect(remarkExcerpt("a".repeat(200))).toBe(`${"a".repeat(160)}${CUT_MARK}`);
  });

  it("E6 drops the trailing run of spaces and punctuation before the cut mark", () => {
    const message = `${"a".repeat(150)}, -: x${"y".repeat(20)}`;

    expect(remarkExcerpt(message)).toBe(`${"a".repeat(150)}${CUT_MARK}`);
  });

  it("E7 keeps a short punctuation-only message whole", () => {
    expect(remarkExcerpt("...")).toBe("...");
  });

  it("E7 leaves only the cut mark when the cut part is all punctuation", () => {
    expect(remarkExcerpt("-".repeat(200))).toBe(CUT_MARK);
  });

  it("E8 cuts before a surrogate pair that the 160-character limit would split", () => {
    expect(remarkExcerpt(`${"a".repeat(159)}${PAIR}${"b".repeat(10)}`)).toBe(
      `${"a".repeat(159)}${CUT_MARK}`,
    );
  });

  it("E8 keeps a surrogate pair that ends at the 160th character", () => {
    expect(remarkExcerpt(`${"a".repeat(158)}${PAIR}${"b".repeat(10)}`)).toBe(
      `${"a".repeat(158)}${PAIR}${CUT_MARK}`,
    );
  });

  it("E9 answers an empty excerpt for a message of whitespace only", () => {
    expect(remarkExcerpt(" \u00a0\t\u3000\n")).toBe("");
  });
});

// Any UTF-16 code unit, lone surrogates included, around and past the limit.
const anyMessage = fc.string({ unit: "binary", maxLength: 400 });
// Mostly whitespace and cut punctuation, so collapsing, trimming and the trailing drop all run.
const whitespaceHeavyMessage = fc.string({
  unit: fc.constantFrom(" ", "\u00a0", "\t", "\n", "\u3000", "\ufeff", "-", ".", ",", "a", PAIR),
  maxLength: 400,
});
const notOnlyWhitespace = new RegExp(NOT_ONLY_WHITESPACE_PATTERN);

describe("remarkExcerpt over any message (P-EX1)", () => {
  it("is at most 160 characters plus the cut mark, never splits a pair, and keeps a prefix of the collapsed text", () => {
    fc.assert(
      fc.property(fc.oneof(anyMessage, whitespaceHeavyMessage), (message) => {
        const collapsed = message.replace(/\s+/g, " ").trim();

        const excerpt = remarkExcerpt(message);

        expect(excerpt.length).toBeLessThanOrEqual(MAX + CUT_MARK.length);
        if (notOnlyWhitespace.test(message)) expect(excerpt).not.toBe("");
        if (collapsed.length <= MAX) {
          expect(excerpt).toBe(collapsed);
          return;
        }
        expect(excerpt.endsWith(CUT_MARK)).toBe(true);
        const kept = excerpt.slice(0, -CUT_MARK.length);
        expect(collapsed.startsWith(kept)).toBe(true);
        const isPairSplit =
          isHighSurrogate(collapsed.charCodeAt(kept.length - 1)) &&
          isLowSurrogate(collapsed.charCodeAt(kept.length));
        expect(isPairSplit).toBe(false);
      }),
    );
  });
});

describe("NOT_ONLY_WHITESPACE_PATTERN (U-WS1)", () => {
  it("matches exactly the BMP code units that JavaScript's \\s does not", () => {
    const differing: string[] = [];
    for (let unit = 0; unit <= HIGHEST_BMP_UNIT; unit += 1) {
      const character = String.fromCharCode(unit);
      if (notOnlyWhitespace.test(character) === /\s/.test(character)) {
        differing.push(unit.toString(16));
      }
    }

    expect(differing).toEqual([]);
  });
});
