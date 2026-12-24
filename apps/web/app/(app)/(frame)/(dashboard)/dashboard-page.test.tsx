import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { LessonProgressStatus } from "@academy/db";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardMain } from "@/components/dashboard/frame";
import { MENTOR_REMARKS_ID } from "@/components/dashboard/mentor-remarks";
import { formatAttemptDate } from "@/components/lesson/attempt-history-view";
import { takeAnyRetryFocus } from "@/components/retry-button";
import {
  allLessonsFinishedTitle,
  allLessonsPassedTitle,
  continueLessonLabel,
  courseErrorTitle,
  durationLabel,
  mentorRemarksEmptyText,
  mentorRemarksErrorText,
  mentorRemarksHeading,
  myCoursesTitle,
  nextLessonHeading,
  noCountedLessonsInCourseMessage,
  noModuleLessonsMessage,
  noPassedLessonsMessage,
  noReadyLessonsMessage,
  passedLessonsLine,
  programHeading,
  progressUnavailableCardNote,
  progressUnavailableTitle,
  retryLabel,
  rootErrorTitle,
  startLessonLabel,
} from "@/lib/copy";
import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import { READ_HOLD_COOKIE } from "@/lib/e2e-read-hold";
import {
  type MentorRemarksRead,
  type MentorRemarkView,
  NO_MENTOR_REMARKS,
} from "@/lib/progress/mentor-remarks";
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
import { fsCalls, useCourseRoot } from "@/test/course-server-fake";
import {
  mentorRemarksCalls,
  useMentorRemarks,
  useStoredProgress,
} from "@/test/progress-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { holdServerTree, resolveServerTree } from "@/test/server-tree";
import DashboardLayout from "./layout";
import DashboardPage from "./page";

// The dashboard page over fixture roots, through the real every-course read (design/pages/dashboard, Q1): the Card
// of the first readable course with a next lesson, that course's line and program; the course error when no listed
// course reads; the empty state when no readable course has a visible lesson; the root error alone when the root
// cannot be read.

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
// The cookies a request carries; the fake cookie store reads from it.
const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
  })),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: refreshRetriedPage, push: vi.fn(), replace: vi.fn() }),
}));

const THEORY_COURSE_ID = "a-theory-course";
const BROKEN_LESSON_PATH = `/courses/${BROKEN_COURSE_ID}/lessons/broken-lesson`;
const SECOND_LESSON_PATH = `/courses/${FIXTURE_COURSE_ID}/lessons/second-lesson`;

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  // vitest inherits the shell's environment: an ACADEMY_E2E_READ_HOLD exported there would reach the page's hold.
  vi.stubEnv("ACADEMY_E2E_READ_HOLD", undefined);
});

afterEach(() => {
  fixture.remove();
  takeAnyRetryFocus();
  vi.unstubAllEnvs();
  useStoredProgress(FIRST_RUN_PROGRESS);
  useMentorRemarks(NO_MENTOR_REMARKS);
});

/** List order: the theory-only course, then both fixture courses, each read. */
function useThreeCourses(): void {
  makeBrokenCourseReadable(fixture);
  writeTheoryOnlyCourse(fixture, THEORY_COURSE_ID);
  useCourseRoot(fixture.root);
}

async function renderDashboard(): Promise<HTMLElement> {
  render(<DashboardMain>{await resolveServerTree(await DashboardPage())}</DashboardMain>);
  return screen.getByRole("main");
}

/** A module.yaml that does not parse, so `fixture-course` fails after its course.yaml read (title known). */
function breakFixtureModule(): void {
  fixture.write(`${FIXTURE_COURSE_ID}/00-basics/module.yaml`, "id: [unclosed\n");
}

/** A root directory that does not exist, so the root read fails. */
function missingRoot(): string {
  return path.join(fixture.root, "absent");
}

/** fixture-course only, with its basics module planned: a readable course with no visible lesson. */
function useOnlyCourseWithoutLessons(): void {
  rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
  fixture.write(
    `${FIXTURE_COURSE_ID}/00-basics/module.yaml`,
    "id: basics\ntitle: Basics\nsummary: S.\nstatus: planned\nlessons:\n  - 01-first\n",
  );
  useCourseRoot(fixture.root);
}

/** main's links and buttons in DOM order, which is the Tab order while no element has a positive tabindex. */
function tabOrder(main: HTMLElement): (string | null)[] {
  expect(main.querySelector('[tabindex]:not([tabindex="-1"])')).toBeNull();
  return Array.from(main.querySelectorAll("a[href], button")).map((element) => element.textContent);
}

