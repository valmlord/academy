import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allCoursesLabel, myCoursesTitle } from "@/lib/copy";
import type { FrameCourse } from "@/lib/course/view";
import { catalogPath, lessonPath, lessonStepPath, MY_COURSES_PATH } from "@/lib/routes";
import { CoursesMenu } from "./courses-menu";
import { FrameCoursesProvider } from "./frame-courses";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const FIRST: FrameCourse = { id: "ai-for-developers", name: "AI for developers" };
const SECOND: FrameCourse = { id: "unreadable-course", name: "unreadable-course" };

async function openMenu(courses: FrameCourse[] | null): Promise<HTMLElement> {
  render(
    <FrameCoursesProvider courses={courses}>
      <CoursesMenu />
    </FrameCoursesProvider>,
  );
  await act(async () => {
    fireEvent.keyDown(screen.getByRole("button", { name: allCoursesLabel }), { key: "Enter" });
  });
  return screen.getByRole("menu", { name: allCoursesLabel });
}

function itemsOf(menu: HTMLElement): (string | null)[][] {
  return within(menu)
    .getAllByRole("menuitem")
    .map((item) => [item.textContent, item.getAttribute("href")]);
}

beforeEach(() => {
  pathname = "/";
});

describe("CoursesMenu", () => {
  it("links every course in list order, then my courses after a separator", async () => {
    const menu = await openMenu([FIRST, SECOND]);

    expect(itemsOf(menu)).toEqual([
      [FIRST.name, catalogPath(FIRST.id)],
      [SECOND.name, catalogPath(SECOND.id)],
      [myCoursesTitle, MY_COURSES_PATH],
    ]);
    expect(within(menu).getAllByRole("separator")).toHaveLength(1);
  });

  it("holds my courses only when the course root cannot be read", async () => {
    const menu = await openMenu(null);

    expect(itemsOf(menu)).toEqual([[myCoursesTitle, MY_COURSES_PATH]]);
    expect(within(menu).queryByRole("separator")).toBeNull();
  });

  it.each([
    ["its course page", catalogPath(SECOND.id)],
    ["a bare lesson URL", lessonPath(SECOND.id, "x")],
    ["a practice step", lessonStepPath(SECOND.id, "x", "practice")],
  ])("marks only the course of %s current, with a check icon", async (_place, path) => {
    pathname = path;

    const menu = await openMenu([FIRST, SECOND]);

    const marked = within(menu)
      .getAllByRole("menuitem")
      .filter((item) => item.hasAttribute("aria-current") || item.querySelector("svg") !== null);
    expect(marked.map((item) => item.textContent)).toEqual([SECOND.name]);
    expect(marked[0]).toHaveAttribute("aria-current", "true");
    expect(marked[0]?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it.each(["/", MY_COURSES_PATH, "/account"])("marks nothing current on %s", async (path) => {
    pathname = path;

    const menu = await openMenu([FIRST, SECOND]);

    expect(menu.querySelector("[aria-current]")).toBeNull();
  });
});
