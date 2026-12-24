import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allCoursesLabel, homeTitle, learningTitle, myCoursesTitle } from "@/lib/copy";
import type { FrameCourse } from "@/lib/course/view";
import { catalogPath, lessonStepPath, MY_COURSES_PATH } from "@/lib/routes";
import { FrameCoursesProvider } from "./frame-courses";
import { FrameNav, type FrameNavTone } from "./frame-nav";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const FIRST: FrameCourse = { id: "ai-for-developers", name: "AI for developers" };
const COURSES: FrameCourse[] = [FIRST, { id: "unreadable-course", name: "unreadable-course" }];

function renderNav(
  tone: FrameNavTone,
  courses: FrameCourse[] | null,
  onNavigate?: () => void,
): void {
  render(
    <FrameCoursesProvider courses={courses}>
      <FrameNav tone={tone} onNavigate={onNavigate} />
    </FrameCoursesProvider>,
  );
}

function linkNames(): (string | null)[] {
  return screen.getAllByRole("link").map((link) => link.textContent);
}

function currentLinks(): (string | null)[][] {
  return screen
    .getAllByRole("link")
    .filter((link) => link.hasAttribute("aria-current"))
    .map((link) => [link.textContent, link.getAttribute("aria-current")]);
}

beforeEach(() => {
  pathname = "/";
});

describe("FrameNav in the sidebar", () => {
  it("lists the two fixed places and no course", () => {
    renderNav("sidebar", COURSES);

    expect(linkNames()).toEqual([homeTitle, myCoursesTitle]);
    expect(screen.getAllByRole("list")).toHaveLength(1);
  });

  it.each([
    ["/", homeTitle],
    [MY_COURSES_PATH, myCoursesTitle],
  ])("marks exactly the place of %s current", (path, name) => {
    pathname = path;

    renderNav("sidebar", COURSES);

    expect(currentLinks()).toEqual([[name, "page"]]);
  });

  it.each([
    ["a course page", catalogPath(FIRST.id)],
    ["the account page", "/account"],
    ["an unmatched path", "/zzz"],
  ])("marks nothing current on %s", (_label, path) => {
    pathname = path;

    renderNav("sidebar", COURSES);

    expect(currentLinks()).toEqual([]);
  });
});

describe("FrameNav in the Sheet", () => {
  it("lists the dashboard link, the courses under their label, then the sidebar's places after a separator", () => {
    renderNav("sheet", COURSES);

    expect(linkNames()).toEqual([
      learningTitle,
      ...COURSES.map((course) => course.name),
      homeTitle,
      myCoursesTitle,
    ]);
    expect(
      within(screen.getByRole("list", { name: allCoursesLabel }))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(COURSES.map((course) => catalogPath(course.id)));
    expect(screen.getAllByRole("separator")).toHaveLength(1);
  });

  it("shows no courses label when the course root cannot be read", () => {
    renderNav("sheet", null);

    expect(linkNames()).toEqual([learningTitle, homeTitle, myCoursesTitle]);
    expect(screen.queryByText(allCoursesLabel)).toBeNull();
  });

  it("shows no course outside a provider", () => {
    render(<FrameNav tone="sheet" />);

    expect(linkNames()).toEqual([learningTitle, homeTitle, myCoursesTitle]);
  });

  it.each([
    ["its course page", catalogPath(FIRST.id)],
    ["its lesson step", lessonStepPath(FIRST.id, "x", "quiz")],
  ])("marks only the course of %s, with a check icon", (_label, path) => {
    pathname = path;

    renderNav("sheet", COURSES);

    expect(currentLinks()).toEqual([[FIRST.name, "true"]]);
    expect(screen.getByRole("link", { name: FIRST.name }).querySelector("svg")).not.toBeNull();
  });

  it("marks the home place current on /, not the dashboard link", () => {
    renderNav("sheet", COURSES);

    expect(currentLinks()).toEqual([[homeTitle, "page"]]);
  });

  it("calls onNavigate when a link is pressed", () => {
    const onNavigate = vi.fn();
    renderNav("sheet", COURSES, onNavigate);

    fireEvent.click(screen.getByRole("link", { name: FIRST.name }));

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
