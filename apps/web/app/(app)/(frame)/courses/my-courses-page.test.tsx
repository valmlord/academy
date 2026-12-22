import path from "node:path";
import type { LessonProgressStatus } from "@academy/db";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import {
  courseColumnHeading,
  courseErrorTitle,
  myCoursesTitle,
  noCountedLessonsInCourseMessage,
  noPassedLessonsMessage,
  passedLessonsLine,
  progressColumnHeading,
  progressUnavailableTitle,
  retryLabel,
  rootErrorTitle,
} from "@/lib/copy";
import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import type { ProgressRead } from "@/lib/progress/stored-progress";
import { requireSession } from "@/lib/session";
import type { SessionData } from "@/lib/session-reader";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  makeBrokenCourseReadable,
  THEORY_COURSE_TITLE,
  writeTheoryOnlyCourse,
} from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import { progressServerFake, useStoredProgress } from "@/test/progress-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import MyCoursesPage from "./page";

// The my courses page (design/pages/my-courses, A525-13) over fixture roots through the real every-course read: one
// row per listed course in root order with its course line, the Q2 error row, and the root error with its retry.

const SESSION: SessionData = {
  user: { id: "user-1", email: "learner@example.com", name: "Learner" },
  session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
};

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock(
  "@/lib/progress/server",
  async () => (await import("@/test/progress-server-fake")).progressServerFake,
);
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => SESSION),
  getSession: vi.fn(async () => SESSION),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/courses",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: refreshRetriedPage, push: vi.fn(), replace: vi.fn() }),
}));

const THEORY_COURSE_ID = "c-theory-course";

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
});

afterEach(() => {
  fixture.remove();
  takeAnyRetryFocus();
  useStoredProgress(FIRST_RUN_PROGRESS);
});

function missingRoot(): string {
  return path.join(fixture.root, "absent");
}

async function renderPage(progress: ProgressRead = FIRST_RUN_PROGRESS): Promise<HTMLElement> {
  useStoredProgress(progress);
  render(await MyCoursesPage());
  return screen.getByRole("main");
}

/** Each body row's cells as text, the course cell first. */
function rowTexts(main: HTMLElement): string[][] {
  const [, ...bodyRows] = within(main).getAllByRole("row");
  return bodyRows.map((row) =>
    within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent ?? ""),
  );
}

const readOf = (rows: [string, LessonProgressStatus][]): ProgressRead => ({
  kind: "read",
  progress: new Map([[FIXTURE_COURSE_ID, new Map(rows)]]),
});

describe("the my courses page", () => {
  it("gives the document title and h1 Мои курсы, and the table its two column headers (AC1)", async () => {
    const main = await renderPage();

    expect(document.title).toBe(myCoursesTitle);
    expect(within(main).getByRole("heading", { level: 1, name: myCoursesTitle })).toHaveAttribute(
      "tabindex",
      "-1",
    );
    const headers = within(main).getAllByRole("columnheader");
    expect(headers.map((header) => [header.textContent, header.getAttribute("scope")])).toEqual([
      [courseColumnHeading, "col"],
      [progressColumnHeading, "col"],
    ]);
  });

  it("lists one row per course in root order, each linking its course page beside its line (AC2)", async () => {
    makeBrokenCourseReadable(fixture);
    writeTheoryOnlyCourse(fixture, THEORY_COURSE_ID);

    const main = await renderPage(readOf([["second-lesson", "completed"]]));

    expect(rowTexts(main)).toEqual([
      ["Broken course", noPassedLessonsMessage],
      [THEORY_COURSE_TITLE, noCountedLessonsInCourseMessage],
      ["Fixture course", passedLessonsLine(1, 1)],
    ]);
    expect(
      within(main)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      `/courses/${BROKEN_COURSE_ID}`,
      `/courses/${THEORY_COURSE_ID}`,
      `/courses/${FIXTURE_COURSE_ID}`,
    ]);
  });

  it("labels each course bar by its line with the value text N из M (AC3)", async () => {
    const main = await renderPage(readOf([["second-lesson", "completed"]]));

    const bar = within(main).getByRole("progressbar");
    expect(bar).toHaveAccessibleName(passedLessonsLine(1, 1));
    expect(bar).toHaveAttribute("aria-valuetext", "1 из 1");
  });

  it("keeps the table and reads Прогресс недоступен in every readable row when progress cannot be read (AC4)", async () => {
    makeBrokenCourseReadable(fixture);

    const main = await renderPage({ kind: "failed" });

    expect(rowTexts(main).map(([, line]) => line)).toEqual([
      progressUnavailableTitle,
      progressUnavailableTitle,
    ]);
    expect(within(main).queryByRole("progressbar")).toBeNull();
  });

  it("keeps a course that cannot be read as a row named as the frame names it, with no link and no retry (Q2)", async () => {
    const main = await renderPage();

    expect(rowTexts(main)[0]).toEqual([BROKEN_COURSE_ID, courseErrorTitle]);
    expect(within(main).getAllByRole("link")).toHaveLength(1);
    expect(within(main).queryByRole("button")).toBeNull();
  });

  it("replaces the table with the root error and its retry when the root cannot be read (AC5)", async () => {
    useCourseRoot(missingRoot());

    const main = await renderPage();

    expect(within(main).queryByRole("table")).toBeNull();
    const title = within(main).getByRole("heading", { level: 2, name: rootErrorTitle });
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(within(main).getByRole("button", { name: retryLabel })).toBeVisible();
  });

  it("reads the stored progress of the page's own session user", async () => {
    vi.mocked(requireSession).mockResolvedValueOnce({
      ...SESSION,
      user: { ...SESSION.user, id: "user-2" },
    });
    const spy = vi.spyOn(progressServerFake, "getStoredProgress");
    onTestFinished(() => spy.mockRestore());

    await renderPage();

    expect(requireSession).toHaveBeenLastCalledWith("/courses");
    expect(spy).toHaveBeenCalledWith("user-2");
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("the my courses retry (AC5)", () => {
  async function renderRetried(): Promise<HTMLElement> {
    window.history.replaceState(null, "", "/courses");
    render(<RetriedPage initial={await MyCoursesPage()} />);
    return screen.getByRole("main");
  }

  async function pressRetry(main: HTMLElement): Promise<void> {
    await act(async () => {
      fireEvent.click(within(main).getByRole("button", { name: retryLabel }));
    });
  }

  it("focuses the h1 when the courses load", async () => {
    useCourseRoot(missingRoot());
    const main = await renderRetried();

    useCourseRoot(fixture.root);
    queueRetryAnswer(await MyCoursesPage());
    await pressRetry(main);
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: myCoursesTitle }),
    );
  });

  it("focuses the error title when the root fails again", async () => {
    useCourseRoot(missingRoot());
    const main = await renderRetried();

    queueRetryAnswer(await MyCoursesPage());
    await pressRetry(main);
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: rootErrorTitle }),
    );
  });
});
