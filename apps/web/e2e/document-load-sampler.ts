import { z } from "zod";
import { HANDOVER_READ_HOLD_MS, HOLD_RELEASE_MARGIN_MS } from "./held-navigation";

// NV8's per-frame sampler for a document load of / (design/flows/ia.md NV8), installed as an init script, the schema
// of the record it leaves on `window`, and the NV8 checks over that record. Separate from handover-sampler.ts: that
// one starts at a home-link click and its checks apply LD2, LD3 and LD5, which a document load does not have to meet
// (frames with no main while the HTML streams are expected, nothing is announced).

export const DOCUMENT_LOAD_KEY = "__documentLoadRecord";

// NV8 leaves the window to the test; this is the 5f52c87 AC110 one: until 2 s after the first content frame.
export const AFTER_CONTENT_MS = 2_000;

// Caps a load whose content never comes: the held read, the slowest release, then the after-content window.
export const DOCUMENT_LOAD_WINDOW_MS =
  HANDOVER_READ_HOLD_MS + HOLD_RELEASE_MARGIN_MS + AFTER_CONTENT_MS;

// ia.md :1018, row "loading": "seven `aria-hidden` Skeletons, a Card of three and four lines".
const DASHBOARD_SKELETON_COUNT = 7;

const DocumentLoadFrameSchema = z.object({
  t: z.number(),
  mains: z.number(),
  skeletonIds: z.array(z.number()),
  areSkeletonsHidden: z.boolean(),
  hasContent: z.boolean(),
});

export const DocumentLoadRecordSchema = z.object({
  isDone: z.literal(true),
  navigationType: z.string(),
  frames: z.array(DocumentLoadFrameSchema),
});

type DocumentLoadFrame = z.infer<typeof DocumentLoadFrameSchema>;
export type DocumentLoadRecord = z.infer<typeof DocumentLoadRecordSchema>;

export interface DocumentLoadSamplerOptions {
  key: string;
  windowMs: number;
  afterContentMs: number;
}

// Runs in the page, so it uses nothing from this module's scope. The init script runs in every document of the page,
// the sign-in page's included, so it records only in a document of /.
export function installDocumentLoadSampler({
  key,
  windowMs,
  afterContentMs,
}: DocumentLoadSamplerOptions): void {
  if (location.pathname !== "/") return;
  const [entry] = performance.getEntriesByType("navigation");
  const record: { isDone: boolean; navigationType: string; frames: unknown[] } = {
    isDone: false,
    navigationType: entry instanceof PerformanceNavigationTiming ? entry.type : "unknown",
    frames: [],
  };
  Reflect.set(window, key, record);
  // Per-element ids, so a frame tells the same Skeleton elements from new ones of the same shape.
  const ids = new WeakMap<Element, number>();
  let nextId = 1;
  const idOf = (element: Element): number => {
    const known = ids.get(element);
    if (known !== undefined) return known;
    ids.set(element, nextId);
    nextId += 1;
    return nextId - 1;
  };
  let contentT: number | null = null;
  const sample = (): void => {
    // From the document's time origin, so the window counts from the start of the load, not from this script.
    const t = performance.now();
    const mains = Array.from(document.querySelectorAll("main"));
    const main = mains.length === 1 ? mains[0] : undefined;
    const skeletons =
      main === undefined ? [] : Array.from(main.querySelectorAll('[data-slot="skeleton"]'));
    const hasContent =
      main !== undefined && main.querySelector('[aria-labelledby="next-lesson-heading"]') !== null;
    record.frames.push({
      t,
      mains: mains.length,
      skeletonIds: skeletons.map(idOf),
      areSkeletonsHidden: skeletons.every(
        (skeleton) => skeleton.closest('[aria-hidden="true"]') !== null,
      ),
      hasContent,
    });
    if (contentT === null && hasContent) contentT = t;
    if (t >= windowMs || (contentT !== null && t >= contentT + afterContentMs)) {
      record.isDone = true;
    } else requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

// On a document load of / before any navigation every main is the dashboard's ((dashboard)/layout.tsx).
function isDashboardFrame(frame: DocumentLoadFrame): boolean {
  return frame.mains === 1;
}

function isContentFrame(frame: DocumentLoadFrame): boolean {
  return isDashboardFrame(frame) && frame.hasContent;
}

function isLoadingFrame(frame: DocumentLoadFrame): boolean {
  return isDashboardFrame(frame) && !frame.hasContent && frame.skeletonIds.length > 0;
}

function at(frame: DocumentLoadFrame): string {
  return `frame at ${Math.round(frame.t)} ms`;
}

function sameIds(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** One message per broken NV8 clause, each starting with its id and a colon; every clause is checked. */
export function nv8Violations(record: DocumentLoadRecord): string[] {
  const out: string[] = [];
  const { frames } = record;
  const contentIndex = frames.findIndex(isContentFrame);
  const beforeContent = contentIndex === -1 ? frames : frames.slice(0, contentIndex);
  const afterContent = contentIndex === -1 ? [] : frames.slice(contentIndex + 1);
  const loadingBefore = beforeContent.filter(isLoadingFrame);
  const [firstLoading] = loadingBefore;

  if (contentIndex === -1) out.push("setup-content: no content frame inside the window");
  if (firstLoading === undefined) {
    out.push("setup-loading: no loading frame before the first content frame");
  }
  const other = frames.find(
    (frame) => isDashboardFrame(frame) && !isLoadingFrame(frame) && !isContentFrame(frame),
  );
  if (other !== undefined) {
    out.push(`NV8a: ${at(other)} shows neither the loading state nor the content`);
  }
  if (firstLoading !== undefined) {
    const replaced = loadingBefore.find(
      (frame) => !sameIds(frame.skeletonIds, firstLoading.skeletonIds),
    );
    if (replaced !== undefined) {
      out.push(
        `NV8b: ${at(replaced)} has Skeletons [${replaced.skeletonIds.join(",")}], the first loading frame [${firstLoading.skeletonIds.join(",")}]`,
      );
    }
    if (firstLoading.skeletonIds.length !== DASHBOARD_SKELETON_COUNT) {
      out.push(
        `NV8d: the first loading frame (${at(firstLoading)}) has ${firstLoading.skeletonIds.length} Skeletons, not ${DASHBOARD_SKELETON_COUNT}`,
      );
    }
  }
  const late = afterContent.find(isLoadingFrame);
  if (late !== undefined) out.push(`NV8c: ${at(late)} shows the loading state after the content`);
  const exposed = frames.find((frame) => isLoadingFrame(frame) && !frame.areSkeletonsHidden);
  if (exposed !== undefined) {
    out.push(`NV8e: ${at(exposed)} has a Skeleton with no aria-hidden ancestor`);
  }
  return out;
}

/** The load as a sequence of frame shapes with their start times, for a failure message. */
export function documentLoadSummary(record: DocumentLoadRecord): string {
  const shapes: string[] = [];
  let shown = "";
  for (const frame of record.frames) {
    const shape =
      frame.mains === 0
        ? "no main"
        : isContentFrame(frame)
          ? "content"
          : isLoadingFrame(frame)
            ? `loading(${frame.skeletonIds.length})`
            : "other";
    if (shape !== shown) shapes.push(`${shape}@${Math.round(frame.t)}`);
    shown = shape;
  }
  return `${record.navigationType}: ${shapes.join(" > ")}`;
}
