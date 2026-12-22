import { homeTitle } from "../lib/copy";
import type { HandoverFrame, HandoverRecord } from "./handover-sampler";

// AC68's checks of LD1-LD5 (design/flows/ia.md "Loading on arrival") over one sampled handover, split into halves
// so each can be seen failing alone. Every message starts with its half id and a colon.

// 1 s after the activation bounds LD3 (the loading state or the content) and LD5 (the announcement, which may come
// in the frame after that 1 s); the sampler's window ends past the same 1 s. LD2: at most 100 ms without main.
const FIRST_DASHBOARD_FRAME_BOUND_MS = 1000;
const NO_MAIN_BOUND_MS = 100;

type DashboardFrame = HandoverFrame & { dashboard: NonNullable<HandoverFrame["dashboard"]> };

function isDashboardFrame(frame: HandoverFrame): frame is DashboardFrame {
  return frame.mains === 1 && !frame.isPrevious && frame.dashboard !== null;
}

function isContentFrame(frame: HandoverFrame): boolean {
  return isDashboardFrame(frame) && frame.dashboard.hasContent;
}

function isLoadingFrame(frame: HandoverFrame): frame is DashboardFrame {
  return (
    isDashboardFrame(frame) && !frame.dashboard.hasContent && frame.dashboard.skeletonIds.length > 0
  );
}

function at(index: number, frame: HandoverFrame): string {
  return `frame ${index} at ${Math.round(frame.t)} ms`;
}

interface Found {
  index: number;
  frame: HandoverFrame;
}

// The first frame from `from` on that matches; the handover is a prefix of the frames, so indexes agree.
function findFrame(
  frames: HandoverFrame[],
  matches: (frame: HandoverFrame) => boolean,
  from = 0,
): Found | undefined {
  for (let index = from; index < frames.length; index += 1) {
    const frame = frames[index];
    if (frame !== undefined && matches(frame)) return { index, frame };
  }
  return undefined;
}

function loadingFrameViolations(frames: HandoverFrame[]): string[] {
  const out: string[] = [];
  const first = frames.find(isLoadingFrame);
  frames.forEach((frame, index) => {
    if (!isLoadingFrame(frame) || first === undefined) return;
    const { dashboard } = frame;
    if (dashboard.h1 !== homeTitle) out.push(`LD4c: ${at(index, frame)} has h1 ${dashboard.h1}`);
    if (dashboard.status !== "")
      out.push(`LD4d: ${at(index, frame)} has status ${dashboard.status}`);
    if (!dashboard.areSkeletonsHidden) out.push(`LD4e: ${at(index, frame)} exposes a Skeleton`);
    if (dashboard.tabbable !== 0)
      out.push(`LD4f: ${at(index, frame)} has ${dashboard.tabbable} Tab stops`);
    if (frame.title !== homeTitle) out.push(`LD4g: ${at(index, frame)} has title "${frame.title}"`);
    if (dashboard.skeletonIds.join(",") !== first.dashboard.skeletonIds.join(",")) {
      out.push(
        `LD4h: ${at(index, frame)} shows other Skeleton elements than the first loading frame`,
      );
    }
    if (dashboard.skeletonBoxes !== first.dashboard.skeletonBoxes) {
      out.push(`LD4i: ${at(index, frame)} moved a Skeleton box`);
    }
  });
  return out;
}

function announcerViolations(record: HandoverRecord): string[] {
  const out: string[] = [];
  const changes: number[] = [];
  let text = record.activation.announcer;
  record.frames.forEach((frame, index) => {
    if (frame.announcer !== text) changes.push(index);
    text = frame.announcer;
  });
  if (changes.length !== 1) out.push(`LD5c: the announcer changed ${changes.length} times`);
  const [first] = changes;
  if (first === undefined) return out;
  const announced = record.frames[first]?.announcer;
  if (announced !== homeTitle) out.push(`LD5d: frame ${first} announced "${announced}"`);
  // No bound from the first dashboard frame (#400): the announcer's text commits two scheduler tasks after the tree
  // change (a passive effect, then a re-render), and a frame can be rendered before each; LD5 bounds it by time only.
  const lateIndex = record.frames.findIndex((late) => late.t > FIRST_DASHBOARD_FRAME_BOUND_MS);
  if (lateIndex !== -1 && first > lateIndex) {
    out.push(`LD5f: announced in frame ${first}, after 1 s plus one frame`);
  }
  return out;
}