function program(main: HTMLElement): HTMLElement {
  return within(main).getByRole("region", { name: programHeading });
}

describe("the dashboard page", () => {
  it("shows the Card of the first readable course with a next lesson: course, lesson, first outcome, duration, Начать", async () => {
    useThreeCourses();

    await renderDashboard();

    const card = within(screen.getByRole("region", { name: nextLessonHeading }));
    expect(card.getByText("Broken course")).toBeInTheDocument();
    expect(card.getByText("Broken lesson")).toBeInTheDocument();
    expect(card.getByText("Builds the broken artifact.")).toBeInTheDocument();
    expect(card.getByText(durationLabel(10))).toBeInTheDocument();
    expect(card.getByRole("link", { name: startLessonLabel })).toHaveAttribute(
      "href",
      BROKEN_LESSON_PATH,
    );
  });

  it("shows the Card course alone: its line, Мои курсы and its program, and no other course (Q1)", async () => {
    useThreeCourses();

    const main = await renderDashboard();

    expect(within(main).getByRole("progressbar")).toHaveAccessibleName(noPassedLessonsMessage);
    expect(within(main).getByRole("link", { name: myCoursesTitle })).toHaveAttribute(
      "href",
      "/courses",
    );
    const modules = within(program(main)).getAllByRole("heading", { level: 3 });
    expect(modules.map((heading) => heading.textContent)).toEqual(["00. Only module"]);
    expect(main).not.toHaveTextContent("Fixture course");
    expect(main).not.toHaveTextContent(THEORY_COURSE_TITLE);
  });

  it("marks the Card's lesson, and only it, in the program, and links every lesson line to its bare URL", async () => {
    useCourseRoot(fixture.root);
    makeBrokenCourseReadable(fixture);
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });

    const main = await renderDashboard();

    const lines = Array.from(program(main).querySelectorAll<HTMLElement>('a[data-slot="item"]'));
    expect(lines.map((line) => line.getAttribute("href"))).toEqual([
      `/courses/${FIXTURE_COURSE_ID}/lessons/first-lesson`,
      SECOND_LESSON_PATH,
    ]);
    expect(lines.map((line) => line.textContent?.includes(nextLessonHeading))).toEqual([
      false,
      true,
    ]);
    expect(within(program(main)).getByText(noModuleLessonsMessage)).toBeInTheDocument();
  });

  it("shows no prerequisite note and no duration in the program", async () => {
    useCourseRoot(fixture.root);

    const main = await renderDashboard();

    expect(program(main).querySelector("li p")).toBeNull();
    expect(program(main)).not.toHaveTextContent(durationLabel(10));
  });

  it("orders main's links as the Card button, Мои курсы, then the lesson lines in course order", async () => {
    useCourseRoot(fixture.root);

    const main = await renderDashboard();

    expect(tabOrder(main)).toEqual([
      startLessonLabel,
      myCoursesTitle,
      expect.stringContaining("01. First lesson"),
      expect.stringContaining("02. Second lesson"),
    ]);
  });

  it("shows no Card and the program of a course whose visible lessons are all uncounted", async () => {
    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, THEORY_COURSE_ID);
    useCourseRoot(fixture.root);

    const main = await renderDashboard();

    expect(screen.queryByRole("region", { name: nextLessonHeading })).toBeNull();
    expect(main).toHaveTextContent(noCountedLessonsInCourseMessage);
    expect(within(program(main)).getAllByRole("heading", { level: 3 })).toHaveLength(1);
  });

  it("names the first readable course and links Мои курсы when no readable course has a visible lesson (AC7)", async () => {
    useOnlyCourseWithoutLessons();

    const main = await renderDashboard();

    expect(main).toHaveTextContent("Fixture course");
    expect(main).toHaveTextContent(noReadyLessonsMessage);
    expect(within(main).getByRole("link", { name: myCoursesTitle })).toHaveAttribute(
      "href",
      "/courses",
    );
    expect(screen.queryByRole("region", { name: programHeading })).toBeNull();
  });

  it("shows the course error alone when no listed course reads", async () => {
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    breakFixtureModule();
    useCourseRoot(fixture.root);

    const main = await renderDashboard();

    const title = within(main).getByRole("heading", { level: 2, name: courseErrorTitle });
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(tabOrder(main)).toEqual([retryLabel]);
    expect(main.querySelector('[role="alert"]')).toBeNull();
  });

  it("takes the Card from a readable course beside a failing one", async () => {
    makeBrokenCourseReadable(fixture);
    breakFixtureModule();
    useCourseRoot(fixture.root);

    const main = await renderDashboard();

    expect(within(main).getByRole("link", { name: startLessonLabel })).toHaveAttribute(
      "href",
      BROKEN_LESSON_PATH,
    );
    expect(within(main).queryByRole("button", { name: retryLabel })).toBeNull();
  });

  it.each([
    ["a missing root", missingRoot],
    [
      "an empty root",
      (): string => {
        rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
        rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
        return fixture.root;
      },
    ],
  ])("shows the static root error alone in the Card's place for %s", async (_label, root) => {
    useCourseRoot(root());

    const main = await renderDashboard();

    const title = within(main).getByRole("heading", { level: 2, name: rootErrorTitle });
    expect(title).toHaveAttribute("id", "root-error-title");
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(tabOrder(main)).toEqual([retryLabel]);
    expect(screen.queryByRole("heading", { name: nextLessonHeading })).toBeNull();
    expect(screen.queryByRole("region", { name: programHeading })).toBeNull();
    expect(main.querySelector('[role="alert"]')).toBeNull();
  });

  it("lists the root once and opens each course's course.yaml once (ADR-0009 item 8)", async () => {
    useThreeCourses();

    await renderDashboard();

    expect(fsCalls.filter((call) => call === 'listDirs ""')).toEqual(['listDirs ""']);
    for (const courseId of [THEORY_COURSE_ID, BROKEN_COURSE_ID, FIXTURE_COURSE_ID]) {
      const courseFile = `readText "${courseId}/course.yaml"`;
      expect(fsCalls.filter((call) => call === courseFile)).toEqual([courseFile]);
    }
  });

  it.each<[string, () => void]>([
    ["the Card", useThreeCourses],
    ["the root error", () => useCourseRoot(missingRoot())],
    [
      "the course error",
      () => {
        rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
        breakFixtureModule();
        useCourseRoot(fixture.root);
      },
    ],
    ["the empty state", useOnlyCourseWithoutLessons],
  ])(
    "renders the empty dashboard status container right after the h1 with %s (#334 AC73, ES6)",
    async (_state, arrange) => {
      arrange();

      const main = await renderDashboard();

      const status = main.querySelector("h1")?.nextElementSibling;
      expect(status?.id).toBe("dashboard-status");
      expect(status).toHaveAttribute("role", "status");
      expect(status).toHaveAttribute("aria-live", "polite");
      expect(status).toHaveClass("sr-only");
      expect(status).not.toHaveAttribute("tabindex");
      expect(status?.textContent).toBe("");
      expect(
        Array.from(
          main.querySelectorAll('[aria-live], [role="status"], [role="alert"]'),
          (element) => element.id,
        ),
      ).toEqual(["dashboard-status"]);
    },
  );
});

