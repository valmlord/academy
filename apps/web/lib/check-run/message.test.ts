// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MESSAGE_MAX_UTF16_UNITS, normaliseGraderMessage } from "./message";

const PAIR = "😀";

// encodeURIComponent throws a URIError on a lone surrogate, an oracle independent of the code under test.
function isWellFormed(text: string): boolean {
  try {
    encodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
}

// Any UTF-16 code unit, lone surrogates and U+0000 included.
const anyUnit = fc.integer({ min: 0, max: 0xffff }).map((unit) => String.fromCharCode(unit));
const anyText = fc.string({ unit: anyUnit, maxLength: 40 });
// Text whose length lands around the cap, so the cut and the pair rule are exercised.
const nearCap = fc
  .tuple(fc.integer({ min: 0, max: 8 }), anyText)
  .map(([shortBy, tail]) => "a".repeat(MESSAGE_MAX_UTF16_UNITS - shortBy) + tail);

describe("normaliseGraderMessage", () => {
  it("U-msg-1 removes every U+0000", () => {
    const result = normaliseGraderMessage("\u0000a\u0000b\u0000");

    expect(result).toBe("ab");
  });

  it("U-msg-2 replaces a lone high and a lone low surrogate and keeps a valid pair", () => {
    const result = normaliseGraderMessage(`a\uD83Db\uDE00c${PAIR}`);

    expect(result).toBe(`a�b�c${PAIR}`);
  });

  it("U-msg-3 cuts before a surrogate pair that straddles the cap", () => {
    const text = `${"a".repeat(MESSAGE_MAX_UTF16_UNITS - 1)}${PAIR}tail`;

    const result = normaliseGraderMessage(text);

    expect(result).toHaveLength(MESSAGE_MAX_UTF16_UNITS - 1);
    expect(result).toBe("a".repeat(MESSAGE_MAX_UTF16_UNITS - 1));
  });

  it("U-msg-4 returns a full 64 KiB ASCII capture unchanged", () => {
    const text = "x".repeat(MESSAGE_MAX_UTF16_UNITS);

    expect(normaliseGraderMessage(text)).toBe(text);
  });

  it("P-msg leaves no U+0000 or lone surrogate, stays within the cap and is idempotent", () => {
    fc.assert(
      fc.property(fc.oneof(anyText, nearCap), (text) => {
        const result = normaliseGraderMessage(text);

        expect(result.includes("\u0000")).toBe(false);
        expect(isWellFormed(result)).toBe(true);
        expect(result.length).toBeLessThanOrEqual(MESSAGE_MAX_UTF16_UNITS);
        expect(normaliseGraderMessage(result)).toBe(result);
      }),
    );
  });

  it("P-msg returns a well-formed NUL-free text within the cap unchanged", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 40 }), (text) => {
        const clean = text.replaceAll("\u0000", "");

        expect(normaliseGraderMessage(clean)).toBe(clean);
      }),
    );
  });
});
