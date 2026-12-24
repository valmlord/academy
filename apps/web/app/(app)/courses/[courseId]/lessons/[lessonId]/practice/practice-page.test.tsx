import { rmSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckBarSlot, readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import { EnvironmentRegion } from "@/components/environment/environment-region";
import {
  checksTabLabel,
  courseErrorTitle,
  lessonRegionHeading,
  lessonTabsLabel,
  lessonTextErrorTitle,
  moduleNavigationLabel,
  openCourseLabel,
  railProgressLabel,
  stepLinkLabels,
  stepTitle,
  taskTabLabel,
  theoryRowNote,
} from "@/lib/copy";
import { FIRST_RUN_PROGRESS, findLesson } from "@/lib/course/view";
import { requireSession } from "@/lib/session";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
} from "@/test/course-fixture";
import { courseServerFake, useCourseRoot } from "@/test/course-server-fake";
import { FakeMatchMedia, RecordingResizeObserver } from "@/test/dom-stubs";
import { stepCheckState } from "@/test/lesson-steps-fixtures";
import type { AttemptSpec } from "@/test/progress-facts";
import { useStoredProgress } from "@/test/progress-server-fake";
import { railTexts } from "@/test/rail-texts";
import PracticePage from "./page";

// The practice step page over the fixture root: second-lesson has theory, quiz and practice, a
// workspace, a command check and a quiz check.

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock(
  "@/lib/progress/server",
  async () => (await import("@/test/progress-server-fake")).progressServerFake,
);
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({
    user: { id: "user-1", email: "learner@example.com", name: "Learner" },
    session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
  })),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
// Its server part reaches the database through the lesson's server actions.
vi.mock("@/components/check-bar/check-bar-slot", () => ({
  CheckBarSlot: vi.fn(({ children }: { children: ReactNode }) => children),
  readFirstCheckState: vi.fn(async () => null),
}));
// Its server actions reach the auth and workspace clients; the stand-in shows whether the page
// started an environment.
vi.mock("@/components/environment/environment-region", () => ({
  EnvironmentRegion: vi.fn(() => <section aria-label="environment stand-in" />),
}));
// An async server component, which a client render cannot run; the lesson text has its own tests.
vi.mock("@/components/lesson/lesson-text", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/lesson/lesson-text")>()),
  LessonText: () => <p>task text</p>,
}));
vi.mock("server-only", () => ({}));
// The page reads the history through the real module, which reaches the auth and workspace clients.
vi.mock("@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions", () => ({
  readLessonAttemptHistory: vi.fn(async () => ({ kind: "unauthenticated" })),
}));

