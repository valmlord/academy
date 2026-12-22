import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  moduleProgressLabel,
  moduleUncountedLessonsNote,
  noCountedLessonsInCourseMessage,
  noPassedLessonsMessage,
  noReadyLessonsMessage,
  passedLessonsLine,
  progressUnavailableTitle,
  progressValueText,
} from "@/lib/copy";
import type { CourseLineView, ModuleLineView } from "@/lib/course/view";
import { CourseLine } from "./course-line";
import { ModuleLine } from "./module-line";

afterEach(cleanup);

const LINE_ID = "course-line";

describe("CourseLine", () => {
  it.each<[number, string]>([
    [0, noPassedLessonsMessage],
    [2, passedLessonsLine(2, 5)],
  ])("names the only progressbar by its line when %i of 5 lessons are passed", (passed, text) => {
    render(<CourseLine id={LINE_ID} line={{ kind: "count", passed, total: 5 }} />);

    const bar = screen.getByRole("progressbar");

    expect(bar).toHaveAccessibleName(text);
    expect(bar).toHaveAttribute("aria-valuetext", progressValueText(passed, 5));
    expect(bar).toHaveAttribute("aria-valuenow", String(passed));
    expect(bar).toHaveAttribute("aria-valuemax", "5");
  });

  it.each<[CourseLineView, string]>([
    [{ kind: "no-counted" }, noCountedLessonsInCourseMessage],
    [{ kind: "no-visible" }, noReadyLessonsMessage],
    [{ kind: "progress-unavailable" }, progressUnavailableTitle],
  ])("shows the %o form as one line with no progressbar", (line, text) => {
    const { container } = render(<CourseLine id={LINE_ID} line={line} />);

    expect(container).toHaveTextContent(text, { normalizeWhitespace: true });
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("ModuleLine", () => {
  it.each<[ModuleLineView, string[]]>([
    [{ kind: "count", passed: 1, total: 3, uncounted: 0 }, [moduleProgressLabel(1, 3)]],
    [
      { kind: "count", passed: 0, total: 2, uncounted: 2 },
      [moduleProgressLabel(0, 2), moduleUncountedLessonsNote(2)],
    ],
    [{ kind: "uncounted", uncounted: 1 }, [moduleUncountedLessonsNote(1)]],
  ])("shows the lines of %o and exposes no progressbar", (line, texts) => {
    const { container } = render(<ModuleLine line={line} />);

    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual(texts);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
