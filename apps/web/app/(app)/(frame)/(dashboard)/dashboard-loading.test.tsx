import { existsSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DashboardMain } from "@/components/dashboard/frame";
import { homeTitle } from "@/lib/copy";
import type { SessionData } from "@/lib/session-reader";
import { holdServerTree } from "@/test/server-tree";
import DashboardPage from "./page";

// The dashboard's loading state (#334 AC68) as the page renders it while its data part is held: the page's shell and
// Suspense fallback.

const SKELETON = '[data-slot="skeleton"]';

const SESSION: SessionData = {
  user: { id: "user-1", email: "learner@example.com", name: "Learner" },
  session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
};

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock(
  "@/lib/progress/server",
  async () => (await import("@/test/progress-server-fake")).progressServerFake,
);
vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => SESSION),
  getSession: vi.fn(async () => SESSION),
}));

async function renderLoading(): Promise<HTMLElement> {
  render(<DashboardMain>{holdServerTree(await DashboardPage()).tree}</DashboardMain>);
  return screen.getByRole("main");
}

describe("dashboard loading state", () => {
  it("renders the h1 with the empty status container right after it (#334 AC73, ES6)", async () => {
    const main = await renderLoading();

    const h1 = main.querySelector("h1");
    expect(h1?.textContent).toBe(homeTitle);
    const status = h1?.nextElementSibling;
    expect(status?.id).toBe("dashboard-status");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveClass("sr-only");
    expect(status).not.toHaveAttribute("tabindex");
    expect(status?.textContent).toBe("");
  });

  it("titles the document while the data part is held (#426)", async () => {
    await renderLoading();

    expect(document.title).toBe(homeTitle);
  });

  it("hides the seven loading Skeletons, three and two in the two cards, in one aria-hidden stack (#334 AC68)", async () => {
    const main = await renderLoading();

    const hidden = main.querySelectorAll('[aria-hidden="true"]');
    expect(hidden).toHaveLength(1);
    const [stack] = hidden;
    expect(stack?.querySelectorAll(SKELETON)).toHaveLength(7);
    expect(main.querySelectorAll(SKELETON)).toHaveLength(7);
    const cards = Array.from(main.querySelectorAll('[data-slot="lead-card"]'));
    expect(cards.map((card) => card.querySelectorAll(SKELETON).length)).toEqual([3, 2]);
  });

  it("has no Tab stop and no live region but the status container (#334 AC66, #334 AC73)", async () => {
    const main = await renderLoading();

    expect(
      main.querySelectorAll(
        'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).toHaveLength(0);
    expect(
      Array.from(
        main.querySelectorAll('[aria-live], [role="status"], [role="alert"]'),
        (element) => element.id,
      ),
    ).toEqual(["dashboard-status"]);
  });

  it("pulses every Skeleton at the design's 1.6 s and stops it under reduced motion (design/system README, Motion)", async () => {
    const skeletons = Array.from((await renderLoading()).querySelectorAll(SKELETON));
    expect(skeletons.length).toBeGreaterThanOrEqual(1);

    for (const skeleton of skeletons) {
      // jsdom computes no animation; the class-to-CSS mapping was measured with Tailwind 4.3.3 (#270 F9).
      expect(skeleton).toHaveClass("animate-[pulse_1.6s_ease-in-out_infinite]");
      expect(skeleton).toHaveClass("motion-reduce:animate-none");
    }
  });

  it("has no route loading.tsx, so one Suspense boundary serves every navigation (LD4, #334)", () => {
    expect(existsSync(path.join(import.meta.dirname, "loading.tsx"))).toBe(false);
  });
});
