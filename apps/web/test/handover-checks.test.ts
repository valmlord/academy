import { describe, expect, it } from "vitest";
import { handoverViolations } from "@/e2e/handover-checks";
import type { HandoverFrame, HandoverRecord } from "@/e2e/handover-sampler";
import { homeTitle } from "@/lib/copy";

// AC68's checks on records built by hand: a compliant handover (previous page at 0 ms, seven stable Skeletons from
// 50 ms, the content from 3050 ms, sampled to 4100 ms, announced once at the first loading frame), and one small
// change of it per row. Each row expects the exact list of half ids, so a half that also fires cannot hide another.

const BEFORE = "Course title";
const STEP_MS = 50;
const SKELETON_IDS = [1, 2, 3, 4, 5, 6, 7];
const BOXES = SKELETON_IDS.map((id) => `16,${id * 40},300,16`).join(";");

function previous(t: number): HandoverFrame {
  return {
    t,
    mains: 1,
    isPrevious: true,
    dashboard: null,
    title: BEFORE,
    focus: "recorded",
    isRecordedConnected: true,
    announcer: BEFORE,
  };
}

function noMain(t: number): HandoverFrame {
  return { ...previous(t), mains: 0, isPrevious: false };
}

function loading(t: number): HandoverFrame {
  return {
    ...previous(t),
    isPrevious: false,
    dashboard: {
      skeletonIds: SKELETON_IDS,
      skeletonBoxes: BOXES,
      areSkeletonsHidden: true,
      h1: homeTitle,
      status: "",
      tabbable: 0,
      hasContent: false,
    },
    title: homeTitle,
    announcer: homeTitle,
  };
}

type DashboardPart = NonNullable<HandoverFrame["dashboard"]>;

function dashboardOf(frame: HandoverFrame): DashboardPart {
  if (frame.dashboard === null) throw new Error(`frame at ${frame.t} ms is no dashboard frame`);
  return frame.dashboard;
}

function content(t: number): HandoverFrame {
  const frame = loading(t);
  return {
    ...frame,
    dashboard: {
      ...dashboardOf(frame),
      skeletonIds: [],
      skeletonBoxes: "",
      tabbable: 5,
      hasContent: true,
    },
  };
}

/** Frames of one kind every STEP_MS from `from` up to, not including, `to`. */
function run(kind: (t: number) => HandoverFrame, from: number, to: number): HandoverFrame[] {
  const frames: HandoverFrame[] = [];
  for (let t = from; t < to; t += STEP_MS) frames.push(kind(t));
  return frames;
}

function recordOf(frames: HandoverFrame[]): HandoverRecord {
  return { isDone: true, activation: { title: BEFORE, announcer: BEFORE }, frames };
}

const CONTENT_FRAMES = run(content, 3050, 4150);

function compliant(): HandoverFrame[] {
  return [previous(0), ...run(loading, 50, 3050), ...CONTENT_FRAMES];
}

/** The compliant frames with the one at `t` replaced. */
function changedAt(t: number, change: (frame: HandoverFrame) => HandoverFrame): HandoverFrame[] {
  return compliant().map((frame) => (frame.t === t ? change(frame) : frame));
}

function changedDashboardAt(t: number, change: Partial<DashboardPart>): HandoverFrame[] {
  return changedAt(t, (frame) => ({ ...frame, dashboard: { ...dashboardOf(frame), ...change } }));
}

