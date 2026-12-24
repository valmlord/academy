import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import {
  idleWarningMessage,
  lessonPassedMark,
  moduleNavigationLabel,
  stepLinkLabels,
  stepTitle,
  theoryPageLinkLabel,
  theoryRowNote,
} from "@/lib/copy";
import type { ModuleView } from "@/lib/course/view";
import { IDLE_WARNING_EVENT } from "@/lib/environment/idle";
import { RailControls, StepRailProvider, TheoryRow } from "./step-rail";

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
    <StepRailProvider courseId="c" module={MODULE} theory={null}>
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
      <StepRailProvider courseId="c" module={MODULE} theory={null}>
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

describe("the rail's theory row", () => {
  const THEORY_PATH = "/courses/c/lessons/b/theory";
  const THEORY = { lessonTitle: "Second", pageHref: THEORY_PATH, text: <p>The text.</p> };

  it("opens the text on the dialog's title, with a link to the theory step, and takes focus back", async () => {
    render(
      <StepRailProvider courseId="c" module={MODULE} theory={THEORY}>
        <TheoryRow />
      </StepRailProvider>,
    );
    const row = screen.getByRole("button", { name: `${stepLinkLabels.theory} ${theoryRowNote}` });

    fireEvent.click(row);

    const title = stepTitle("theory", "Second");
    expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: title })).toHaveFocus();
    expect(screen.getByRole("group", { name: title })).toHaveTextContent("The text.");
    expect(screen.getByRole("link", { name: theoryPageLinkLabel })).toHaveAttribute(
      "href",
      THEORY_PATH,
    );
    await closeByEscape();
    expect(row).toHaveFocus();
  });

  it("shows an idle warning that came before the dialog was opened", () => {
    render(
      <StepRailProvider courseId="c" module={MODULE} theory={THEORY}>
        <TheoryRow />
      </StepRailProvider>,
    );
    act(() => {
      window.dispatchEvent(new CustomEvent(IDLE_WARNING_EVENT, { detail: { minutes: 7 } }));
    });

    fireEvent.click(
      screen.getByRole("button", { name: `${stepLinkLabels.theory} ${theoryRowNote}` }),
    );

    expect(screen.getByText(idleWarningMessage(7))).toBeInTheDocument();
  });
});