/** A read holding one row of fixture-course's only counted lesson. */
function secondLessonRead(status: LessonProgressStatus): ProgressRead {
  return {
    kind: "read",
    progress: new Map([[FIXTURE_COURSE_ID, new Map([["second-lesson", status]])]]),
  };
}

describe("the dashboard page over stored progress", () => {
  beforeEach(() => {
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    useCourseRoot(fixture.root);
  });

  it("names the Card's button continue and keeps the bare lesson URL when the lesson is started (AC3)", async () => {
    useStoredProgress(secondLessonRead("in-progress"));

    const main = await renderDashboard();

    expect(within(main).getByRole("link", { name: continueLessonLabel })).toHaveAttribute(
      "href",
      SECOND_LESSON_PATH,
    );
  });

  it.each<[LessonProgressStatus, string]>([
    ["completed", allLessonsPassedTitle],
    ["not-passed", allLessonsFinishedTitle],
  ])(
    "shows the end Card and keeps the program when the only counted lesson is %s",
    async (status, title) => {
      useStoredProgress(secondLessonRead(status));

      const main = await renderDashboard();

      expect(main).toHaveTextContent(title);
      expect(within(program(main)).getAllByRole("heading", { level: 3 })).toHaveLength(2);
      expect(program(main)).not.toHaveTextContent(nextLessonHeading);
    },
  );

  it("counts the course line over counted lessons", async () => {
    useStoredProgress(secondLessonRead("completed"));

    const main = await renderDashboard();

    expect(within(main).getByRole("progressbar")).toHaveAccessibleName(passedLessonsLine(1, 1));
  });

  it("shows the first counted lesson with a note and Прогресс недоступен when progress cannot be read (ES3)", async () => {
    useStoredProgress({ kind: "failed" });

    const main = await renderDashboard();

    const card = within(screen.getByRole("region", { name: nextLessonHeading }));
    expect(card.getByText(progressUnavailableCardNote)).toBeInTheDocument();
    expect(card.getByRole("link", { name: startLessonLabel })).toHaveAttribute(
      "href",
      SECOND_LESSON_PATH,
    );
    expect(within(main).getByText(progressUnavailableTitle)).toBeInTheDocument();
    expect(within(main).queryByRole("progressbar")).toBeNull();
    expect(program(main)).not.toHaveTextContent(nextLessonHeading);
  });
});