const ROWS: [string, string, string[], HandoverFrame[]][] = [
  ["G1", "a compliant handover", [], compliant()],
  [
    "G2",
    "90 ms without main before the first loading frame",
    [],
    [previous(0), noMain(10), noMain(55), ...run(loading, 100, 3050), ...CONTENT_FRAMES],
  ],
  [
    "G3",
    "body focused once the recorded element left the document",
    [],
    compliant().map((frame) =>
      frame.t >= 50 ? { ...frame, focus: "body", isRecordedConnected: false } : frame,
    ),
  ],
  [
    "G4",
    "the first loading frame at exactly 1000 ms, announced in it",
    [],
    [...run(previous, 0, 1000), ...run(loading, 1000, 3050), ...CONTENT_FRAMES],
  ],
  [
    "G5",
    "announced two frames after the first loading frame, within 1 s (#400)",
    [],
    [...run(previous, 0, 100), ...run(loading, 100, 3050), ...CONTENT_FRAMES].map((frame) =>
      frame.t <= 150 ? { ...frame, announcer: BEFORE } : frame,
    ),
  ],
  [
    "G6",
    "announced in the first frame after 1 s",
    [],
    compliant().map((frame) => (frame.t <= 1000 ? { ...frame, announcer: BEFORE } : frame)),
  ],
  ["R1", "no content frame", ["LD1a"], [previous(0), ...run(loading, 50, 5050)]],
  ["R2", "no loading frame", ["LD1b"], [...run(previous, 0, 300), ...run(content, 300, 4150)]],
  [
    "R3",
    "two main in a frame before the loading state",
    ["LD2a"],
    changedAt(0, (f) => ({ ...f, mains: 2 })),
  ],
  [
    "R4",
    "120 ms without main",
    ["LD2b"],
    [previous(0), noMain(10), noMain(70), ...run(loading, 130, 3050), ...CONTENT_FRAMES],
  ],
  [
    "R5",
    "the first loading frame at 1001 ms, announced in it",
    ["LD3a"],
    [...run(previous, 0, 1000), ...run(loading, 1001, 3050), ...CONTENT_FRAMES],
  ],
  [
    "R6",
    "the previous page between two loading frames",
    ["LD3b"],
    changedAt(100, (f) => ({ ...previous(f.t), announcer: homeTitle })),
  ],
  [
    "R7",
    "a dashboard frame with no Skeleton and no content",
    ["LD4a"],
    changedDashboardAt(100, { skeletonIds: [], skeletonBoxes: "" }),
  ],
  ["R8", "a loading frame after the content frame", ["LD4b"], changedAt(3100, (f) => loading(f.t))],
  [
    "R9",
    "a loading frame's h1 is another page's",
    ["LD4c"],
    changedDashboardAt(100, { h1: "Каталог" }),
  ],
  [
    "R10",
    "a loading frame's status has text",
    ["LD4d", "LD5b"],
    changedDashboardAt(100, { status: "x" }),
  ],
  [
    "R11",
    "a loading frame has no status container",
    ["LD4d", "LD5b"],
    changedDashboardAt(100, { status: null }),
  ],
  [
    "R12",
    "a loading frame exposes a Skeleton",
    ["LD4e"],
    changedDashboardAt(100, { areSkeletonsHidden: false }),
  ],
  ["R13", "a loading frame has a Tab stop", ["LD4f"], changedDashboardAt(100, { tabbable: 1 })],
  [
    "R14",
    "a loading frame's title is empty",
    ["LD4g"],
    changedAt(100, (f) => ({ ...f, title: "" })),
  ],
  [
    "R15",
    "a loading frame shows another Skeleton element",
    ["LD4h"],
    changedDashboardAt(100, { skeletonIds: [...SKELETON_IDS.slice(0, 6), 8] }),
  ],
  [
    "R16",
    "a loading frame shows six Skeletons",
    ["LD4h", "LD4i"],
    changedDashboardAt(100, {
      skeletonIds: SKELETON_IDS.slice(0, 6),
      skeletonBoxes: BOXES.split(";").slice(0, 6).join(";"),
    }),
  ],
  [
    "R17",
    "a loading frame's Skeleton moved 1 px",
    ["LD4i"],
    changedDashboardAt(100, { skeletonBoxes: BOXES.replace("16,40,", "17,40,") }),
  ],
  [
    "R18",
    "focus moved in a handover frame",
    ["LD5a"],
    changedAt(100, (f) => ({ ...f, focus: "other" })),
  ],
  [
    "R19",
    "the content frame's status has text",
    ["LD5b"],
    changedDashboardAt(3050, { status: "x" }),
  ],
  [
    "R20",
    "the announcer never changes",
    ["LD5c"],
    compliant().map((frame) => ({ ...frame, announcer: BEFORE })),
  ],
  [
    "R21",
    "a second change, back to empty, after the content frame",
    ["LD5c"],
    compliant().map((frame) => (frame.t >= 3100 ? { ...frame, announcer: "" } : frame)),
  ],
  [
    "R22",
    "the change is to another page's name",
    ["LD5d"],
    compliant().map((frame) =>
      frame.announcer === homeTitle ? { ...frame, announcer: "Каталог" } : frame,
    ),
  ],
  [
    "R23",
    "announced in the second frame after 1 s, the loading state from 50 ms",
    ["LD5f"],
    compliant().map((frame) => (frame.t <= 1050 ? { ...frame, announcer: BEFORE } : frame)),
  ],
  [
    "R24",
    "the first loading frame at 1001 ms, announced in the frame after it",
    ["LD3a", "LD5f"],
    [
      ...run(previous, 0, 1000),
      { ...loading(1001), announcer: BEFORE },
      ...run(loading, 1051, 3050),
      ...CONTENT_FRAMES,
    ],
  ],
];

describe("handoverViolations (AC68, LD1-LD5)", () => {
  it.each(ROWS)("%s: %s breaks exactly %j", (_id, _what, expected, frames) => {
    const violations = handoverViolations(recordOf(frames));

    expect(violations.map((message) => message.split(":")[0])).toEqual(expected);
  });
});
