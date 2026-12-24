import { rmSync } from "node:fs";
import {
  act,
  type BoundFunctions,
  fireEvent,
  type queries,
  render,
  screen,
  within,
} from "@testing-library/react";
import { ContrastIcon } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import { THEORY_TEXT_ID } from "@/components/lesson/lesson-text";
import { takeAnyRetryFocus } from "@/components/retry-button";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  breadcrumbLabel,
  courseErrorTitle,
  lessonInProgressLabel,
  lessonNotStartedLabel,
  lessonTextErrorTitle,
  moduleLessonsHeading,
  moduleNavigationLabel,
  moduleUncountedLessonsNote,
  quizPassedMark,
  railLessonStatusText,
  retryLabel,
  stepLinkLabels,
  stepNextLabel,
  stepTitle,
  tableOfContentsHeading,
} from "@/lib/copy";
import { FIRST_RUN_PROGRESS, findLesson } from "@/lib/course/view";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
} from "@/test/course-fixture";
import { courseServerFake, useCourseRoot } from "@/test/course-server-fake";
import { stepCheckState } from "@/test/lesson-steps-fixtures";
import { useStoredProgress } from "@/test/progress-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import TheoryPage from "./page";

// The theory step page over the fixture root: first-lesson is theory only, second-lesson (prerequisite
// first-lesson) has theory, quiz and practice and is the course's last visible lesson.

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
  useRouter: () => ({ refresh: refreshRetriedPage }),
}));
// Its server part reaches the database through the lesson's server actions.
vi.mock("@/components/check-bar/check-bar-slot", () => ({
  readFirstCheckState: vi.fn(async () => null),
}));
vi.mock("server-only", () => ({}));

const LESSON_PATH = `/courses/${FIXTURE_COURSE_ID}/lessons/second-lesson`;

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
});
afterEach(() => {
  takeAnyRetryFocus();
  fixture.remove();
  useStoredProgress(FIRST_RUN_PROGRESS);
  vi.mocked(readFirstCheckState).mockResolvedValue(null);
});

function theoryPage(lessonId: string, courseId: string): ReturnType<typeof TheoryPage> {
  return TheoryPage({
    params: Promise.resolve({ courseId, lessonId }),
    searchParams: Promise.resolve({}),
  });
}

async function renderTheory(
  lessonId = "second-lesson",
  courseId = FIXTURE_COURSE_ID,
): Promise<void> {
  const page = await theoryPage(lessonId, courseId);
  // The step marks read the check state through a promise; the awaited act lets them commit.
  await act(async () => {
    render(page);
  });
}

function rail(): BoundFunctions<typeof queries> {
  return within(screen.getByRole("navigation", { name: moduleNavigationLabel }));
}

// What notFound() throws: Next renders the not-found boundary with status 404 for it.
async function isNotFound(act: () => Promise<unknown>): Promise<boolean> {
  try {
    await act();
  } catch (error) {
    return (
      error instanceof Error && "digest" in error && error.digest === "NEXT_HTTP_ERROR_FALLBACK;404"
    );
  }
  return false;
}

