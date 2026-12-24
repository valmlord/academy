import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactElement, useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { closeLabel, lessonsCaption } from "@/lib/copy";
import type { ModuleView } from "@/lib/course/view";
import { ModuleDialog } from "./module-dialog";

const MODULE: ModuleView = {
  id: "basics",
  title: "Basics",
  isProject: false,
  dot: "half",
  lessons: [
    { id: "a", title: "First", quiz: "passed", practice: "closed" },
    { id: "b", title: "Second", quiz: "closed", practice: "passed" },
    { id: "c", title: "Third", quiz: "open", practice: null },
  ],
  marker: { kind: "next", lessonId: "b" },
};

function Host({ module }: { module: ModuleView }): ReactElement {
  const [isOpen, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <h1 tabIndex={-1}>arrived</h1>
      <ModuleDialog
        courseId="course"
        module={module}
        isOpen={isOpen}
        onClose={() => setOpen(false)}
        returnFocus={() => triggerRef.current?.focus()}
      />
    </>
  );
}

const trigger = (): HTMLElement => screen.getByRole("button", { name: "open" });

function openDialog(module: ModuleView = MODULE): HTMLElement {
  render(<Host module={module} />);
  trigger().focus();
  fireEvent.click(trigger());
  return screen.getByRole("dialog");
}

/** Radix returns focus from a zero timer after the content unmounts. */
async function afterCloseFocus(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const cellTexts = (row: HTMLElement): (string | null)[] =>
  Array.from(row.children, (cell) => cell.textContent);

// A pressed link closing the dialog is checked in e2e/catalog.spec.ts: without the app router, next/link calls no
// onNavigate.
describe("ModuleDialog", () => {
  it("holds its close button between the title and the table (A764-4)", () => {
    const dialog = openDialog();

    expect(
      Array.from(dialog.querySelectorAll("h2, button, table"), (element) => element.tagName),
    ).toEqual(["H2", "BUTTON", "TABLE"]);
  });

  it("lists the lessons by position with one link per step and an empty cell for a missing step", () => {
    const dialog = openDialog();

    const table = within(dialog).getByRole("table", { name: lessonsCaption });
    expect(within(table).getAllByRole("row").map(cellTexts)).toEqual([
      ["#", "Название", "Квиз", "Практика"],
      ["1", "First", "Квиз, пройден", "Практика, не пройдена"],
      ["2", "Second. Следующий урок", "Квиз, не пройден", "Практика, пройдена"],
      ["3", "Third", "Квиз", ""],
    ]);
    expect(
      within(dialog)
        .getAllByRole("link")
        .slice(0, 3)
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/courses/course/lessons/a",
      "/courses/course/lessons/a/quiz",
      "/courses/course/lessons/a/practice",
    ]);
    expect(
      Array.from(dialog.querySelectorAll("[data-dot]"), (dot) => dot.getAttribute("data-dot")),
    ).toEqual(["full", "crossed", "crossed", "full", "empty"]);
  });

  it.each([
    ["on the marked lesson", MODULE.marker, "Second. Следующий урок"],
    ["on the first lesson when none is marked", null, "First"],
  ])("opens with focus %s", (_label, marker, name) => {
    openDialog({ ...MODULE, marker });

    expect(document.activeElement).toBe(screen.getByRole("link", { name }));
  });

  it("marks the lesson of the page shown as current, without the next-lesson words", () => {
    openDialog({ ...MODULE, marker: { kind: "current", lessonId: "b" } });

    expect(screen.getByRole("link", { name: "Second" })).toHaveAttribute("aria-current", "true");
  });

  it.each([
    ["full", "Basics, пройден"],
    ["half", "Basics"],
  ] as const)("names a module whose dot is %s as %s", (dot, name) => {
    openDialog({ ...MODULE, dot });

    expect(screen.getByRole("dialog", { name })).toBeInTheDocument();
  });

  it.each([
    ["Escape", (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: "Escape" })],
    ["Закрыть", () => fireEvent.click(screen.getByRole("button", { name: closeLabel }))],
  ])("returns focus to the control that opened it on %s", async (_label, close) => {
    const dialog = openDialog();

    close(dialog);
    await afterCloseFocus();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("leaves focus on an element that took it between the close and the return", async () => {
    const dialog = openDialog();

    fireEvent.keyDown(dialog, { key: "Escape" });
    screen.getByRole("heading", { name: "arrived" }).focus();
    await afterCloseFocus();

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "arrived" }));
  });
});