const PASSED_REMARK: MentorRemarkView = {
  attemptId: "5e1f0c2a-7b3d-4c8e-9a6f-000000000105",
  courseId: FIXTURE_COURSE_ID,
  lessonId: "second-lesson",
  startedAt: new Date("2025-03-14T15:50:00Z"),
  status: "passed",
  isFormatError: false,
  excerpt: "The plan has a check per step.",
  courseTitle: "Fixture course",
  lessonTitle: "Second lesson",
};
const FAILED_REMARK: MentorRemarkView = {
  ...PASSED_REMARK,
  attemptId: "5e1f0c2a-7b3d-4c8e-9a6f-000000000104",
  startedAt: new Date("2025-03-14T15:30:00Z"),
  status: "failed",
  excerpt: "Only the last step has a check...",
};
const TWO_REMARKS: MentorRemarksRead = { kind: "read", remarks: [PASSED_REMARK, FAILED_REMARK] };

function remarksSection(main: HTMLElement): HTMLElement {
  return within(main).getByRole("region", { name: mentorRemarksHeading });
}

function deepLink(remark: MentorRemarkView): string {
  return `/courses/${remark.courseId}/lessons/${remark.lessonId}/practice?tab=checks&attempt=${remark.attemptId}`;
}

describe("mentor remarks (F39, #741)", () => {
  it("lists the remarks last in main, after the program, each a link named by its fields to its attempt (AC2, AC12)", async () => {
    useCourseRoot(fixture.root);
    useMentorRemarks(TWO_REMARKS);

    const main = await renderDashboard();

    const section = remarksSection(main);
    expect(section).toHaveAttribute("id", MENTOR_REMARKS_ID);
    expect(section).toHaveAttribute("aria-labelledby", "mentor-remarks-heading");
    expect(within(section).getByRole("heading", { level: 2 })).toHaveAttribute(
      "id",
      "mentor-remarks-heading",
    );
    expect(Array.from(main.querySelectorAll("section")).at(-1)).toBe(section);
    expect(program(main).nextElementSibling).toBe(section);
    const list = within(section).getByRole("list", { name: mentorRemarksHeading });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const links = within(list).getAllByRole("link");
    // A link's name is its text. dom-accessibility-api trims the hidden ". " joins, which Playwright's name
    // computation keeps, so the text is compared here and the name by e2e MR-1.
    expect(links.map((link) => link.textContent)).toEqual([
      `Second lesson. Fixture course. ${formatAttemptDate(PASSED_REMARK.startedAt, new Date())}. Пройдено. ${PASSED_REMARK.excerpt}`,
      `Second lesson. Fixture course. ${formatAttemptDate(FAILED_REMARK.startedAt, new Date())}. Не пройдено. ${FAILED_REMARK.excerpt}`,
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      deepLink(PASSED_REMARK),
      deepLink(FAILED_REMARK),
    ]);
    expect(
      links.map((link) => link.querySelector("[data-status]")?.getAttribute("data-status")),
    ).toEqual(["success", "destructive"]);
  });

  it("shows the empty text and no list when there is no remark", async () => {
    useCourseRoot(fixture.root);

    const main = await renderDashboard();

    const section = remarksSection(main);
    expect(within(section).getByText(mentorRemarksEmptyText)).toBeInTheDocument();
    expect(section.querySelector("ul")).toBeNull();
  });

  it("shows the error text with the info icon when the read fails, and the rest of the page as without the failure", async () => {
    useCourseRoot(fixture.root);
    useMentorRemarks({ kind: "failed" });

    const main = await renderDashboard();

    const section = remarksSection(main);
    const note = within(section).getByText(mentorRemarksErrorText).closest("p");
    expect(note?.querySelector('[data-status="info"]')).not.toBeNull();
    expect(section.querySelector("ul")).toBeNull();
    expect(screen.getByRole("region", { name: nextLessonHeading })).toBeInTheDocument();
    expect(within(main).getByRole("progressbar")).toBeInTheDocument();
    expect(within(program(main)).getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(
      Array.from(
        main.querySelectorAll('[aria-live], [role="status"], [role="alert"]'),
        (element) => element.id,
      ),
    ).toEqual(["dashboard-status"]);
  });

  it.each<[string, () => void]>([
    [
      "the course error",
      () => {
        rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
        breakFixtureModule();
        useCourseRoot(fixture.root);
      },
    ],
    ["the root error", () => useCourseRoot(missingRoot())],
    ["the empty state with no visible lesson", useOnlyCourseWithoutLessons],
  ])("renders no remarks section with %s", async (_state, arrange) => {
    arrange();
    useMentorRemarks(TWO_REMARKS);

    const main = await renderDashboard();

    expect(main.querySelector(`#${MENTOR_REMARKS_ID}`)).toBeNull();
  });

  it("does not read the remarks when the course root fails", async () => {
    useCourseRoot(missingRoot());
    useMentorRemarks(TWO_REMARKS);

    await renderDashboard();

    expect(mentorRemarksCalls()).toEqual([]);
  });

  it("reads the remarks once, for the session user over every listed course", async () => {
    useCourseRoot(fixture.root);
    useMentorRemarks(NO_MENTOR_REMARKS);

    await renderDashboard();

    expect(mentorRemarksCalls()).toEqual([
      { userId: SESSION.user.id, courseIds: [BROKEN_COURSE_ID, FIXTURE_COURSE_ID] },
    ]);
  });

  it("puts the remark links right after the last lesson line in the Tab order (AC10)", async () => {
    useCourseRoot(fixture.root);
    useMentorRemarks(TWO_REMARKS);

    const main = await renderDashboard();

    expect(tabOrder(main)).toEqual([
      startLessonLabel,
      myCoursesTitle,
      expect.stringContaining("01. First lesson"),
      expect.stringContaining("02. Second lesson"),
      expect.stringContaining(PASSED_REMARK.excerpt),
      expect.stringContaining(FAILED_REMARK.excerpt),
    ]);
  });

  it.each<[string, ProgressRead]>([
    ["the end Card", secondLessonRead("completed")],
    ["the progress error", { kind: "failed" }],
  ])("renders the section beside %s", async (_form, progress) => {
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    useCourseRoot(fixture.root);
    useStoredProgress(progress);
    useMentorRemarks(TWO_REMARKS);

    const main = await renderDashboard();

    expect(within(remarksSection(main)).getAllByRole("link")).toHaveLength(2);
  });
});

/** Renders the dashboard as a retried page at "/"; a test queues the retry's answer before the press. */
async function renderRetriedDashboard(): Promise<HTMLElement> {
  window.history.replaceState(null, "", "/");
  const page = await resolveServerTree(await DashboardPage());
  render(
    <DashboardMain>
      <RetriedPage initial={page} />
    </DashboardMain>,
  );
  return screen.getByRole("main");
}

async function pressRetry(main: HTMLElement): Promise<void> {
  const button = within(main).getByRole("button", { name: retryLabel });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(document.activeElement).toBe(button);
}

async function answerRetry(): Promise<void> {
  queueRetryAnswer(await resolveServerTree(await DashboardPage()));
}

describe("the dashboard retry (AC8)", () => {
  it("moves focus to the Card heading when the root reads after its error", async () => {
    useCourseRoot(missingRoot());
    const main = await renderRetriedDashboard();

    useCourseRoot(fixture.root);
    await answerRetry();
    await pressRetry(main);
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: nextLessonHeading }),
    );
  });

  it("moves focus to main when the course reads after its error and shows no Card", async () => {
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    breakFixtureModule();
    useCourseRoot(fixture.root);
    const main = await renderRetriedDashboard();

    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, THEORY_COURSE_ID);
    await answerRetry();
    await pressRetry(main);
    await releaseRetryAnswer();

    expect(screen.queryByRole("region", { name: nextLessonHeading })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it.each<[string, () => void, string]>([
    ["the root error", () => useCourseRoot(missingRoot()), "root-error-title"],
    [
      "the course error",
      () => {
        rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
        breakFixtureModule();
        useCourseRoot(fixture.root);
      },
      "course-error-title",
    ],
  ])(
    "focuses %s's own heading when the retry shows the same error again",
    async (_form, arrange, titleId) => {
      arrange();
      const main = await renderRetriedDashboard();

      await answerRetry();
      await pressRetry(main);
      await releaseRetryAnswer();

      expect(document.activeElement).toBe(document.getElementById(titleId));
    },
  );
});

