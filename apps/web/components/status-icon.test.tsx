import { render } from "@testing-library/react";
import { ClockIcon, ContrastIcon, LoaderCircleIcon, LockIcon } from "lucide-react";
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
  partial: "partial",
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
    { kind: "partial", lucideName: "Contrast", lucideIcon: <ContrastIcon /> },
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

  it("SI-4 draws chosen as a ring that fills the box and a solid dot of 0.4 of it", () => {
    const svg = renderSvg(<StatusIcon kind="chosen" />);
    const [ring, dot, ...rest] = Array.from(svg.querySelectorAll("circle"));

    // proto.css at size-5: a 20px box, a 2px ring inside it, an 8px dot. jsdom paints nothing, so
    // the geometry and the paint attributes stand for the pixels.
    expect(rest).toEqual([]);
    expect(svg).toHaveClass("size-5", "text-foreground");
    expect(svg).toHaveAttribute("viewBox", "0 0 20 20");
    expect(svg).toHaveAttribute("fill", "none");
    expect(svg).toHaveAttribute("stroke", "currentColor");
    expect(svg).toHaveAttribute("stroke-width", "2");
    expect(ring).toHaveAttribute("r", "9");
    expect(ring).not.toHaveAttribute("fill");
    expect(dot).toHaveAttribute("r", "4");
    expect(dot).toHaveAttribute("fill", "currentColor");
    expect(dot).toHaveAttribute("stroke", "none");
    for (const circle of [ring, dot]) {
      expect(circle).toHaveAttribute("cx", "10");
      expect(circle).toHaveAttribute("cy", "10");
      expect(circle).not.toHaveAttribute("class");
    }
  });

  it("SI-5 draws chosen in the system text colour under forced colours", () => {
    const svg = renderSvg(<StatusIcon kind="chosen" />);

    // jsdom has no forced colours, so the class stands for the colour.
    expect(svg).toHaveClass("forced-colors:text-[CanvasText]");
  });
});
