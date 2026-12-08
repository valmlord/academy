import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MachineClock } from "../terminal/machine";
import { StatusTextGap } from "./status-gap";

const GAP_MS = 150;
// A fixed seed makes a property that goes red once go red on every run.
const PROPERTY_RUNS = { numRuns: 1000, seed: 408 };

interface ManualTimer {
  callback: () => void;
  dueAt: number;
  isLive: boolean;
}

// A clock whose time and firings the test drives: a timer can be left unfired past its due time, or
// fired before it, as a throttled or busy browser tab does.
class ManualClock implements MachineClock {
  time = 0;
  readonly #timers: ManualTimer[] = [];

  now(): number {
    return this.time;
  }

  setTimer(callback: () => void, ms: number): () => void {
    const timer: ManualTimer = { callback, dueAt: this.time + ms, isLive: true };
    this.#timers.push(timer);
    return () => {
      timer.isLive = false;
    };
  }

  fireDue(): void {
    for (const timer of [...this.#timers]) {
      if (!timer.isLive || timer.dueAt > this.time) continue;
      timer.isLive = false;
      timer.callback();
    }
  }

  fireNext(): void {
    const timer = this.#timers.find((candidate) => candidate.isLive);
    if (timer === undefined) return;
    timer.isLive = false;
    timer.callback();
  }

  liveTimers(): number {
    return this.#timers.filter((timer) => timer.isLive).length;
  }
}

const fakeTimerClock: MachineClock = {
  now: () => Date.now(),
  setTimer: (callback, ms) => {
    const id = setTimeout(callback, ms);
    return () => clearTimeout(id);
  },
};

function fakeTimerGap(initialText = "I"): { gap: StatusTextGap; texts: string[] } {
  const texts: string[] = [];
  const gap = new StatusTextGap({
    initialText,
    gapMs: GAP_MS,
    clock: fakeTimerClock,
    onText: (text) => texts.push(text),
  });
  return { gap, texts };
}

/** `onWritten` runs inside `onText`, after the text is recorded, to call the gap back. */
function manualGap(
  clock: ManualClock,
  onWritten?: (text: string, gap: StatusTextGap) => void,
): { gap: StatusTextGap; texts: string[] } {
  const texts: string[] = [];
  const gap: StatusTextGap = new StatusTextGap({
    initialText: "I",
    gapMs: GAP_MS,
    clock,
    onText: (text) => {
      texts.push(text);
      onWritten?.(text, gap);
    },
  });
  return { gap, texts };
}

describe("StatusTextGap on fake timers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("U-gap-1 sets the first text at once and the next one a full gap after it", () => {
    const { gap, texts } = fakeTimerGap();

    gap.set("A");
    vi.advanceTimersByTime(10);
    gap.set("B");
    const atSecondSet = [...texts];
    vi.advanceTimersByTime(139);
    const beforeGap = [...texts];
    vi.advanceTimersByTime(1);

    expect(atSecondSet).toEqual(["A"]);
    expect(beforeGap).toEqual(["A"]);
    expect(texts).toEqual(["A", "B"]);
  });

  it("U-gap-2 sets only the newest of the texts waiting for the gap", () => {
    const { gap, texts } = fakeTimerGap();

    gap.set("A");
    gap.set("B");
    gap.set("C");
    const atSets = [...texts];
    vi.advanceTimersByTime(150);
    const afterGap = [...texts];
    vi.advanceTimersByTime(150);

    expect(atSets).toEqual(["A"]);
    expect(afterGap).toEqual(["A", "C"]);
    expect(texts).toEqual(["A", "C"]);
  });

  it("U-gap-3a drops a waiting text equal to the shown one", () => {
    const { gap, texts } = fakeTimerGap();

    gap.set("A");
    vi.advanceTimersByTime(10);
    gap.set("A");
    vi.advanceTimersByTime(150);

    expect(texts).toEqual(["A"]);
  });

  it("U-gap-3b drops a text equal to the initial text", () => {
    const { gap, texts } = fakeTimerGap();

    gap.set("I");
    vi.advanceTimersByTime(150);

    expect(texts).toEqual([]);
  });

  it("U-gap-3c sets nothing for a re-announce on an empty line", () => {
    const { gap, texts } = fakeTimerGap("");

    gap.set("", { isReannounce: true });
    vi.advanceTimersByTime(150);

    expect(texts).toEqual([]);
  });

  it("U-gap-4 re-announces the shown text as an empty text, then the text a full gap later", () => {
    const { gap, texts } = fakeTimerGap();
    gap.set("A");
    vi.advanceTimersByTime(150);

    gap.set("A", { isReannounce: true });
    const atPress = [...texts];
    vi.advanceTimersByTime(149);
    const beforeGap = [...texts];
    vi.advanceTimersByTime(1);

    expect(atPress).toEqual(["A", ""]);
    expect(beforeGap).toEqual(["A", ""]);
    expect(texts).toEqual(["A", "", "A"]);
  });

  it("U-gap-5 sets a re-announced text unlike the shown one once, with no empty text", () => {
    const { gap, texts } = fakeTimerGap();
    gap.set("A");
    vi.advanceTimersByTime(150);

    gap.set("B", { isReannounce: true });
    const atPress = [...texts];
    vi.advanceTimersByTime(300);

    expect(atPress).toEqual(["A", "B"]);
    expect(texts).toEqual(["A", "B"]);
  });

  it("U-gap-6 drops the waiting text on dispose and leaves no timer", () => {
    const { gap, texts } = fakeTimerGap();
    gap.set("A");
    gap.set("B");

    gap.dispose();
    const timersAfterDispose = vi.getTimerCount();
    vi.advanceTimersByTime(150);

    expect(timersAfterDispose).toBe(0);
    expect(texts).toEqual(["A"]);
  });
});

