import { mkdirSync, rmSync } from "node:fs";
import type { LessonProgressStatus } from "@academy/db";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { CheckBarSlot, readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import { QUIZ_CHECK_BAR_HEADING_ID } from "@/components/lesson/quiz-check-bar";
import {
  brandName,
  breadcrumbLabel,
  checkRegionHeading,
  checksHeading,
  checksTabLabel,
  courseErrorTitle,
  homeTitle,
  lessonTabsLabel,
  m0LessonNote,
  moduleAvailableLabel,
  modulePreparingLabel,
  noCountedCheckNote,
  otherCoursesHeading,
  prerequisiteNotePrefix,
  progressUnavailableTitle,
  quizTabLabel,
  retryLabel,
  runChecksLabel,
  takeQuizLabel,
  taskTabLabel,
  theoryTabLabel,
} from "@/lib/copy";
import { CourseRootReadError } from "@/lib/course/errors";
import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import type { CheckView } from "@/lib/progress/check-state";
import type { ProgressRead } from "@/lib/progress/stored-progress";
import { requireSession } from "@/lib/session";
import type { SessionData } from "@/lib/session-reader";
import { idleState, stateResult } from "@/test/check-bar-machine";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  makeBrokenCourseReadable,
  makeSecondLessonQuizOnly,
  makeSecondLessonUncounted,
  VISIBLE_CHECK_TITLE,
} from "@/test/course-fixture";
import { courseServerFake, fsCalls, useCourseRoot } from "@/test/course-server-fake";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import { progressServerFake, useStoredProgress } from "@/test/progress-server-fake";
import CatalogPage from "../(frame)/courses/[courseId]/page";
import AppLayout from "../layout";
import LessonPage from "./[courseId]/lessons/[lessonId]/page";

// The catalog and lesson pages over a two-course fixture root, through the real per-course
// read (ADR-0009 item 8): an id that names no course is not found and opens no course file, a failing course
// shows the course error, the readable course beside it renders. Then the layout's top bar, which reads no course.

const SESSION: SessionData = {
  user: { id: "user-1", email: "learner@example.com", name: "Learner" },
  session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
};

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
// Without it the catalog's progress read would reach the real database, fail and draw AC9.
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
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
// An async server component, which a client render cannot run; the lesson text has its own tests.
vi.mock("@/components/lesson/lesson-text", () => ({
  LessonText: ({ kind }: { kind: string }) => <p>{`${kind} text`}</p>,
}));
// Its server actions reach the auth and workspace clients; the fixture's lesson under test has no workspace.
vi.mock("@/components/environment/environment-region", () => ({ EnvironmentRegion: () => null }));
// The same for the check bar, whose server part reads the check state through those actions.
vi.mock("@/components/check-bar/check-bar-slot", () => ({
  CheckBarSlot: vi.fn(() => null),
  readFirstCheckState: vi.fn(async () => null),
}));
// PG5 runs the real server part. Its marker throws outside Next's bundler, and its reads are the
// real ones over a database query that fails.
vi.mock("server-only", () => ({}));
const failingQuery = vi.hoisted(() => vi.fn(() => Promise.reject(new Error("no database"))));
vi.mock("@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions", async () => {
  const { createCheckReads, lookupCheckTarget } = await import("@/lib/check-run/reads");
  const { getCourseById } = await import("@/lib/course/server");
  const { getSession } = await import("@/lib/session");
  const reads = createCheckReads({
    lookupTarget: (...ids) => lookupCheckTarget(getCourseById, ...ids),
    readState: failingQuery,
    readAttempt: failingQuery,
    log: () => undefined,
  });
  return {
    readLessonCheckState: (courseId: unknown, lessonId: unknown) =>
      reads.readCheckState(getSession, courseId, lessonId),
    startLessonCheck: vi.fn(),
    // The quiz read reaches the database; null is the panel's load error, which QP-load covers.
    readLessonQuiz: vi.fn(async () => null),
    sendQuizAnswers: vi.fn(),
  };
});
vi.mock("../actions", () => ({ signOutAction: vi.fn() }));

const FIRST_LESSON_ID = "first-lesson";
const SECOND_LESSON_ID = "second-lesson";
// The four request ids of the per-course read's form and lookup steps, with the file calls each may make.
const UNKNOWN_IDS: [string, string[]][] = [
  ["A B", []],
  ["..", []],
  ["../course-b", []],
  ["no-such-course", ['listDirs ""']],
];

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
});

afterEach(() => {
  fixture.remove();
});

