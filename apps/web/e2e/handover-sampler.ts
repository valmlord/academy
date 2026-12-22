import { z } from "zod";

// AC68's per-frame sampler (design/pages/dashboard/acceptance.md), installed as an init script in every document of
// a handover test, and the schema of the record it leaves on `window`.

export const SAMPLER_KEY = "__handoverRecord";

// AC68: sample until 5 s after the activation (the 3 s held read plus 2 s).
export const SAMPLER_WINDOW_MS = 5_000;

const DashboardFrameSchema = z.object({
  skeletonIds: z.array(z.number()),
  skeletonBoxes: z.string(),
  areSkeletonsHidden: z.boolean(),
  h1: z.string().nullable(),
  status: z.string().nullable(),
  tabbable: z.number(),
  hasContent: z.boolean(),
});

const HandoverFrameSchema = z.object({
  t: z.number(),
  mains: z.number(),
  isPrevious: z.boolean(),
  // Only for a frame with one main that is not the previous page's.
  dashboard: DashboardFrameSchema.nullable(),
  title: z.string(),
  focus: z.enum(["recorded", "body", "other"]),
  isRecordedConnected: z.boolean(),
  announcer: z.string().nullable(),
});

export const HandoverRecordSchema = z.object({
  isDone: z.literal(true),
  activation: z.object({ title: z.string(), announcer: z.string().nullable() }),
  frames: z.array(HandoverFrameSchema),
});

export type HandoverFrame = z.infer<typeof HandoverFrameSchema>;
export type HandoverRecord = z.infer<typeof HandoverRecordSchema>;

export interface SamplerOptions {
  key: string;
  windowMs: number;
}

// Runs in the page, so it uses nothing from this module's scope.
export function installHandoverSampler({ key, windowMs }: SamplerOptions): void {
  const record: {
    isDone: boolean;
    activation: { title: string; announcer: string | null } | null;
    frames: unknown[];
  } = { isDone: false, activation: null, frames: [] };
  Reflect.set(window, key, record);
  // AC68's LD3 bound; sampling runs past it and past the content frame.
  const ONE_SECOND_MS = 1000;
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
  const announcer = (): string | null =>
    document
      .querySelector("next-route-announcer")
      ?.shadowRoot?.querySelector("#__next-route-announcer__")?.textContent ?? null;
  const TABBABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

  document.addEventListener(
    "click",
    (event) => {
      if (record.activation !== null) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
        return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      // The home links are the brand in the header, the homeTitle link in the sidebar nav and in the menu Sheet's nav (#530).
      if (link === null || link.closest("header, nav") === null) return;
      if (new URL(link.href).pathname !== "/") return;
      if ((link.target !== "" && link.target !== "_self") || link.hasAttribute("download")) return;
      const start = performance.now();
      const recorded = document.activeElement;
      const previousMain = document.querySelector("main");
      record.activation = { title: document.title, announcer: announcer() };
      let contentIndex = -1;
      let lateIndex = -1;
      const sample = (): void => {
        const t = performance.now() - start;
        const mains = Array.from(document.querySelectorAll("main"));
        const [main] = mains;
        const isPrevious = mains.length === 1 && main === previousMain;
        let dashboard = null;
        if (mains.length === 1 && main !== undefined && !isPrevious) {
          const skeletons = Array.from(main.querySelectorAll('[data-slot="skeleton"]'));
          dashboard = {
            skeletonIds: skeletons.map(idOf),
            skeletonBoxes: skeletons
              .map((skeleton) => {
                const box = skeleton.getBoundingClientRect();
                return [box.x, box.y, box.width, box.height].map(Math.round).join(",");
              })
              .join(";"),
            areSkeletonsHidden: skeletons.every(
              (skeleton) => skeleton.closest('[aria-hidden="true"]') !== null,
            ),
            h1: main.querySelector("h1")?.textContent ?? null,
            status: main.querySelector("#dashboard-status")?.textContent ?? null,
            tabbable: main.querySelectorAll(TABBABLE).length,
            hasContent: main.querySelector('[aria-labelledby="next-lesson-heading"]') !== null,
          };
        }
        const active = document.activeElement;
        const index =
          record.frames.push({
            t,
            mains: mains.length,
            isPrevious,
            dashboard,
            title: document.title,
            focus: active === recorded ? "recorded" : active === document.body ? "body" : "other",
            isRecordedConnected: recorded?.isConnected ?? false,
            announcer: announcer(),
          }) - 1;
        if (contentIndex === -1 && dashboard?.hasContent === true) contentIndex = index;
        if (lateIndex === -1 && t > ONE_SECOND_MS) lateIndex = index;
        const isPastBoth =
          contentIndex !== -1 && lateIndex !== -1 && index > Math.max(contentIndex, lateIndex);
        if (isPastBoth || t >= windowMs) record.isDone = true;
        else requestAnimationFrame(sample);
      };
      sample();
    },
    true,
  );
}
