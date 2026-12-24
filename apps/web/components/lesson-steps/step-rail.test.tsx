import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { lessonPassedMark, moduleNavigationLabel, stepLinkLabels } from "@/lib/copy";
import type { ModuleView } from "@/lib/course/view";
import { RailControls, StepRailProvider } from "./step-rail";

const MODULE: ModuleView = {
  id: "basics",
  title: "Basics",
  isProject: false,
  dot: "half",
  lessons: [
    { id: "a", title: "First", quiz: "passed", practice: null },
    { id: "b", title: "Second", quiz: "open", practice: "open" },
  ],
  marker: { kind: "current", lessonId: "b" },
};

function controls(isLessonPassed = false): ReactElement {
  return (
    <RailControls
      next={{ kind: "course", href: "/courses/c" }}
      step="quiz"
      progress={{ passed: 0, total: 2 }}
      isLessonPassed={isLessonPassed}
    />
  );
}

/** The two places of a step page; the styles stand in for the classes jsdom does not apply. */
function page(display: { header: string; rail: string }): ReactElement {
  return (
    <StepRailProvider courseId="c" module={MODULE}>
      <main id="main" tabIndex={-1}>
        <div data-testid="header" style={{ display: display.header }}>
          {controls()}
        </div>
      </main>
      <nav data-testid="rail" style={{ display: display.rail }}>
        {controls()}
      </nav>
    </StepRailProvider>
  );
}

function triggerIn(place: "header" | "rail"): HTMLElement {
  const trigger = screen.getByTestId(place).querySelector<HTMLElement>("[data-rail-trigger]");
  if (trigger === null) throw new Error(`no module row in the ${place}`);
  return trigger;
}

async function closeByEscape(): Promise<void> {
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  // Radix returns focus from a zero timer after the content unmounts.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("the rail's module row", () => {
  it("opens the dialog on this lesson and returns focus to the row drawn at the close", async () => {
    const step = render(page({ header: "block", rail: "none" }));
    fireEvent.click(triggerIn("header"));
    expect(screen.getByRole("link", { name: "Second" })).toHaveFocus();

    step.rerender(page({ header: "none", rail: "block" }));
    await closeByEscape();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(triggerIn("rail")).toHaveFocus();
  });

  it("returns focus to main when no copy of the row is drawn", async () => {
    const step = render(page({ header: "block", rail: "none" }));
    fireEvent.click(triggerIn("header"));

    step.rerender(page({ header: "none", rail: "none" }));
    await closeByEscape();

    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("says that the lesson is passed after the step's name", () => {
    render(
      <StepRailProvider courseId="c" module={MODULE}>
        {controls(true)}
      </StepRailProvider>,
    );

    expect(
      screen.getByRole("button", {
        name: `${moduleNavigationLabel} ${stepLinkLabels.quiz}${lessonPassedMark}`,
      }),
    ).toBeInTheDocument();
  });
});