describe("the theory step page", () => {
  it("names the step and the lesson in the h1 and the <title> alike", async () => {
    await renderTheory();

    const title = stepTitle("theory", "Second lesson");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect(document.title).toBe(title);
  });

  it("links all three crumbs, the lesson crumb to the bare lesson URL, and marks none as current", async () => {
    await renderTheory();

    const nav = screen.getByRole("navigation", { name: breadcrumbLabel });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Fixture course", `/courses/${FIXTURE_COURSE_ID}`],
      ["Basics", `/courses/${FIXTURE_COURSE_ID}#basics`],
      ["Second lesson", LESSON_PATH],
    ]);
    expect(nav.querySelector("[aria-current]")).toBeNull();
  });

  it.each([
    ["an unknown lesson", "no-such-lesson", FIXTURE_COURSE_ID],
    ["a draft lesson", "draft-lesson", FIXTURE_COURSE_ID],
    ["a lesson of a module that is not ready", "hidden-lesson", FIXTURE_COURSE_ID],
    ["an unknown course", "second-lesson", "no-such-course"],
  ])("is not found for %s", async (_, lessonId, courseId) => {
    expect(await isNotFound(() => renderTheory(lessonId, courseId))).toBe(true);
  });

  it("shows the course error in place, with no rail, when the course cannot be read", async () => {
    await renderTheory("broken-lesson", BROKEN_COURSE_ID);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(courseErrorTitle);
    expect(document.title).toBe(courseErrorTitle);
    expect(screen.queryByRole("navigation", { name: moduleNavigationLabel })).toBeNull();
  });

  it("starts the rail with the next-step link to the quiz step, then the module's lessons with this lesson's steps", async () => {
    await renderTheory();

    const links = rail().getAllByRole("link");
    expect(links[0]).toHaveAccessibleName(stepNextLabel);
    expect(links[0]).toHaveAttribute("href", `${LESSON_PATH}/quiz`);
    expect(
      rail().getByRole("heading", { level: 2, name: moduleLessonsHeading }),
    ).toBeInTheDocument();
    expect(links.slice(1).map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      [
        `01. First lesson${railLessonStatusText(lessonNotStartedLabel)}`,
        `/courses/${FIXTURE_COURSE_ID}/lessons/first-lesson`,
      ],
      [`02. Second lesson${railLessonStatusText(lessonNotStartedLabel)}`, LESSON_PATH],
      [stepLinkLabels.theory, `${LESSON_PATH}/theory`],
      [stepLinkLabels.quiz, `${LESSON_PATH}/quiz`],
      [stepLinkLabels.practice, `${LESSON_PATH}/practice`],
    ]);
    expect(rail().getByRole("link", { name: stepLinkLabels.theory })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  // The rail draws the course page's own status set and module line (components/course/), so an in-progress
  // lesson has the half-filled icon and first-lesson, which has no counted check, gets the module's caption.
  it("draws an in-progress lesson with the course page's status icon and the module line's uncounted caption", async () => {
    useStoredProgress({
      kind: "read",
      progress: new Map([[FIXTURE_COURSE_ID, new Map([["second-lesson", "in-progress"]])]]),
    });

    await renderTheory();

    const lessonLink = rail().getByRole("link", {
      name: `02. Second lesson${railLessonStatusText(lessonInProgressLabel)}`,
    });
    expect(lessonLink.querySelector("svg")?.innerHTML).toBe(
      render(<ContrastIcon />).container.querySelector("svg")?.innerHTML,
    );
    expect(rail().getByText(moduleUncountedLessonsNote(1))).toBeInTheDocument();
  });

  it("marks the quiz step passed from this lesson's check state", async () => {
    const course = await courseServerFake.getCourseById(FIXTURE_COURSE_ID);
    if (course.kind !== "course") throw new Error(`fixture course read as ${course.kind}`);
    const lesson = findLesson(course.tree, "second-lesson")?.node.lesson;
    if (lesson === undefined) throw new Error("fixture has no second-lesson");
    vi.mocked(readFirstCheckState).mockResolvedValue({
      kind: "state",
      state: stepCheckState(lesson, {
        attempts: [{ results: [{ checkId: "quiz-check", kind: "quiz", status: "passed" }] }],
      }),
    });

    await renderTheory();

    expect(
      rail().getByRole("link", { name: `${stepLinkLabels.quiz}${quizPassedMark}` }),
    ).toBeInTheDocument();
  });

  it("puts the closed contents row in the rail from the text's sections", async () => {
    await renderTheory("first-lesson");

    const contents = rail().getByRole("button", { name: tableOfContentsHeading });
    expect(contents).toHaveAttribute("aria-expanded", "false");
    expect(
      document.getElementById(contents.getAttribute("aria-controls") ?? "")?.textContent,
    ).toContain("Part one");
  });

  it("names a prerequisite not passed, and drops it once it is passed", async () => {
    await renderTheory();
    expect(screen.getByRole("link", { name: "First lesson" })).toBeInTheDocument();
    document.body.replaceChildren();

    useStoredProgress({
      kind: "read",
      progress: new Map([[FIXTURE_COURSE_ID, new Map([["first-lesson", "completed"]])]]),
    });
    await renderTheory();

    expect(screen.queryByRole("link", { name: "First lesson" })).toBeNull();
  });

  it("keeps the header and the rail and drops the table of contents and the step end when theory.md cannot be read", async () => {
    await renderTheory("first-lesson");
    expect(screen.getAllByRole("link", { name: stepNextLabel })).toHaveLength(3);
    document.body.replaceChildren();
    rmSync(fixture.path(`${FIXTURE_COURSE_ID}/00-basics/01-first/theory.md`));

    await renderTheory("first-lesson");

    expect(
      screen.getByRole("heading", { level: 2, name: lessonTextErrorTitle }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: stepNextLabel })).toHaveLength(2);
    expect(rail().queryByRole("button", { name: tableOfContentsHeading })).toBeNull();
  });
});

