// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clampSplit, dragSplit, isClick, keyedSplit, nextPreset, splitTravel } from "./split";

// The split rules of design 2.4 (lesson-environment.md F9.3, A8): S3-S6.

const FULL = { min: 25, max: 75 };
const PRESETS = [50, 35, 65];

describe("nextPreset", () => {
  it("cycles 50, 35, 65 and starts again at 50 from a value that is no preset (S3)", () => {
    expect(nextPreset(50, FULL, PRESETS)).toBe(35);
    expect(nextPreset(35, FULL, PRESETS)).toBe(65);
    expect(nextPreset(65, FULL, PRESETS)).toBe(50);
    expect(nextPreset(47, FULL, PRESETS)).toBe(50);
    expect(nextPreset(55, FULL, PRESETS)).toBe(50);
  });
});

describe("keyedSplit", () => {
  it("moves by 5 within the range on the arrows, jumps to the limits on Home and End, cycles on Enter (S4)", () => {
    const range = { min: 32, max: 66 };

    expect(keyedSplit("ArrowRight", 50, range, "x", PRESETS)).toBe(55);
    expect(keyedSplit("ArrowLeft", 50, range, "x", PRESETS)).toBe(45);
    expect(keyedSplit("ArrowRight", 64, range, "x", PRESETS)).toBe(66);
    expect(keyedSplit("ArrowLeft", 34, range, "x", PRESETS)).toBe(32);
    expect(keyedSplit("Home", 50, range, "x", PRESETS)).toBe(32);
    expect(keyedSplit("End", 50, range, "x", PRESETS)).toBe(66);
    expect(keyedSplit("Enter", 50, range, "x", PRESETS)).toBe(35);
    expect(keyedSplit("Tab", 50, range, "x", PRESETS)).toBeNull();
  });
});

describe("a splitter of the bottom panel's height", () => {
  const range = { min: 15, max: 75 };
  const presets = [35, 50, 20];

  it("grows on Up, shrinks on Down and leaves the arrows of the other axis alone", () => {
    expect(keyedSplit("ArrowUp", 35, range, "y", presets)).toBe(40);
    expect(keyedSplit("ArrowDown", 35, range, "y", presets)).toBe(30);
    expect(keyedSplit("ArrowLeft", 35, range, "y", presets)).toBeNull();
    expect(keyedSplit("ArrowRight", 35, range, "y", presets)).toBeNull();
  });

  it("cycles its own presets on Enter", () => {
    expect(keyedSplit("Enter", 35, range, "y", presets)).toBe(50);
    expect(keyedSplit("Enter", 50, range, "y", presets)).toBe(20);
    expect(keyedSplit("Enter", 20, range, "y", presets)).toBe(35);
  });

  it("grows when the pointer goes up and ignores a sideways move", () => {
    expect(dragSplit(35, splitTravel(300, -100, "y"), 1000, range)).toBe(45);
    expect(dragSplit(35, splitTravel(300, 100, "y"), 1000, range)).toBe(25);
  });
});

describe("isClick", () => {
  it("takes a travel below 4 px as a click, in either direction (S5)", () => {
    expect(isClick(3)).toBe(true);
    expect(isClick(4)).toBe(false);
    expect(isClick(-4)).toBe(false);
  });
});

describe("dragSplit", () => {
  it("keeps the clamped start value when the pointer has not moved (S6)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1024, max: 4000 }),
        fc.integer({ min: 25, max: 50 }),
        fc.integer({ min: 50, max: 75 }),
        (value, width, min, max) => {
          const range = { min, max };

          expect(dragSplit(value, 0, width, range)).toBe(clampSplit(value, range));
        },
      ),
    );
  });
});
