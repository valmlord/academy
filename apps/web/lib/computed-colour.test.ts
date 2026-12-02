// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ComputedColourFormatError, toOklch } from "./computed-colour";

// Half a unit of the last digit toOklch prints for L, C and H. Inside this box each token below still renders as
// its own 8-bit sRGB colour, so a contrast ratio computed from the printed value cannot differ from the token's.
const LIGHTNESS_TOLERANCE = 0.00005;
const CHROMA_TOLERANCE = 0.00005;
const HUE_TOLERANCE = 0.0005;

// L and C with four decimals, H with three: the form toOklch prints.
const OKLCH_OUTPUT = /^oklch\((\d+\.\d{4}) (\d+\.\d{4}) (\d+\.\d{3})\)$/;

describe("toOklch", () => {
  it.each([
    {
      theme: "light",
      property: "color",
      computed: "lab(98.26 0 0)",
      lightness: 0.985,
      chroma: 0,
      hue: 0,
    },
    {
      theme: "light",
      property: "backgroundColor",
      computed: "lab(45.8117 62.8782 44.761)",
      lightness: 0.55,
      chroma: 0.2,
      hue: 27.325,
    },
    {
      theme: "dark",
      property: "color",
      computed: "lab(2.75381 0 0)",
      lightness: 0.145,
      chroma: 0,
      hue: 0,
    },
    {
      theme: "dark",
      property: "backgroundColor",
      computed: "lab(63.8029 57.8438 29.6123)",
      lightness: 0.704,
      chroma: 0.182,
      hue: 22.216,
    },
  ])(
    "converts the measured lab() value of $theme $property to its globals.css destructive token",
    ({ computed, lightness, chroma, hue }) => {
      const converted = toOklch(computed);

      const printed = OKLCH_OUTPUT.exec(converted);
      expect(printed, converted).not.toBeNull();
      const [, printedLightness, printedChroma, printedHue] = printed ?? [];
      expect(Math.abs(Number(printedLightness) - lightness)).toBeLessThanOrEqual(
        LIGHTNESS_TOLERANCE,
      );
      expect(Math.abs(Number(printedChroma) - chroma)).toBeLessThanOrEqual(CHROMA_TOLERANCE);
      expect(Math.abs(Number(printedHue) - hue)).toBeLessThanOrEqual(HUE_TOLERANCE);
    },
  );

  it("returns a value already in oklch form unchanged", () => {
    const computed = "oklch(0.55 0.2 27.325)";

    const converted = toOklch(computed);

    expect(converted).toBe(computed);
  });

  it("throws ComputedColourFormatError naming the value for any other form", () => {
    const computed = "rgb(204, 40, 38)";

    const convert = (): string => toOklch(computed);

    expect(convert).toThrow(ComputedColourFormatError);
    expect(convert).toThrow(computed);
  });
});