describe("StatusTextGap on a clock that fires late or early", () => {
  it("U-gap-7 keeps a re-announce two texts apart when a due timer has not fired yet", () => {
    const clock = new ManualClock();
    const { gap, texts } = manualGap(clock);

    gap.set("A");
    const atFirstSet = [...texts];
    clock.time = 10;
    gap.set("B");
    const atSecondSet = [...texts];
    const timersWhileWaiting = clock.liveTimers();
    clock.time = 200;
    gap.set("A", { isReannounce: true });
    const atReannounce = [...texts];
    const timersAfterReannounce = clock.liveTimers();
    clock.fireDue();
    const afterStaleFiring = [...texts];
    const timersAfterStaleFiring = clock.liveTimers();
    clock.time = 349;
    clock.fireDue();
    const beforeGap = [...texts];
    const timersBeforeGap = clock.liveTimers();
    clock.time = 350;
    clock.fireDue();

    expect(atFirstSet).toEqual(["A"]);
    expect(atSecondSet).toEqual(["A"]);
    expect(timersWhileWaiting).toBe(1);
    expect(atReannounce).toEqual(["A", ""]);
    expect(timersAfterReannounce).toBe(1);
    expect(afterStaleFiring).toEqual(["A", ""]);
    expect(timersAfterStaleFiring).toBe(1);
    expect(beforeGap).toEqual(["A", ""]);
    expect(timersBeforeGap).toBe(1);
    expect(texts).toEqual(["A", "", "A"]);
    expect(clock.liveTimers()).toBe(0);
  });

  it("U-gap-8 sets nothing from a timer fired before the gap ends and waits for the rest", () => {
    const clock = new ManualClock();
    const { gap, texts } = manualGap(clock);

    gap.set("A");
    clock.time = 10;
    gap.set("B");
    const timersWhileWaiting = clock.liveTimers();
    clock.time = 140;
    clock.fireNext();
    const afterEarlyFiring = [...texts];
    const timersAfterEarlyFiring = clock.liveTimers();
    clock.time = 149;
    clock.fireDue();
    const beforeGap = [...texts];
    clock.time = 150;
    clock.fireDue();

    expect(timersWhileWaiting).toBe(1);
    expect(afterEarlyFiring).toEqual(["A"]);
    expect(timersAfterEarlyFiring).toBe(1);
    expect(beforeGap).toEqual(["A"]);
    expect(texts).toEqual(["A", "B"]);
    expect(clock.liveTimers()).toBe(0);
  });
});

// onText runs inside the gap (comment 1: "nothing after dispose()"); an unmount flushed at once
// disposes from inside it, and a page may set a newer text from inside it.
describe("StatusTextGap called back from inside onText", () => {
  it("U-gap-9 sets nothing more, leaves no timer when onText disposes during a re-announce", () => {
    const clock = new ManualClock();
    const { gap, texts } = manualGap(clock, (text, calledGap) => {
      if (text === "") calledGap.dispose();
    });
    gap.set("A");
    clock.time = 150;

    gap.set("A", { isReannounce: true });
    const timersAfterDispose = clock.liveTimers();
    gap.set("B");
    clock.time = 300;
    clock.fireDue();

    expect(timersAfterDispose).toBe(0);
    expect(texts).toEqual(["A", ""]);
  });

  it("U-gap-10 sets a text given inside onText a full gap after the text being written", () => {
    const clock = new ManualClock();
    const { gap, texts } = manualGap(clock, (text, calledGap) => {
      if (text === "A") calledGap.set("B");
    });

    gap.set("A");
    const atSet = [...texts];
    clock.time = 149;
    clock.fireDue();
    const beforeGap = [...texts];
    clock.time = 150;
    clock.fireDue();

    expect(atSet).toEqual(["A"]);
    expect(beforeGap).toEqual(["A"]);
    expect(texts).toEqual(["A", "B"]);
    expect(clock.liveTimers()).toBe(0);
  });
});

