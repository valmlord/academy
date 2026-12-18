import { render } from "@testing-library/react";
import { CircleDotIcon, ClockIcon, LoaderCircleIcon, LockIcon } from "lucide-react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { StatusIcon, type StatusIconKind } from "./status-icon";

// SI (#424): the shapes are compared by the svg's `innerHTML`, which holds the drawn paths but
// neither the kind's classes nor `data-status`, so two kinds with one lucide icon are equal here.

// A mapped type, so a kind added to the component and not here fails typecheck.
const KIND_BY_NAME: { readonly [Kind in StatusIconKind]: Kind } = {
  success: "success",
  destructive: "destructive",
  warning: "warning",
  muted: "muted",
  info: "info",
  queued: "queued",
  running: "running",
  closed: "closed",
  chosen: "chosen",
};
const KINDS: readonly StatusIconKind[] = Object.values(KIND_BY_NAME);

function renderSvg(icon: ReactElement): SVGSVGElement {
  const svg = render(icon).container.querySelector("svg");
  if (svg === null) throw new Error("the icon rendered no svg");
  return svg;
}

describe("StatusIcon", () => {
  it("SI-1 draws every kind with a shape of its own", () => {
    const shapes = KINDS.map((kind) => renderSvg(<StatusIcon kind={kind} />).innerHTML);

    expect(shapes).not.toContain("");
    expect(new Set(shapes).size).toBe(KINDS.length);
  });

  it.each<{ kind: StatusIconKind; lucideName: string; lucideIcon: ReactElement }>([
    { kind: "queued", lucideName: "Clock", lucideIcon: <ClockIcon /> },
    { kind: "running", lucideName: "LoaderCircle", lucideIcon: <LoaderCircleIcon /> },
    { kind: "closed", lucideName: "Lock", lucideIcon: <LockIcon /> },
    { kind: "chosen", lucideName: "CircleDot", lucideIcon: <CircleDotIcon /> },
  ])("SI-2 draws $kind as the lucide $lucideName", ({ kind, lucideIcon }) => {
    const expectedShape = renderSvg(lucideIcon).innerHTML;

    const shape = renderSvg(<StatusIcon kind={kind} />).innerHTML;

    expect(shape).toBe(expectedShape);
  });

  it("SI-3 spins only the running icon, and stops it under reduced motion", () => {
    for (const kind of KINDS) {
      const isRunning = kind === "running";

      // Whole tokens: `motion-reduce:animate-none` also contains `animate-`. jsdom applies no CSS,
      // so the classes stand for the motion.
      const tokens = Array.from(renderSvg(<StatusIcon kind={kind} />).classList);

      const spinTokens = tokens.filter((token) => token.startsWith("animate-"));
      expect(spinTokens, `${kind}: spin classes`).toHaveLength(isRunning ? 1 : 0);
      expect(
        tokens.includes("motion-reduce:animate-none"),
        `${kind}: stops under reduced motion`,
      ).toBe(isRunning);
    }
  });

  it("SI-4 draws chosen in foreground with the dot widened to proto's, and only the dot", () => {
    const svg = renderSvg(<StatusIcon kind="chosen" />);
    const [dot, ring] = Array.from(svg.querySelectorAll("circle"));

    // jsdom applies no CSS, so the class stands for the stroke; the radii tell the dot from the ring.
    expect(svg).toHaveClass("text-foreground", "[&>circle:first-child]:[stroke-width:7]");
    expect(dot).toHaveAttribute("r", "1");
    expect(ring).toHaveAttribute("r", "10");
  });
});
