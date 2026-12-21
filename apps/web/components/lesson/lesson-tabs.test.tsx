import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { checksHeading, checksTabLabel, taskTabLabel, theoryTabLabel } from "@/lib/copy";
import type { LessonTab } from "./lesson-panels";
import { LessonTabs } from "./lesson-tabs";

const LESSON_URL = "/courses/c/lessons/l?ref=dash#sec-2";

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

function renderTabs(initialTab: LessonTab, hasChecksTab = false): void {
  render(
    <LessonTabs
      initialTab={initialTab}
      hasChecksTab={hasChecksTab}
      quiz={null}
      hasEnvironment={false}
      theory={<p>theory text</p>}
      task={<p>task text</p>}
    />,
  );
}

function tabNames(): (string | null)[] {
  return screen.getAllByRole("tab").map((tab) => tab.textContent);
}

describe("LessonTabs", () => {
  it("opens the tab named by the initial prop", () => {
    renderTabs("task");

    expect(screen.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("task text");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("id", "panel-task");
  });

  it("writes ?tab=task with replaceState, keeping the other parameters and the hash", () => {
    window.history.replaceState(null, "", LESSON_URL);
    const lengthBefore = window.history.length;
    renderTabs("theory");

    fireEvent.mouseDown(screen.getByRole("tab", { name: taskTabLabel }), { button: 0 });

    expect(screen.getByRole("tabpanel")).toHaveTextContent("task text");
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l?ref=dash&tab=task#sec-2",
    );
    expect(window.history.length, "history length after a tab selection").toBe(lengthBefore);
  });

  it("moves the selection with the arrow keys", async () => {
    renderTabs("theory");
    const theory = screen.getByRole("tab", { name: theoryTabLabel });
    theory.focus();

    fireEvent.keyDown(theory, { key: "ArrowRight" });

    // Radix moves focus in a timeout; the focus then selects the tab (automatic activation).
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    expect(window.location.search).toBe("?tab=task");
  });

  it("LT-4 lists only the text tabs on a lesson without the checks tab (AC2, AC103)", () => {
    renderTabs("theory");

    expect(tabNames()).toEqual([theoryTabLabel, taskTabLabel]);
  });

  it("LT-5 puts the checks tab last, and selecting it writes ?tab=checks (AC17)", () => {
    window.history.replaceState(null, "", LESSON_URL);
    renderTabs("theory", true);
    expect(tabNames()).toEqual([theoryTabLabel, taskTabLabel, checksTabLabel]);

    fireEvent.mouseDown(screen.getByRole("tab", { name: checksTabLabel }), { button: 0 });

    expect(screen.getByRole("tabpanel")).toHaveAttribute("id", "panel-checks");
    expect(screen.getByRole("heading", { level: 2, name: checksHeading })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l?ref=dash&tab=checks#sec-2",
    );
  });
});
