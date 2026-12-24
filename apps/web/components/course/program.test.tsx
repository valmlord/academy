import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { courseErrorTitle } from "@/lib/copy";
import type { ProgramGroupView } from "@/lib/course/view";
import { Program } from "./program";

// The dashboard's form of the block, with several courses; the course page's form is in catalog-page.test.tsx.

function courseWithModule(courseId: string, moduleTitle: string): ProgramGroupView {
  return {
    courseId,
    title: `Course ${courseId}`,
    modules: [
      {
        id: "shared",
        title: moduleTitle,
        isProject: false,
        dot: null,
        lessons: [{ id: "lesson", title: "Lesson", quiz: null, practice: null }],
        marker: null,
      },
    ],
  };
}

const TWO_COURSES = [courseWithModule("a", "Alpha"), courseWithModule("b", "Beta")];

const moduleButton = (name: string): HTMLElement => screen.getByRole("button", { name });

/** Radix returns focus from a zero timer after the content unmounts. */
async function afterCloseFocus(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("Program over several courses", () => {
  it("opens the pressed course's module when two courses share a module id (PG1)", () => {
    render(<Program groups={TWO_COURSES} isOneCourse={false} />);

    fireEvent.click(moduleButton("Beta"));

    const dialog = screen.getByRole("dialog", { name: "Beta" });
    expect(within(dialog).getByRole("link", { name: "Lesson" })).toHaveAttribute(
      "href",
      "/courses/b/lessons/lesson",
    );
  });

  it("returns focus to the pressed module button when the dialog closes (PG2)", async () => {
    render(<Program groups={TWO_COURSES} isOneCourse={false} />);
    const button = moduleButton("Beta");
    button.focus();
    fireEvent.click(button);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await afterCloseFocus();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("names a course that cannot be read and says so, with no module button (PG3)", () => {
    const { container } = render(
      <Program
        groups={[{ courseId: "c", title: "Course c", isUnreadable: true }]}
        isOneCourse={false}
      />,
    );

    const heading = screen.getByRole("heading", { level: 3, name: "Course c" });
    expect(heading.nextElementSibling).toHaveTextContent(courseErrorTitle);
    expect(container.querySelectorAll("button[aria-haspopup]")).toHaveLength(0);
  });

  it.each([
    ["Course a", "Alpha"],
    ["Course b", "Beta"],
  ])("lists the modules of %s under its heading, their buttons with no id", (course, module) => {
    render(<Program groups={TWO_COURSES} isOneCourse={false} />);

    const buttons = within(screen.getByRole("list", { name: course })).getAllByRole("button");

    expect(buttons).toEqual([moduleButton(module)]);
    expect(buttons[0]).not.toHaveAttribute("id");
  });
});