describe("the dashboard layout around the page's loading state and content (#309, #334)", () => {
  it("keeps main, focus on main and the status element when the content replaces the loading state (#309, #334 AC73)", async () => {
    useThreeCourses();
    const { tree, reveal } = holdServerTree(await DashboardPage());
    const layout = await DashboardLayout({ children: tree, params: Promise.resolve({}) });
    await act(async () => {
      render(layout);
    });
    const main = screen.getByRole("main");
    expect(main.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    const status = main.querySelector("#dashboard-status");
    expect(status).not.toBeNull();
    const h1 = main.querySelector("h1");
    act(() => main.focus());
    expect(document.activeElement).toBe(main);

    await reveal();

    await screen.findByRole("link", { name: startLessonLabel });
    expect(screen.getByRole("main")).toBe(main);
    expect(document.activeElement).toBe(main);
    expect(main.querySelector("#dashboard-status")).toBe(status);
    expect(h1?.nextElementSibling).toBe(status);
    expect(main.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
});

// Under vitest's default 5 s test timeout, so a data part that never settles fails with this test's own message;
// an unheld fixture read settles within milliseconds.
const DATA_PART_DEADLINE_MS = 2_000;

class DataPartDeadlineError extends Error {
  constructor(ms: number) {
    super(`the dashboard's data part did not settle within ${ms} ms after its hold ended`);
    this.name = "DataPartDeadlineError";
  }
}

async function settlesWithin<T>(promise: Promise<T>, ms: number): Promise<T> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    deadline = setTimeout(() => reject(new DataPartDeadlineError(ms)), ms);
  });
  try {
    return await Promise.race([promise, expired]);
  } finally {
    clearTimeout(deadline);
  }
}

describe("the e2e read hold (#359)", () => {
  afterEach(() => {
    vi.useRealTimers();
    jar.clear();
    vi.mocked(cookies).mockClear();
    vi.mocked(requireSession).mockReset().mockResolvedValue(SESSION);
  });

  it("never reads the cookie with the switch unset", async () => {
    useCourseRoot(fixture.root);

    await renderDashboard();

    expect(cookies).not.toHaveBeenCalled();
  });

  it("asks for the session before it reads the read hold cookie", async () => {
    vi.stubEnv("ACADEMY_E2E_READ_HOLD", "1");
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", undefined);
    const sessionError = new Error("redirect to sign-in");
    vi.mocked(requireSession).mockRejectedValueOnce(sessionError);

    await expect(DashboardPage()).rejects.toBe(sessionError);

    expect(cookies).not.toHaveBeenCalled();
  });

  it("streams the shell at once and holds only the data part for the cookie's milliseconds", async () => {
    useCourseRoot(fixture.root);
    vi.stubEnv("ACADEMY_E2E_READ_HOLD", "1");
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", undefined);
    jar.set(READ_HOLD_COOKIE, "3000");
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const tick = (): Promise<"tick"> =>
      new Promise((resolve) => {
        setImmediate(() => resolve("tick"));
      });

    const page = DashboardPage();
    const firstToSettle = await Promise.race([page.then((): "page" => "page"), tick()]);
    // Checked before the page is awaited below: a page that holds would keep that await waiting on the faked timer.
    expect(firstToSettle).toBe("page");
    const data = resolveServerTree(await page);
    // One macrotask lets the data part read the cookie and arm its hold, the only faked timer the page starts. The
    // effect is what counts: the course root is not listed until that timer fires, and is listed once it has.
    await tick();
    expect(cookies).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(2999);
    expect(vi.getTimerCount()).toBe(1);
    expect(fsCalls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(vi.getTimerCount()).toBe(0);

    vi.useRealTimers();
    await expect(settlesWithin(data, DATA_PART_DEADLINE_MS)).resolves.toBeDefined();
    expect(fsCalls).toContain('listDirs ""');
  });
});
