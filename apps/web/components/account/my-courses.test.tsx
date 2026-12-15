import type { LessonProgressStatus } from "@academy/db";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  courseErrorTitle,
  myCoursesHeading,
  noPassedLessonsMessage,
  passedLessonsLine,
  progressUnavailableTitle,
  progressValueText,
} from "@/lib/copy";
import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import type { ProgressRead } from "@/lib/progress/stored-progress";
import {
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  makeBrokenCourseReadable,
} from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import { useStoredProgress } from "@/test/progress-server-fake";
import { MyCourses } from "./my-courses";

// The account's courses section over fixture roots and a set progress read: the dashboard's course line and Progress per course,
// counted from the user's stored progress as the dashboard counts them.

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock(
  "@/lib/progress/server",
  async () => (await import("@/test/progress-server-fake")).progressServerFake,
);

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
});

afterEach(() => {
  fixture.remove();
  useStoredProgress(FIRST_RUN_PROGRESS);
});

/** A read holding one row of fixture-course's only counted lesson. */
function secondLessonRead(status: LessonProgressStatus): ProgressRead {
  return {
    kind: "read",
    progress: new Map([[FIXTURE_COURSE_ID, new Map([["second-lesson", status]])]]),
  };
}

async function renderMyCourses(): Promise<HTMLElement> {
  render(await MyCourses({ userId: "user-1" }));
  return screen.getByRole("region", { name: myCoursesHeading });
}

function rowOf(region: HTMLElement, courseTitle: string): HTMLElement {
  const heading = within(region).getByRole("heading", { level: 3, name: courseTitle });
  const row = heading.closest("li");
  if (row === null) throw new Error(`no row for ${courseTitle}`);
  return row;
}

describe("MyCourses", () => {
  it("counts a completed counted lesson in the course line and the bar", async () => {
    useCourseRoot(fixture.root);
    useStoredProgress(secondLessonRead("completed"));

    const region = await renderMyCourses();

    const row = within(rowOf(region, "Fixture course"));
    const bar = row.getByRole("progressbar", { name: passedLessonsLine(1, 1) });
    expect(bar).toHaveAttribute("aria-valuetext", progressValueText(1, 1));
    expect(bar).toHaveAttribute("aria-labelledby", `course-${FIXTURE_COURSE_ID}-line`);
  });

  it("shows the no-passed line for a not-passed lesson, as the dashboard counts it", async () => {
    useCourseRoot(fixture.root);
    useStoredProgress(secondLessonRead("not-passed"));

    const region = await renderMyCourses();

    const bar = within(rowOf(region, "Fixture course")).getByRole("progressbar", {
      name: noPassedLessonsMessage,
    });
    expect(bar).toHaveAttribute("aria-valuetext", progressValueText(0, 1));
  });

  it("keeps a failing course's error row beside a readable one", async () => {
    useCourseRoot(fixture.root);

    const region = await renderMyCourses();

    expect(within(region).getByText(courseErrorTitle)).toBeInTheDocument();
    expect(within(rowOf(region, "Fixture course")).getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows heading-only rows under the progress error text when progress cannot be read (dashboard ES3)", async () => {
    makeBrokenCourseReadable(fixture);
    useCourseRoot(fixture.root);
    useStoredProgress({ kind: "failed" });

    const region = await renderMyCourses();

    expect(within(region).getByText(progressUnavailableTitle)).toBeInTheDocument();
    expect(within(region).queryByRole("progressbar")).toBeNull();
    expect(
      within(region)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["Broken course", "Fixture course"]);
  });

  it("shows no progress error while progress reads", async () => {
    makeBrokenCourseReadable(fixture);
    useCourseRoot(fixture.root);

    const region = await renderMyCourses();

    expect(region).not.toHaveTextContent(progressUnavailableTitle);
  });
});