// The theory text's load error on the theory step: its retry focuses the error heading while the text still fails,
// and the text container once it loads. No guard block is passed, so the guard reads the error's own Alert.
describe("the theory step's text error", () => {
  const THEORY_TEXT_PATH = `${FIXTURE_COURSE_ID}/00-basics/01-first/theory.md`;

  async function renderFailedTheory(): Promise<void> {
    rmSync(fixture.path(THEORY_TEXT_PATH));
    render(<RetriedPage initial={await theoryPage("first-lesson", FIXTURE_COURSE_ID)} />);
  }

  // Each answer is a fresh render of the same page, so React updates the same RetryButton rather than remounting it.
  async function retry(beforeAnswer?: () => void): Promise<void> {
    queueRetryAnswer(await theoryPage("first-lesson", FIXTURE_COURSE_ID));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    });
    beforeAnswer?.();
    await releaseRetryAnswer();
  }

  it("focuses the theory error heading after the first, second and third failed retry", async () => {
    await renderFailedTheory();

    for (let round = 1; round <= 3; round += 1) {
      await retry();

      const heading = screen.getByRole("heading", { level: 2, name: lessonTextErrorTitle });
      expect(heading.id).toBe("theory-text-error-title");
      expect(document.activeElement, `round ${round}`).toBe(heading);
    }
  });

  it("keeps focus where the learner moved it outside the error when the retry fails again", async () => {
    await renderFailedTheory();
    const outside = rail().getByRole("link", { name: stepNextLabel });

    await retry(() => outside.focus());

    expect(document.activeElement).toBe(outside);
  });

  it("focuses the theory text when the retry loads", async () => {
    await renderFailedTheory();
    fixture.write(THEORY_TEXT_PATH, "# First lesson\n\nThe theory is back.\n");

    await retry();

    expect(document.activeElement).toBe(document.getElementById(THEORY_TEXT_ID));
  });
});

