import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppLayout from "@/app/(app)/layout";
import {
  allCoursesLabel,
  brandName,
  darkSchemeLabel,
  homeTitle,
  learningTitle,
  menuLabel,
  myCoursesTitle,
} from "@/lib/copy";
import type { CourseList } from "@/lib/course/courses";
import type { SessionData } from "@/lib/session-reader";
import { type CourseFixture, createCourseFixture } from "@/test/course-fixture";
import { courseServerFake, fsCalls, useCourseRoot } from "@/test/course-server-fake";

// The header as the real (app) layout renders it over a fixture root: what the banner holds, which course files
// the layout opens for the frame's list (ADR-0009 item 2), and that the header's courses menu and Sheet read that
// list, because the layout's provider wraps the header.

const SESSION: SessionData = {
  user: { id: "user-1", email: "learner@example.com", name: "Learner" },
  session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
};

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock("@/lib/session", () => ({ getSession: vi.fn(async () => SESSION) }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/app/(app)/actions", () => ({ signOutAction: vi.fn() }));

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
});

afterEach(() => {
  fixture.remove();
});

async function renderLayout(): Promise<void> {
  render(await AppLayout({ children: <main />, params: Promise.resolve({}) }));
}

/** The fixture root's course list as the layout's reader sees it, read before the layout's own read. */
async function fixtureList(): Promise<Extract<CourseList, { kind: "courses" }>> {
  const list = await courseServerFake.getCourseList();
  if (list.kind !== "courses") throw new Error("the fixture root lists its courses");
  // The read above is the test's own: start the file record again for the layout's read.
  useCourseRoot(fixture.root);
  return list;
}

describe("the header of the (app) layout", () => {
  it("holds the brand and dashboard links, then the menu button, the courses menu, the user menu and the theme toggle in this order, with no nav and no current place", async () => {
    await renderLayout();

    const banner = screen.getByRole("banner");
    expect(
      within(banner)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([brandName, learningTitle]);
    expect(within(banner).getAllByRole("button")).toEqual([
      within(banner).getByRole("button", { name: menuLabel }),
      within(banner).getByRole("button", { name: allCoursesLabel }),
      within(banner).getByRole("button", { name: SESSION.user.email }),
      within(banner).getByRole("button", { name: darkSchemeLabel }),
    ]);
    expect(within(banner).queryByRole("navigation")).toBeNull();
    expect(banner.querySelector("[aria-current]")).toBeNull();
  });

  it("opens the listing and each listed course.yaml once, and no other course file", async () => {
    const list = await fixtureList();

    await renderLayout();

    expect(fsCalls).toEqual([
      'listDirs ""',
      ...list.courses.map((course) => `readText "${course.id}/course.yaml"`),
    ]);
  });

  // With the provider around the page only, the header's menu and Sheet would show no course.
  it("menu and Sheet of the real (app) layout list every course, a failing one by its id", async () => {
    const list = await fixtureList();
    expect(list.courses.some((course) => course.title === undefined)).toBe(true);
    const courseNames = list.courses.map((course) => course.title ?? course.id);
    await renderLayout();

    await act(async () => {
      fireEvent.keyDown(screen.getByRole("button", { name: allCoursesLabel }), { key: "Enter" });
    });
    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([...courseNames, myCoursesTitle]);
    await act(async () => {
      fireEvent.keyDown(menu, { key: "Escape" });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: menuLabel }));
    });

    const dialog = screen.getByRole("dialog", { name: menuLabel });
    expect(
      within(dialog)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([learningTitle, ...courseNames, homeTitle, myCoursesTitle]);
  });
});
