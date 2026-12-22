import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { homeTitle, myCoursesTitle } from "@/lib/copy";
import type { FrameCourse } from "@/lib/course/view";
import { catalogPath, MY_COURSES_PATH } from "@/lib/routes";
import { FrameCoursesProvider } from "./frame-courses";
import { FrameNav } from "./frame-nav";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const FIRST: FrameCourse = { id: "ai-for-developers", name: "AI for developers" };
const COURSES: FrameCourse[] = [FIRST, { id: "unreadable-course", name: "unreadable-course" }];

function renderNav(courses: FrameCourse[] | null, onNavigate?: () => void): void {
  render(
    <FrameCoursesProvider courses={courses}>
      <FrameNav tone="sidebar" onNavigate={onNavigate} />
    </FrameCoursesProvider>,
  );
}

function linkNames(): (string | null)[] {
  return screen.getAllByRole("link").map((link) => link.textContent);
}

function currentLinks(): (string | null)[] {
  return screen
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);
}

beforeEach(() => {
  pathname = "/";
});

describe("FrameNav", () => {
  it("lists the two fixed places, then every course in list order inside the my-courses item", () => {
    renderNav(COURSES);

    expect(linkNames()).toEqual([
      homeTitle,
      myCoursesTitle,
      ...COURSES.map((course) => course.name),
    ]);
    const myCoursesItem = screen.getByRole("link", { name: myCoursesTitle }).closest("li");
    if (myCoursesItem === null) throw new Error("the my-courses link sits in no list item");
    expect(
      within(myCoursesItem)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([MY_COURSES_PATH, ...COURSES.map((course) => catalogPath(course.id))]);
  });

  it("shows only the two fixed places when the course root cannot be read", () => {
    renderNav(null);

    expect(linkNames()).toEqual([homeTitle, myCoursesTitle]);
    expect(screen.getAllByRole("list")).toHaveLength(1);
  });

  it("shows only the two fixed places outside a provider", () => {
    render(<FrameNav tone="sheet" />);

    expect(linkNames()).toEqual([homeTitle, myCoursesTitle]);
  });

  it.each([
    ["/", homeTitle],
    [MY_COURSES_PATH, myCoursesTitle],
    [catalogPath(FIRST.id), FIRST.name],
  ])("marks exactly the place of %s current", (path, name) => {
    pathname = path;

    renderNav(COURSES);

    expect(currentLinks()).toEqual([name]);
  });

  it.each([
    ["a lesson of a listed course", `${catalogPath(FIRST.id)}/lessons/x`],
    ["the account page", "/account"],
    ["an unlisted course", catalogPath("unknown")],
    ["an unmatched path", "/zzz"],
  ])("marks nothing current on %s", (_label, path) => {
    pathname = path;

    renderNav(COURSES);

    expect(currentLinks()).toEqual([]);
  });

  it("calls onNavigate when a link is pressed", () => {
    const onNavigate = vi.fn();
    renderNav(COURSES, onNavigate);

    fireEvent.click(screen.getByRole("link", { name: FIRST.name }));

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
