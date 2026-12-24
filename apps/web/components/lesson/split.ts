// The value of a splitter: the share of one region along the splitter's axis, in percent
// (design/flows/lesson-environment.md F9.3, A8). Pure, so every rule is checked without layout.

/**
 * "x" is the share of a region at the left edge, so a move to the right grows it; "y" the share of a region at the
 * bottom edge, so a move up grows it.
 */
export type SplitAxis = "x" | "y";

/** The effective limits of the split, whole percentages, `min <= max`. */
export interface SplitRange {
  min: number;
  max: number;
}

// proto.js `SPLIT_STEP`: one arrow key moves the split by 5 %.
const KEY_STEP_PERCENT = 5;

const GROW_KEY: Record<SplitAxis, string> = { x: "ArrowRight", y: "ArrowUp" };
const SHRINK_KEY: Record<SplitAxis, string> = { x: "ArrowLeft", y: "ArrowDown" };

// lesson-environment.md:202: a press that moves less than 4 px is a click, not a drag.
const CLICK_SLOP_PX = 4;

export function clampSplit(value: number, range: SplitRange): number {
  return Math.min(Math.max(value, range.min), range.max);
}

/**
 * The preset after `value`; a value that is no preset (after a free drag, or a clamped preset) starts the cycle
 * again at the first one.
 */
export function nextPreset(value: number, range: SplitRange, presets: readonly number[]): number {
  const index = presets.indexOf(value);
  const next = index === -1 ? presets[0] : presets[(index + 1) % presets.length];
  return clampSplit(next ?? value, range);
}

/** The value a key sets, or `null` for a key the handle does not handle (its default action stays). */
export function keyedSplit(
  key: string,
  value: number,
  range: SplitRange,
  axis: SplitAxis,
  presets: readonly number[],
): number | null {
  switch (key) {
    case GROW_KEY[axis]:
      return clampSplit(value + KEY_STEP_PERCENT, range);
    case SHRINK_KEY[axis]:
      return clampSplit(value - KEY_STEP_PERCENT, range);
    case "Home":
      return range.min;
    case "End":
      return range.max;
    case "Enter":
      return nextPreset(value, range, presets);
    default:
      return null;
  }
}

/** How far the pointer went along `axis`, positive in the direction that grows the share. */
export function splitTravel(dxPx: number, dyPx: number, axis: SplitAxis): number {
  return axis === "x" ? dxPx : -dyPx;
}

export function isClick(travelPx: number): boolean {
  return Math.abs(travelPx) < CLICK_SLOP_PX;
}

/** The split moves by the pointer's travel (design D-5), so a press without movement keeps the value. */
export function dragSplit(
  startValue: number,
  travelPx: number,
  layoutLengthPx: number,
  range: SplitRange,
): number {
  return clampSplit(Math.round(startValue + (travelPx / layoutLengthPx) * 100), range);
}