const PRACTICE_PATH = `/courses/${FIXTURE_COURSE_ID}/lessons/second-lesson/practice`;
const QUIZ_PATH = `/courses/${FIXTURE_COURSE_ID}/lessons/second-lesson/quiz`;
const ATTEMPT_ID = "0b5e7c1e-8a3f-4d2b-9c6a-1f2e3d4c5b6a";
const QUIZ_PASSED_ATTEMPT: AttemptSpec = {
  results: [{ checkId: "quiz-check", kind: "quiz", status: "passed" }],
};

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  vi.stubGlobal("matchMedia", new FakeMatchMedia(false).matchMedia);
});
afterEach(() => {
  fixture.remove();
  useStoredProgress(FIRST_RUN_PROGRESS);
  vi.mocked(readFirstCheckState).mockResolvedValue(null);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function renderPractice(
  query: Record<string, string> = {},
  courseId: string = FIXTURE_COURSE_ID,
  lessonId = "second-lesson",
): Promise<void> {
  render(
    await PracticePage({
      params: Promise.resolve({ courseId, lessonId }),
      searchParams: Promise.resolve(query),
    }),
  );
}

/** second-lesson's check state with the given attempts, through the real evaluation. */
async function useAttempts(attempts: AttemptSpec[]): Promise<void> {
  const course = await courseServerFake.getCourseById(FIXTURE_COURSE_ID);
  if (course.kind !== "course") throw new Error(`fixture course read as ${course.kind}`);
  const lesson = findLesson(course.tree, "second-lesson")?.node.lesson;
  if (lesson === undefined) throw new Error("fixture has no second-lesson");
  vi.mocked(readFirstCheckState).mockResolvedValue({
    kind: "state",
    state: stepCheckState(lesson, { attempts }),
  });
}

function lessonRegion(): HTMLElement {
  return screen.getByRole("region", { name: lessonRegionHeading });
}

describe("the practice step page", () => {
  it("keeps the course error title when the course cannot be read", async () => {
    await renderPractice({}, BROKEN_COURSE_ID, "broken-lesson");

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(courseErrorTitle);
    expect(document.title).toBe(courseErrorTitle);
  });

  it.each<[string, AttemptSpec[]]>([
    ["untouched", []],
    ["passed", [QUIZ_PASSED_ATTEMPT]],
  ])("opens the working surface with the quiz %s", async (_case, attempts) => {
    await useAttempts(attempts);

    await renderPractice();

    const tabs = within(lessonRegion()).getByRole("tablist", { name: lessonTabsLabel });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual([taskTabLabel, checksTabLabel]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      stepTitle("practice", "Second lesson"),
    );
    for (const link of screen.getAllByRole("link", { name: openCourseLabel })) {
      expect(link).toHaveAttribute("data-variant", "default");
    }
    expect(screen.getByRole("region", { name: "environment stand-in" })).toBeInTheDocument();
    expect(vi.mocked(EnvironmentRegion).mock.calls[0]?.[0]).toMatchObject({
      gatePath: PRACTICE_PATH,
    });
    expect(vi.mocked(CheckBarSlot).mock.lastCall?.[0].quizHref).toBe(QUIZ_PATH);
    expect(document.querySelectorAll("main")).toHaveLength(1);
    expect(document.querySelector("main")).not.toHaveAttribute("data-region");
  });

  it("draws the rail's controls in one order, in the row above the workspace and in the rail", async () => {
    await renderPractice();

    const inOrder = [
      openCourseLabel,
      `${moduleNavigationLabel} ${stepLinkLabels.practice}`,
      `${railProgressLabel} 0 / 1`,
      `${stepLinkLabels.theory} ${theoryRowNote}`,
    ].join("");
    expect(railTexts()).toEqual({ header: inOrder, rail: inOrder });
  });

  it("works without theory.md, and only the theory dialog shows the error", async () => {
    rmSync(fixture.path(`${FIXTURE_COURSE_ID}/00-basics/02-second/theory.md`));

    await renderPractice();

    expect(screen.getByText("task text")).toBeInTheDocument();
    const [theoryRow] = screen.getAllByRole("button", { name: new RegExp(theoryRowNote) });
    if (theoryRow === undefined) throw new Error("no theory row on the practice step");
    fireEvent.click(theoryRow);
    expect(
      within(screen.getByRole("dialog")).getByRole("heading", { name: lessonTextErrorTitle }),
    ).toBeInTheDocument();
  });

  it("opens on the checks tab and returns to sign-in with the tab and attempt it accepts", async () => {
    await useAttempts([QUIZ_PASSED_ATTEMPT]);

    await renderPractice({ tab: "checks", attempt: ATTEMPT_ID });

    expect(within(lessonRegion()).getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(requireSession).toHaveBeenCalledWith(
      `${PRACTICE_PATH}?tab=checks&attempt=${ATTEMPT_ID}`,
    );
  });

  it("returns to sign-in without a tab the step lacks or an attempt that is no attempt id", async () => {
    await useAttempts([QUIZ_PASSED_ATTEMPT]);

    await renderPractice({ tab: "theory", attempt: "../../x" });

    expect(requireSession).toHaveBeenCalledWith(PRACTICE_PATH);
  });
});