function catalogProps(courseId: string): PageProps<"/courses/[courseId]"> {
  return { params: Promise.resolve({ courseId }), searchParams: Promise.resolve({}) };
}

function lessonProps(courseId: string): PageProps<"/courses/[courseId]/lessons/[lessonId]"> {
  return {
    params: Promise.resolve({ courseId, lessonId: FIRST_LESSON_ID }),
    searchParams: Promise.resolve({}),
  };
}

// What notFound() throws: Next renders the not-found boundary with status 404 for it.
function isNotFoundSignal(error: unknown): boolean {
  return (
    error instanceof Error && "digest" in error && error.digest === "NEXT_HTTP_ERROR_FALLBACK;404"
  );
}

async function thrownBy(act: () => Promise<unknown>): Promise<unknown> {
  try {
    await act();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe.each([
  {
    page: "catalog",
    render: (courseId: string): Promise<ReactElement> => CatalogPage(catalogProps(courseId)),
    heading: "Fixture course",
  },
  {
    page: "lesson",
    render: (courseId: string): Promise<ReactElement> => LessonPage(lessonProps(courseId)),
    heading: "First lesson",
  },
])("the $page page", ({ render: renderPage, heading }) => {
  it.each(UNKNOWN_IDS)("is not found for %s and opens only %o", async (courseId, files) => {
    const error = await thrownBy(() => renderPage(courseId));

    expect(isNotFoundSignal(error)).toBe(true);
    expect(fsCalls).toEqual(files);
  });

  it("shows the course error for the failing course", async () => {
    render(await renderPage(BROKEN_COURSE_ID));

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(courseErrorTitle);
    expect(document.title).toBe(courseErrorTitle);
  });

  it("renders the readable course beside the failing one", async () => {
    render(await renderPage(FIXTURE_COURSE_ID));

    expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
    expect(document.title).toBe(heading);
  });

  // #337: Next's route announcer speaks document.title, or the document's first h1 when the title is
  // empty, so the first h1 under the layout holds the exact title text (not the normalised name) and
  // both say the same.
  it.each([FIXTURE_COURSE_ID, BROKEN_COURSE_ID])(
    "gives the first h1 under the layout the text of its title for %s (#337)",
    async (courseId) => {
      const page = await renderPage(courseId);
      render(await AppLayout({ children: page, params: Promise.resolve({}) }));

      expect(document.querySelector("h1")?.textContent).toBe(document.title);
    },
  );
});

describe("the catalog's other courses", () => {
  async function renderCatalog(courseId: string): Promise<void> {
    render(await CatalogPage(catalogProps(courseId)));
  }

  function otherCourseLinks(): { name: string | null; href: string | null }[] {
    const section = screen.getByRole("region", { name: otherCoursesHeading });
    return within(section)
      .getAllByRole("link")
      .map((link) => ({ name: link.textContent, href: link.getAttribute("href") }));
  }

  it("ends the catalog with the other course, named by its id when its course.yaml claims another id", async () => {
    await renderCatalog(FIXTURE_COURSE_ID);

    expect(screen.getAllByRole("region").at(-1)).toHaveAccessibleName(otherCoursesHeading);
    expect(otherCourseLinks()).toEqual([
      { name: BROKEN_COURSE_ID, href: `/courses/${BROKEN_COURSE_ID}` },
    ]);
  });

  it("names a readable other course by its title", async () => {
    makeBrokenCourseReadable(fixture);

    await renderCatalog(FIXTURE_COURSE_ID);

    expect(otherCourseLinks()).toEqual([
      { name: "Broken course", href: `/courses/${BROKEN_COURSE_ID}` },
    ]);
  });

  it("opens only course.yaml of the other course, although it reads in full", async () => {
    makeBrokenCourseReadable(fixture);

    await renderCatalog(FIXTURE_COURSE_ID);

    expect(fsCalls.filter((call) => call.includes('"broken-course'))).toEqual([
      'readText "broken-course/course.yaml"',
    ]);
  });

  it("names the other course by its id when its course.yaml is missing", async () => {
    makeBrokenCourseReadable(fixture);
    rmSync(fixture.path("broken-course/course.yaml"));

    await renderCatalog(FIXTURE_COURSE_ID);

    expect(otherCourseLinks()).toEqual([
      { name: BROKEN_COURSE_ID, href: `/courses/${BROKEN_COURSE_ID}` },
    ]);
  });

  it("follows the course error of a failing course, after its retry button", async () => {
    await renderCatalog(BROKEN_COURSE_ID);

    const main = screen.getByRole("main");
    expect(
      within(main)
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual([courseErrorTitle, otherCoursesHeading]);
    expect(
      Array.from(main.querySelectorAll("a[href], button")).map((element) => element.textContent),
    ).toEqual([retryLabel, "Fixture course"]);
  });

  it("is absent when the root cannot be read, although the listing holds another course", async () => {
    vi.spyOn(courseServerFake, "getCourseById").mockResolvedValueOnce({
      kind: "root-failure",
      error: new CourseRootReadError(".", "missing"),
    });

    await renderCatalog(FIXTURE_COURSE_ID);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(courseErrorTitle);
    expect(screen.queryByRole("heading", { name: otherCoursesHeading })).toBeNull();
  });

  it("is absent when the other-course listing fails after the course read", async () => {
    vi.spyOn(courseServerFake, "getOtherCourses").mockResolvedValueOnce({
      kind: "root-failure",
      error: new CourseRootReadError(".", "missing"),
    });

    await renderCatalog(FIXTURE_COURSE_ID);

    expect(screen.getByRole("heading", { level: 1, name: "Fixture course" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: otherCoursesHeading })).toBeNull();
  });

  it("is absent with one course, and a directory not in the course id form gets no link", async () => {
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    mkdirSync(fixture.path("Not A Course"));

    await renderCatalog(FIXTURE_COURSE_ID);

    expect(screen.getByRole("heading", { level: 1, name: "Fixture course" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: otherCoursesHeading })).toBeNull();
  });
});

describe("the catalog page's module sections", () => {
  // Literals, not the helpers' output: a changed template must turn this red. The heading id is also built
  // on its own by FragmentFocus, so it is a contract between two files.
  it("titles each lesson row by number and title and gives the module heading the id FragmentFocus looks up", async () => {
    render(await CatalogPage(catalogProps(FIXTURE_COURSE_ID)));

    expect(screen.getByRole("heading", { level: 2, name: "00. Basics" })).toHaveAttribute(
      "id",
      "basics-heading",
    );
    const section = within(screen.getByRole("region", { name: "00. Basics" }));
    expect(section.getByText("01. First lesson", { exact: true })).toBeInTheDocument();
    expect(section.getByText("02. Second lesson", { exact: true })).toBeInTheDocument();
  });
});

describe("the catalog page over stored progress", () => {
  afterEach(() => {
    useStoredProgress(FIRST_RUN_PROGRESS);
  });

  const storedRead = (rows: [string, LessonProgressStatus][]): ProgressRead => ({
    kind: "read",
    progress: new Map([[FIXTURE_COURSE_ID, new Map(rows)]]),
  });

  async function renderCatalog(progress: ProgressRead): Promise<HTMLElement> {
    useStoredProgress(progress);
    render(await CatalogPage(catalogProps(FIXTURE_COURSE_ID)));
    return screen.getByRole("main");
  }

  // The li of a lesson row in the "00. Basics" section, found by the row link's href.
  function lessonItem(lessonId: string): HTMLElement {
    const section = screen.getByRole("region", { name: "00. Basics" });
    const href = `/courses/${FIXTURE_COURSE_ID}/lessons/${lessonId}`;
    const row = section.querySelector(`a[data-slot="item"][href="${href}"]`);
    const item = row?.closest("li");
    if (!(item instanceof HTMLElement)) throw new Error(`no catalog row for lesson ${lessonId}`);
    return item;
  }

  function badgesOf(element: HTMLElement): (string | null)[][] {
    return Array.from(element.querySelectorAll('[data-slot="badge"]')).map((badge) => [
      badge.textContent,
      badge.getAttribute("data-variant"),
      badge.getAttribute("data-tone"),
      badge.querySelector("svg[data-status]")?.getAttribute("data-status") ?? null,
    ]);
  }

  // The first row (no row stored) pins the first-run Badge and was green before this change too;
  // the other three guard the status table. Each name prints the expected [text, data-variant,
  // data-tone, icon].
  it.each<[LessonProgressStatus | null, (string | null)[], string[]]>([
    [null, ["Не начат", "outline", "muted", null], []],
    ["in-progress", ["В процессе", "secondary", null, null], []],
    [
      "completed",
      ["Пройден", "success", null, "success"],
      ["bg-success", "text-success-foreground"],
    ],
    [
      "not-passed",
      ["Не пройден", "outline", "destructive", "destructive"],
      ["text-destructive", "border-destructive"],
    ],
  ])(
    "on a lesson stored as %s shows the status Badge %j (AC3, AC7)",
    async (row, badge, classes) => {
      await renderCatalog(storedRead(row === null ? [] : [[FIRST_LESSON_ID, row]]));

      const rowLink = lessonItem(FIRST_LESSON_ID).querySelector('a[data-slot="item"]');
      if (!(rowLink instanceof HTMLElement)) throw new Error("no first-lesson row link");
      expect(badgesOf(rowLink)).toEqual([badge]);
      if (classes.length > 0) {
        expect(rowLink.querySelector('[data-slot="badge"]')).toHaveClass(...classes);
      }
    },
  );

  it("leaves a completed prerequisite out of the note, and drops the note when none is left (AC5)", async () => {
    const main = await renderCatalog(storedRead([[FIRST_LESSON_ID, "completed"]]));

    expect(lessonItem(SECOND_LESSON_ID).querySelector("p")).toBeNull();
    expect(main).not.toHaveTextContent("Сначала пройдите");
  });

  it("keeps a not-passed prerequisite in the note (AC5, #state-failed-lesson)", async () => {
    await renderCatalog(
      storedRead([
        [FIRST_LESSON_ID, "not-passed"],
        [SECOND_LESSON_ID, "in-progress"],
      ]),
    );

    const second = lessonItem(SECOND_LESSON_ID);
    const note = second.querySelector("p");
    expect(note?.textContent).toBe(`${prerequisiteNotePrefix}First lesson`);
    expect(note?.querySelector("a")).toHaveAttribute(
      "href",
      `/courses/${FIXTURE_COURSE_ID}/lessons/${FIRST_LESSON_ID}`,
    );
    expect(badgesOf(second).map(([text]) => text)).toEqual(["В процессе"]);
  });

  it('shows "Прогресс недоступен" once under the description, with no status Badge and no prerequisite note, and keeps every row a link (AC9)', async () => {
    const main = await renderCatalog({ kind: "failed" });

    const notes = within(main).getAllByText(progressUnavailableTitle);
    expect(notes).toHaveLength(1);
    const line = notes[0]?.closest("p");
    expect(line?.previousElementSibling).toHaveTextContent("A course for tests.");
    expect(line?.querySelector('svg[data-status="info"]')).not.toBeNull();
    expect(line?.querySelector("button")).toBeNull();
    for (const lessonId of [FIRST_LESSON_ID, SECOND_LESSON_ID]) {
      const item = lessonItem(lessonId);
      expect(item.querySelector('[data-slot="badge"], [data-slot="item-actions"]')).toBeNull();
      expect(item.querySelector("a")).toHaveAttribute(
        "href",
        `/courses/${FIXTURE_COURSE_ID}/lessons/${lessonId}`,
      );
    }
    expect(main).not.toHaveTextContent("Сначала пройдите");
    expect(within(main).getAllByText(moduleAvailableLabel).length).toBeGreaterThan(0);
    expect(within(main).getAllByText(modulePreparingLabel).length).toBeGreaterThan(0);
  });

  it("reads the stored progress of the session's user", async () => {
    vi.mocked(requireSession).mockResolvedValueOnce({
      ...SESSION,
      user: { ...SESSION.user, id: "user-2" },
    });
    const spy = vi.spyOn(progressServerFake, "getStoredProgress");
    onTestFinished(() => spy.mockRestore());

    await renderCatalog(FIRST_RUN_PROGRESS);

    expect(spy).toHaveBeenCalledWith("user-2");
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("the lesson page's breadcrumb", () => {
  it("names the course crumb by the course title and links both crumbs into the URL's course", async () => {
    render(await LessonPage(lessonProps(FIXTURE_COURSE_ID)));

    const crumbs = within(screen.getByRole("navigation", { name: breadcrumbLabel }));
    expect(crumbs.getByRole("link", { name: "Fixture course" })).toHaveAttribute(
      "href",
      `/courses/${FIXTURE_COURSE_ID}`,
    );
    expect(crumbs.getByRole("link", { name: "Basics" })).toHaveAttribute(
      "href",
      `/courses/${FIXTURE_COURSE_ID}#basics`,
    );
  });

  // The "/" must wrap with the crumb it leads (#474), which jsdom cannot lay out; what it can pin is the
  // structure that makes it so. The li count goes first: on the old markup, with a separator li between the
  // items, it is the assertion that fails.
  it('keeps three list items and opens the second and third with a hidden "/" beside the crumb, not inside it', async () => {
    render(await LessonPage(lessonProps(FIXTURE_COURSE_ID)));

    const nav = screen.getByRole("navigation", { name: breadcrumbLabel });
    const crumbs = within(nav);
    expect(nav.querySelectorAll("li")).toHaveLength(3);
    expect(nav.querySelectorAll("li[aria-hidden]")).toHaveLength(0);
    const items = crumbs.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(crumbs.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Fixture course",
      "Basics",
    ]);
    const current = nav.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("First lesson");
    expect(items[2]?.contains(current)).toBe(true);
    expect(items[0]?.querySelector('[aria-hidden="true"]')).toBeNull();
    const crumbOf = [crumbs.getByRole("link", { name: "Basics" }), current];
    for (const [index, text] of [
      [1, "/Basics"],
      [2, "/First lesson"],
    ] as const) {
      const separator = items[index]?.firstElementChild;
      expect(separator?.getAttribute("aria-hidden")).toBe("true");
      expect(separator?.textContent).toBe("/");
      expect(crumbOf[index - 1]?.contains(separator ?? null)).toBe(false);
      expect(items[index]?.textContent).toBe(text);
    }
  });
});

describe("the lesson page's tabs and line", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  function tabProps(
    lessonId: string,
    tab: string,
  ): PageProps<"/courses/[courseId]/lessons/[lessonId]"> {
    return {
      params: Promise.resolve({ courseId: FIXTURE_COURSE_ID, lessonId }),
      searchParams: Promise.resolve({ tab }),
    };
  }

  function lessonTabs(): { names: (string | null)[]; selected: string | null } {
    const list = within(screen.getByRole("tablist", { name: lessonTabsLabel }));
    return {
      names: list.getAllByRole("tab").map((tab) => tab.textContent),
      selected: list.getByRole("tab", { selected: true }).textContent,
    };
  }

  it("PG1 opens theory for ?tab=checks with no environment, and no checks tab", async () => {
    render(await LessonPage(tabProps(FIRST_LESSON_ID, "checks")));

    expect(lessonTabs()).toEqual({
      names: [theoryTabLabel, taskTabLabel],
      selected: theoryTabLabel,
    });
    expect(screen.getByText(m0LessonNote)).toBeInTheDocument();
    expect(screen.queryByText(noCountedCheckNote)).toBeNull();
    expect(screen.queryByRole("region", { name: checkRegionHeading })).toBeNull();
  });

  it("PG6 renders a quiz-only lesson with no Окружение and a Проверка region holding only Пройти квиз on Теория", async () => {
    makeSecondLessonQuizOnly(fixture);
    vi.mocked(CheckBarSlot).mockClear();
    vi.mocked(readFirstCheckState).mockClear();

    render(await LessonPage(tabProps(SECOND_LESSON_ID, "theory")));

    expect(lessonTabs()).toEqual({
      names: [theoryTabLabel, taskTabLabel, quizTabLabel],
      selected: theoryTabLabel,
    });
    expect(document.querySelector("main")).toHaveAttribute("data-environment", "none");
    expect(document.querySelector('[data-pane="environment"]')).toBeNull();
    expect(CheckBarSlot).not.toHaveBeenCalled();
    expect(readFirstCheckState).not.toHaveBeenCalled();
    const bar = screen.getByRole("region", { name: checkRegionHeading });
    expect(
      within(bar)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([takeQuizLabel]);
  });

  it("PG7 drops the Проверка region after Квиз is selected, and Пройти квиз selects Квиз, writes ?tab=quiz and focuses the quiz heading", async () => {
    makeSecondLessonQuizOnly(fixture);
    render(await LessonPage(tabProps(SECOND_LESSON_ID, "task")));
    const bar = screen.getByRole("region", { name: checkRegionHeading });

    fireEvent.click(within(bar).getByRole("button", { name: takeQuizLabel }));

    expect(lessonTabs().selected).toBe(quizTabLabel);
    expect(new URL(window.location.href).searchParams.get("tab")).toBe("quiz");
    expect(screen.getByRole("heading", { level: 2, name: "Quiz check" })).toHaveFocus();
    expect(screen.queryByRole("region", { name: checkRegionHeading })).toBeNull();
  });

  it("PG-seed server HTML of a quiz-only lesson with ?tab=quiz holds no Проверка region", async () => {
    makeSecondLessonQuizOnly(fixture);

    const onQuiz = renderToStaticMarkup(await LessonPage(tabProps(SECOND_LESSON_ID, "quiz")));
    const onTheory = renderToStaticMarkup(await LessonPage(tabProps(SECOND_LESSON_ID, "theory")));

    const labelledByBar = `aria-labelledby="${QUIZ_CHECK_BAR_HEADING_ID}"`;
    expect(onTheory).toContain(takeQuizLabel);
    expect(onTheory).toContain(labelledByBar);
    expect(onQuiz).not.toContain(takeQuizLabel);
    expect(onQuiz).not.toContain(labelledByBar);
  });

  it("PG2 opens the checks tab and its heading from ?tab=checks (AC4)", async () => {
    render(await LessonPage(tabProps(SECOND_LESSON_ID, "checks")));

    // The fixture lesson has a quiz check, so its tab list ends with Квиз (#36).
    expect(lessonTabs()).toEqual({
      names: [theoryTabLabel, taskTabLabel, checksTabLabel, quizTabLabel],
      selected: checksTabLabel,
    });
    expect(screen.getByRole("heading", { level: 2, name: checksHeading })).toHaveAttribute(
      "id",
      "checks-heading",
    );
    expect(screen.queryByText(noCountedCheckNote)).toBeNull();
    expect(screen.queryByText(m0LessonNote)).toBeNull();
    expect(requireSession).toHaveBeenLastCalledWith(
      `/courses/${FIXTURE_COURSE_ID}/lessons/${SECOND_LESSON_ID}?tab=checks`,
    );
  });

  it("PG3 shows the AC103 line and no checks tab when no check is counted", async () => {
    makeSecondLessonUncounted(fixture);

    render(await LessonPage(tabProps(SECOND_LESSON_ID, "checks")));

    expect(lessonTabs()).toEqual({
      names: [theoryTabLabel, taskTabLabel],
      selected: theoryTabLabel,
    });
    const note = screen.getByText(noCountedCheckNote);
    expect(note.tabIndex, "not focusable").toBe(-1);
    expect(
      note.closest('[aria-live], [role="status"], [role="alert"]'),
      "not inside a live region",
    ).toBeNull();
    expect(screen.queryByText(m0LessonNote)).toBeNull();
  });

  it("PG4 draws the check rows from the one read it also hands to the check bar (#445)", async () => {
    const check: CheckView = {
      checkId: "run-check",
      kind: "command",
      title: VISIBLE_CHECK_TITLE,
      timeoutSec: 60,
      isCounted: true,
      spendsTokens: false,
      maxSpendUsd: null,
      failedCount: 0,
      attemptLimit: null,
      mentorAfter: null,
      hasPassed: false,
      isClosed: false,
      isInNextRun: true,
      latestResult: null,
    };
    const initial = stateResult({ ...idleState(), checks: [check] });
    vi.mocked(readFirstCheckState).mockClear();
    vi.mocked(readFirstCheckState).mockResolvedValueOnce(initial);

    render(await LessonPage(tabProps(SECOND_LESSON_ID, "checks")));

    expect(document.querySelector("[data-check-row='run-check']")).toHaveTextContent(
      VISIBLE_CHECK_TITLE,
    );
    expect(vi.mocked(CheckBarSlot).mock.lastCall?.[0].initial).toBe(initial);
    expect(readFirstCheckState).toHaveBeenCalledTimes(1);
    expect(readFirstCheckState).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: FIXTURE_COURSE_ID,
        lessonId: SECOND_LESSON_ID,
      }),
    );
  });

  it("PG5 keeps the lesson text and the run button when the check-state query throws (B28)", async () => {
    const slot = await vi.importActual<typeof import("@/components/check-bar/check-bar-slot")>(
      "@/components/check-bar/check-bar-slot",
    );
    vi.mocked(readFirstCheckState).mockImplementationOnce(slot.readFirstCheckState);
    vi.mocked(CheckBarSlot).mockImplementationOnce(slot.CheckBarSlot);

    render(await LessonPage(tabProps(SECOND_LESSON_ID, "theory")));

    expect(failingQuery).toHaveBeenCalledTimes(1);
    expect(screen.getByText("theory text")).toBeVisible();
    expect(screen.getByRole("button", { name: runChecksLabel })).toBeInTheDocument();
  });
});

describe("the (app) layout", () => {
  async function banner(): Promise<HTMLElement> {
    render(await AppLayout({ children: null, params: Promise.resolve({}) }));
    return screen.getByRole("banner");
  }

  it("links the brand and the home page only, and opens no course file", async () => {
    const top = await banner();

    expect(
      within(top)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([brandName, homeTitle]);
    expect(fsCalls).toEqual([]);
  });
});
