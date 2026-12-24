import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { type CheckRun, CheckRunContext } from "@/components/check-bar/check-run-context";
import { LessonLayoutContext } from "@/components/lesson/lesson-layout-context";
import { RegionCycle } from "@/components/region-cycle";
import {
  bottomPanelToggleLabel,
  filesHeading,
  filesToggleLabel,
  regionKeysLabel,
  runChecksLabel,
  startEnvironmentFirstReason,
} from "@/lib/copy";
import { checkRunValue, lessonLayoutValue, Strip } from "@/test/practice-workspace";

function renderStrip(strip: ReactElement, run: CheckRun = checkRunValue()): void {
  render(
    <LessonLayoutContext value={lessonLayoutValue()}>
      <CheckRunContext value={run}>{strip}</CheckRunContext>
    </LessonLayoutContext>,
  );
}

function tool(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

describe("ToolStrip", () => {
  it("a disabled run button keeps its reason and its press does nothing", () => {
    const runChecks = vi.fn();
    renderStrip(
      <Strip />,
      checkRunValue({ display: { runChecksReason: startEnvironmentFirstReason }, runChecks }),
    );

    fireEvent.click(tool(runChecksLabel));

    expect(tool(runChecksLabel)).toHaveAttribute("aria-disabled", "true");
    expect(tool(runChecksLabel)).toHaveAccessibleDescription(startEnvironmentFirstReason);
    expect(runChecks).not.toHaveBeenCalled();
  });

  it("the arrows along the strip move between the tools and stop at its first one", async () => {
    renderStrip(<Strip />);
    const run = tool(runChecksLabel);
    run.focus();

    fireEvent.keyDown(run, { key: "ArrowDown" });
    // Radix moves focus in a timeout.
    await vi.waitFor(() => expect(tool(filesToggleLabel)).toHaveFocus());
    fireEvent.keyDown(tool(filesToggleLabel), { key: "ArrowUp" });
    await vi.waitFor(() => expect(run).toHaveFocus());
    fireEvent.keyDown(run, { key: "ArrowUp" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(run).toHaveFocus();
  });

  it("F6 leaves the open keys panel", async () => {
    renderStrip(
      <>
        <section data-region>
          <button type="button">next region</button>
        </section>
        <Strip />
        <RegionCycle />
      </>,
    );
    fireEvent.click(tool(regionKeysLabel));
    const panel = screen.getByRole("group", { name: regionKeysLabel });
    await vi.waitFor(() => expect(panel).toHaveFocus());

    fireEvent.keyDown(panel, { key: "F6" });

    expect(screen.getByRole("button", { name: "next region" })).toHaveFocus();
  });

  it("the files tool opens the files in a Sheet where they have no place beside the lesson", () => {
    renderStrip(<Strip isNarrow />);
    expect(tool(filesToggleLabel)).not.toHaveAttribute("aria-pressed");

    fireEvent.click(tool(filesToggleLabel));

    expect(screen.getByRole("dialog", { name: filesHeading })).toBeInTheDocument();
  });

  it("the bottom panel tool asks for the other state of the panel", () => {
    const chooseBottomPanelShown = vi.fn();
    render(
      <LessonLayoutContext value={lessonLayoutValue({ chooseBottomPanelShown })}>
        <Strip />
      </LessonLayoutContext>,
    );

    fireEvent.click(tool(bottomPanelToggleLabel));

    expect(chooseBottomPanelShown).toHaveBeenCalledExactlyOnceWith(false);
  });
});