// #471: the check-state read feeds only the quiz and practice step marks of the rail and its Sheet, so the page settles
// and draws its text without waiting for it, and the marks arrive inside the links they belong to.
describe("the theory step while the check state is read", () => {
  const PAGE_DEADLINE_MS = 2_000;

  class PageDeadlineError extends Error {
    constructor(ms: number) {
      super(
        `the theory page did not settle within ${ms} ms while the check state read was pending`,
      );
      this.name = "PageDeadlineError";
    }
  }

  async function settlesWithin<T>(promise: Promise<T>, ms: number): Promise<T> {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      deadline = setTimeout(() => reject(new PageDeadlineError(ms)), ms);
    });
    try {
      return await Promise.race([promise, expired]);
    } finally {
      clearTimeout(deadline);
    }
  }

  function holdCheckState(): (result: CheckStateResult | null) => void {
    let release: (result: CheckStateResult | null) => void = () => undefined;
    vi.mocked(readFirstCheckState).mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    return (result) => release(result);
  }

  async function quizPassedState(): Promise<CheckStateResult> {
    const course = await courseServerFake.getCourseById(FIXTURE_COURSE_ID);
    if (course.kind !== "course") throw new Error(`fixture course read as ${course.kind}`);
    const lesson = findLesson(course.tree, "second-lesson")?.node.lesson;
    if (lesson === undefined) throw new Error("fixture has no second-lesson");
    return {
      kind: "state",
      state: stepCheckState(lesson, {
        attempts: [{ results: [{ checkId: "quiz-check", kind: "quiz", status: "passed" }] }],
      }),
    };
  }

  it("draws the text, the header and the rail before the check state read ends", async () => {
    holdCheckState();

    const page = await settlesWithin(
      theoryPage("second-lesson", FIXTURE_COURSE_ID),
      PAGE_DEADLINE_MS,
    );
    await act(async () => {
      render(page);
    });

    expect(document.getElementById(THEORY_TEXT_ID)).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      stepTitle("theory", "Second lesson"),
    );
    expect(rail().getByRole("link", { name: stepLinkLabels.quiz })).toHaveAttribute(
      "href",
      `${LESSON_PATH}/quiz`,
    );
  });

  it("adds the quiz mark inside the same link once the read ends, keeping focus on it", async () => {
    const release = holdCheckState();
    const page = await settlesWithin(
      theoryPage("second-lesson", FIXTURE_COURSE_ID),
      PAGE_DEADLINE_MS,
    );
    await act(async () => {
      render(page);
    });
    const quizLink = rail().getByRole("link", { name: stepLinkLabels.quiz });
    quizLink.focus();

    const state = await quizPassedState();
    await act(async () => {
      release(state);
    });

    expect(rail().getByRole("link", { name: `${stepLinkLabels.quiz}${quizPassedMark}` })).toBe(
      quizLink,
    );
    expect(document.activeElement).toBe(quizLink);
  });

  it("reads the check state once for the rail and the module's lessons Sheet", async () => {
    vi.mocked(readFirstCheckState).mockClear();
    const release = holdCheckState();
    const page = await settlesWithin(
      theoryPage("second-lesson", FIXTURE_COURSE_ID),
      PAGE_DEADLINE_MS,
    );
    await act(async () => {
      render(page);
    });
    const state = await quizPassedState();
    await act(async () => {
      release(state);
    });

    fireEvent.click(screen.getByRole("button", { name: moduleLessonsHeading }));

    const sheet = await screen.findByRole("dialog", { name: moduleLessonsHeading });
    expect(
      await within(sheet).findByRole("link", { name: `${stepLinkLabels.quiz}${quizPassedMark}` }),
    ).toBeInTheDocument();
    expect(readFirstCheckState).toHaveBeenCalledTimes(1);
  });

  it("focuses the theory text when a retry loads while the check state read of its answer is held", async () => {
    const THEORY_TEXT_PATH = `${FIXTURE_COURSE_ID}/00-basics/02-second/theory.md`;
    rmSync(fixture.path(THEORY_TEXT_PATH));
    await act(async () => {
      render(<RetriedPage initial={await theoryPage("second-lesson", FIXTURE_COURSE_ID)} />);
    });
    fixture.write(THEORY_TEXT_PATH, "# Second lesson\n\nThe theory is back.\n");
    const release = holdCheckState();
    queueRetryAnswer(
      await settlesWithin(theoryPage("second-lesson", FIXTURE_COURSE_ID), PAGE_DEADLINE_MS),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    });
    await releaseRetryAnswer();
    expect(screen.getByRole("button", { name: retryLabel })).toHaveFocus();

    await act(async () => {
      release(null);
    });

    expect(document.activeElement).toBe(document.getElementById(THEORY_TEXT_ID));
  });
});
