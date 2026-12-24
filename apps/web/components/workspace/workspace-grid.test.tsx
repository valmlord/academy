import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LessonLayout } from "@/components/lesson/lesson-layout";
import { bottomPanelToggleLabel, filesToggleLabel, regionKeysLabel } from "@/lib/copy";
import { FakeMatchMedia } from "@/test/dom-stubs";
import { BOTTOM_PANEL_CHOICE, FILES_CHOICE } from "./stored-choice";
import { WorkspaceGrid } from "./workspace-grid";

let width: FakeMatchMedia;

beforeEach(() => {
  width = new FakeMatchMedia(false);
  vi.stubGlobal("matchMedia", width.matchMedia);
  // jsdom keeps localStorage across the tests of a file.
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderGrid(environment: ReactElement | null = <p>environment</p>): void {
  render(
    <LessonLayout>
      <WorkspaceGrid lesson={<p>lesson</p>} environment={environment} />
    </LessonLayout>,
  );
}

function workspace(): HTMLElement {
  const element = document.querySelector<HTMLElement>(".workspace");
  if (element === null) throw new Error("no workspace");
  return element;
}

function tool(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

describe("WorkspaceGrid", () => {
  it("opens with the panels as the browser remembers them", () => {
    localStorage.setItem(FILES_CHOICE.key, "hidden");
    localStorage.setItem(BOTTOM_PANEL_CHOICE.key, "hidden");

    renderGrid();

    expect(workspace()).toHaveAttribute("data-files", "hidden");
    expect(workspace()).toHaveAttribute("data-env", "hidden");
    expect(tool(filesToggleLabel)).toHaveAttribute("aria-pressed", "false");
    expect(tool(bottomPanelToggleLabel)).toHaveAttribute("aria-pressed", "false");
  });

  it("shows both panels for a stored value it does not know", () => {
    localStorage.setItem(FILES_CHOICE.key, "collapsed");
    localStorage.setItem(BOTTOM_PANEL_CHOICE.key, "");

    renderGrid();

    expect(workspace()).toHaveAttribute("data-files", "shown");
    expect(workspace()).toHaveAttribute("data-env", "shown");
  });

  it("hides each panel with its tool and remembers it", () => {
    renderGrid();

    fireEvent.click(tool(filesToggleLabel));

    expect(workspace()).toHaveAttribute("data-files", "hidden");
    expect(workspace()).toHaveAttribute("data-env", "shown");
    expect(localStorage.getItem(FILES_CHOICE.key)).toBe("hidden");
    fireEvent.click(tool(bottomPanelToggleLabel));
    expect(workspace()).toHaveAttribute("data-env", "hidden");
    expect(localStorage.getItem(BOTTOM_PANEL_CHOICE.key)).toBe("hidden");
  });

  it("a width change keeps the environment mounted and moves the strip to the other end", () => {
    const onMount = vi.fn();
    function Environment(): null {
      useEffect(onMount, []);
      return null;
    }
    renderGrid(<Environment />);
    expect(workspace().lastElementChild).toHaveAttribute("role", "toolbar");

    act(() => width.setMatches(true));

    expect(workspace().firstElementChild).toHaveAttribute("role", "toolbar");
    act(() => width.setMatches(false));
    expect(workspace().lastElementChild).toHaveAttribute("role", "toolbar");
    expect(onMount).toHaveBeenCalledOnce();
  });

  it("a width change keeps focus on the tool that had it", () => {
    renderGrid();
    tool(regionKeysLabel).focus();

    act(() => width.setMatches(true));

    expect(tool(regionKeysLabel)).toHaveFocus();
  });

  it("gives a step without a workspace no files, no splitter and no tool for them", () => {
    renderGrid(null);

    expect(screen.queryByRole("separator")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
    expect(
      screen.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
    ).toEqual([regionKeysLabel]);
  });
});
