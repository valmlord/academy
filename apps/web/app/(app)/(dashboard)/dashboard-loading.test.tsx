import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { homeTitle } from "@/lib/copy";
import DashboardLoading from "./loading";

// The dashboard's loading state (AC68) as loading.tsx renders it: no data and no session, so no mocks.

const SKELETON = '[data-slot="skeleton"]';

function renderLoading(): HTMLElement {
  render(<DashboardLoading />);
  return screen.getByRole("main");
}

describe("dashboard loading state", () => {
  it("renders main and the h1 with the empty status container right after it (AC66, AC73, ES6)", () => {
    const main = renderLoading();

    expect(main.id).toBe("main");
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(main).toHaveAttribute("data-region");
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

  it("hides the seven loading Skeletons, three in a Card, in one aria-hidden stack (AC68)", () => {
    const main = renderLoading();

    const hidden = main.querySelectorAll('[aria-hidden="true"]');
    expect(hidden).toHaveLength(1);
    const [stack] = hidden;
    expect(stack?.querySelectorAll(SKELETON)).toHaveLength(7);
    expect(main.querySelectorAll(SKELETON)).toHaveLength(7);
    expect(stack?.firstElementChild).toHaveAttribute("data-slot", "card");
    expect(main.querySelectorAll(`[data-slot="card"] ${SKELETON}`)).toHaveLength(3);
  });

  it("has no Tab stop and no live region but the status container (AC66, AC73)", () => {
    const main = renderLoading();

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

  it("pulses every Skeleton at the design's 1.6 s and stops it under reduced motion (design/system README, Motion)", () => {
    const skeletons = Array.from(renderLoading().querySelectorAll(SKELETON));
    expect(skeletons.length).toBeGreaterThanOrEqual(1);

    for (const skeleton of skeletons) {
      // jsdom computes no animation; the class-to-CSS mapping was measured with Tailwind 4.3.3 (#270 F9).
      expect(skeleton).toHaveClass("animate-[pulse_1.6s_ease-in-out_infinite]");
      expect(skeleton).toHaveClass("motion-reduce:animate-none");
    }
  });
});