// "advance" moves the clock and fires the timers that are due; "stall" moves it and fires nothing
// (a throttled tab); "fire-early" fires the oldest live timer before its due time.
type GapStep =
  | { op: "set"; text: string; isReannounce: boolean }
  | { op: "advance"; ms: number }
  | { op: "stall"; ms: number }
  | { op: "fire-early" };

const gapStep: fc.Arbitrary<GapStep> = fc.oneof(
  fc.record({
    op: fc.constant<"set">("set"),
    text: fc.constantFrom("", "I", "A", "B"),
    isReannounce: fc.boolean(),
  }),
  fc.record({ op: fc.constant<"advance">("advance"), ms: fc.integer({ min: 0, max: 400 }) }),
  fc.record({ op: fc.constant<"stall">("stall"), ms: fc.integer({ min: 0, max: 400 }) }),
  fc.record({ op: fc.constant<"fire-early">("fire-early") }),
);

interface GapRun {
  /** The shortest time between two consecutive texts; Infinity with fewer than two. */
  minGapMs: number;
  /** Texts set while the line already showed them. */
  repeatedTexts: number;
  maxLiveTimers: number;
  shownText: string;
  lastGivenText: string;
}

/** Runs the steps, then fires every timer until none is left, so every waiting text lands. */
function runSteps(steps: readonly GapStep[]): GapRun {
  const clock = new ManualClock();
  const run: GapRun = {
    minGapMs: Number.POSITIVE_INFINITY,
    repeatedTexts: 0,
    maxLiveTimers: 0,
    shownText: "I",
    lastGivenText: "I",
  };
  let lastSetAt: number | null = null;
  const gap = new StatusTextGap({
    initialText: "I",
    gapMs: GAP_MS,
    clock,
    onText: (text) => {
      if (lastSetAt !== null) run.minGapMs = Math.min(run.minGapMs, clock.time - lastSetAt);
      if (text === run.shownText) run.repeatedTexts += 1;
      lastSetAt = clock.time;
      run.shownText = text;
    },
  });
  for (const step of steps) {
    if (step.op === "set") {
      gap.set(step.text, { isReannounce: step.isReannounce });
      run.lastGivenText = step.text;
    } else if (step.op === "advance") {
      clock.time += step.ms;
      clock.fireDue();
    } else if (step.op === "stall") {
      clock.time += step.ms;
    } else {
      clock.fireNext();
    }
    run.maxLiveTimers = Math.max(run.maxLiveTimers, clock.liveTimers());
  }
  while (clock.liveTimers() > 0) {
    clock.time += GAP_MS;
    clock.fireDue();
  }
  return run;
}

describe("StatusTextGap properties", () => {
  const steps = fc.array(gapStep, { maxLength: 30 });

  it("U-gap-P1 sets two consecutive texts at least the gap apart", () => {
    fc.assert(
      fc.property(steps, (generated) => {
        const { minGapMs } = runSteps(generated);

        expect(minGapMs).toBeGreaterThanOrEqual(GAP_MS);
      }),
      PROPERTY_RUNS,
    );
  });

  it("U-gap-P2 never sets the text the line already shows", () => {
    fc.assert(
      fc.property(steps, (generated) => {
        const { repeatedTexts } = runSteps(generated);

        expect(repeatedTexts).toBe(0);
      }),
      PROPERTY_RUNS,
    );
  });

  it("U-gap-P3 holds at most one timer", () => {
    fc.assert(
      fc.property(steps, (generated) => {
        const { maxLiveTimers } = runSteps(generated);

        expect(maxLiveTimers).toBeLessThanOrEqual(1);
      }),
      PROPERTY_RUNS,
    );
  });

  it("U-gap-P4 ends showing the newest text it was given", () => {
    fc.assert(
      fc.property(steps, (generated) => {
        const { shownText, lastGivenText } = runSteps(generated);

        expect(shownText).toBe(lastGivenText);
      }),
      PROPERTY_RUNS,
    );
  });
});