/** Every LD1-LD5 half the record breaks, in check order; empty for a compliant handover. */
export function handoverViolations(record: HandoverRecord): string[] {
  const { frames } = record;
  const out: string[] = [];
  const contentIndex = frames.findIndex(isContentFrame);
  const handover = contentIndex === -1 ? frames : frames.slice(0, contentIndex + 1);
  const afterContent = contentIndex === -1 ? [] : frames.slice(contentIndex + 1);
  const last = frames.at(-1);
  if (contentIndex === -1) out.push(`LD1a: no content frame up to ${Math.round(last?.t ?? 0)} ms`);
  if (!handover.some(isLoadingFrame)) out.push("LD1b: no loading frame before the content");

  const multiple = findFrame(handover, (frame) => frame.mains > 1);
  if (multiple !== undefined) {
    out.push(`LD2a: ${at(multiple.index, multiple.frame)} has ${multiple.frame.mains} main`);
  }
  let noMainMs = 0;
  handover.forEach((frame, index) => {
    const next = frames[index + 1];
    if (frame.mains === 0 && next !== undefined) noMainMs += next.t - frame.t;
  });
  if (noMainMs > NO_MAIN_BOUND_MS) out.push(`LD2b: ${Math.round(noMainMs)} ms without main`);

  const firstDashboard = findFrame(
    handover,
    (frame) => isLoadingFrame(frame) || isContentFrame(frame),
  );
  if (firstDashboard === undefined) out.push("LD3a: no loading or content frame");
  else if (firstDashboard.frame.t > FIRST_DASHBOARD_FRAME_BOUND_MS) {
    out.push(
      `LD3a: the first loading or content frame is ${at(firstDashboard.index, firstDashboard.frame)}`,
    );
  }
  const previousAgain =
    firstDashboard === undefined
      ? undefined
      : findFrame(handover, (frame) => frame.isPrevious, firstDashboard.index + 1);
  if (previousAgain !== undefined) {
    out.push(`LD3b: ${at(previousAgain.index, previousAgain.frame)} shows the previous page again`);
  }

  const neither = findFrame(
    handover,
    (frame) => isDashboardFrame(frame) && !isLoadingFrame(frame) && !isContentFrame(frame),
  );
  if (neither !== undefined) {
    out.push(
      `LD4a: ${at(neither.index, neither.frame)} shows neither the loading state nor the content`,
    );
  }
  const loadingAfter = afterContent.findIndex(isLoadingFrame);
  if (loadingAfter !== -1)
    out.push(`LD4b: frame ${contentIndex + 1 + loadingAfter} is a loading frame after the content`);
  out.push(...loadingFrameViolations(handover));

  // Focus stays on the element the activation left it on, or is on body once that element left the document.
  const moved = findFrame(
    handover,
    (frame) =>
      !(frame.focus === "recorded" || (frame.focus === "body" && !frame.isRecordedConnected)),
  );
  if (moved !== undefined) out.push(`LD5a: ${at(moved.index, moved.frame)} moved focus`);
  const spoke = findFrame(
    handover,
    (frame) => isDashboardFrame(frame) && frame.dashboard.status !== "",
  );
  if (spoke !== undefined) {
    out.push(`LD5b: ${at(spoke.index, spoke.frame)} has a non-empty or missing status`);
  }
  out.push(...announcerViolations(record));
  return out;
}

/** The handover as a sequence of frame shapes with their start times, for a failure message. */
export function swapSummary(record: HandoverRecord): string {
  const shapes: string[] = [];
  let shown = "";
  for (const frame of record.frames) {
    const shape =
      frame.mains !== 1
        ? `main x${frame.mains}`
        : frame.isPrevious
          ? "previous"
          : isContentFrame(frame)
            ? "content"
            : isLoadingFrame(frame)
              ? `loading(${frame.dashboard.skeletonIds.length})`
              : "dashboard without loading or content";
    if (shape !== shown) shapes.push(`${shape}@${Math.round(frame.t)}`);
    shown = shape;
  }
  return shapes.join(" > ");
}
