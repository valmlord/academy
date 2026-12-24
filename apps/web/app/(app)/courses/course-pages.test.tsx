import { render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckBarSlot, readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  breadcrumbLabel,
  checksHeading,
  checksTabLabel,
  courseErrorTitle,
  lessonTabsLabel,
  moduleNavigationLabel,
  quizRetryLabel,
  railProgressLabel,
  runChecksLabel,
  stepLinkLabels,
  stepNextLabel,
  stepTitle,
  taskTabLabel,
} from "@/lib/copy";
import { findLesson } from "@/lib/course/view";
import type { CheckView } from "@/lib/progress/check-state";
import { requireSession } from "@/lib/session";
import type { SessionData } from "@/lib/session-reader";
import { idleState, stateResult } from "@/test/check-bar-machine";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  VISIBLE_CHECK_TITLE,
} from "@/test/course-fixture";
import { courseServerFake, fsCalls, useCourseRoot } from "@/test/course-server-fake";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import { stepCheckState } from "@/test/lesson-steps-fixtures";
import type { AttemptSpec } from "@/test/progress-facts";
import { ordinaryQuizOf } from "@/test/quiz-step-page";
import { railTexts } from "@/test/rail-texts";
import CatalogPage from "../(frame)/courses/[courseId]/page";
import AppLayout from "../layout";
import LessonPage from "./[courseId]/lessons/[lessonId]/page";
import PracticePage from "./[courseId]/lessons/[lessonId]/practice/page";
import QuizPage from "./[courseId]/lessons/[lessonId]/quiz/page";
import TheoryPage from "./[courseId]/lessons/[lessonId]/theory/page";

// The catalog, the bare lesson URL and the lesson's step pages over a two-course fixture root, through the real
// per-course read (ADR-0009 item 8): an id that names no course is not found and opens no course file, a failing
// course shows the course error, the readable course beside it renders or, at the bare lesson URL, redirects.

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
// One object, as Next's own: the quiz publishes a callback that depends on it.
const { router } = vi.hoisted(() => ({
  router: { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() },
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => router,
}));
// An async server component, which a client render cannot run; the lesson text has its own tests.
vi.mock("@/components/lesson/lesson-text", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/lesson/lesson-text")>()),
  LessonText: () => <p>task text</p>,
}));
// Its server actions reach the auth and workspace clients; the fixture's lesson under test has no workspace.
vi.mock("@/components/environment/environment-region", () => ({ EnvironmentRegion: () => null }));
vi.mock("@/components/lesson-steps/step-idle-watch", () => ({ StepIdleWatch: () => null }));
// The same for the check bar, whose server part reads the check state through those actions.
vi.mock("@/components/check-bar/check-bar-slot", () => ({
  CheckBarSlot: vi.fn(() => null),
  readFirstCheckState: vi.fn(async () => null),
}));
// PG5 runs the real server part. Its marker throws outside Next's bundler, and its reads are the
// real ones over a database query that fails.
// The history read fails through a fn of its own, because PG5 counts the calls of the first.
vi.mock("server-only", () => ({}));
const failingQuery = vi.hoisted(() => vi.fn(() => Promise.reject(new Error("no database"))));
const failingHistoryQuery = vi.hoisted(() => vi.fn(() => Promise.reject(new Error("no database"))));
vi.mock("@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions", async () => {
  const { createCheckReads, lookupCheckTarget } = await import("@/lib/check-run/reads");
  const { getCourseById } = await import("@/lib/course/server");
  const { getSession } = await import("@/lib/session");
  const reads = createCheckReads({
    lookupTarget: (...ids) => lookupCheckTarget(getCourseById, ...ids),
    readState: failingQuery,
    readAttempt: failingQuery,
    readHistory: failingHistoryQuery,
    log: () => undefined,
  });
  return {
    readLessonCheckState: (courseId: unknown, lessonId: unknown) =>
      reads.readCheckState(getSession, courseId, lessonId),
    readLessonAttemptHistory: (courseId: unknown, lessonId: unknown) =>
      reads.readAttemptHistory(getSession, courseId, lessonId),
    startLessonCheck: vi.fn(),
    sendQuizAnswers: vi.fn(),
    checkQuizQuestion: vi.fn(),
    restartQuiz: vi.fn(),
    readLessonQuiz: vi.fn(async () => ordinaryQuizOf()),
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

function quizProps(): PageProps<"/courses/[courseId]/lessons/[lessonId]/quiz"> {
  return {
    params: Promise.resolve({ courseId: FIXTURE_COURSE_ID, lessonId: SECOND_LESSON_ID }),
    searchParams: Promise.resolve({}),
  };
}

function catalogProps(courseId: string): PageProps<"/courses/[courseId]"> {
  return { params: Promise.resolve({ courseId }), searchParams: Promise.resolve({}) };
}

function lessonProps(
  courseId: string,
  lessonId = FIRST_LESSON_ID,
  query: Record<string, string | string[]> = {},
): PageProps<"/courses/[courseId]/lessons/[lessonId]"> {
  return {
    params: Promise.resolve({ courseId, lessonId }),
    searchParams: Promise.resolve(query),
  };
}

function theoryProps(courseId: string): PageProps<"/courses/[courseId]/lessons/[lessonId]/theory"> {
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

// What redirect() throws (next/dist/client/components/redirect.js getRedirectError): Next answers a document
// request with its status and `Location`.
const REDIRECT_DIGEST = /^NEXT_REDIRECT;(?:replace|push);(.+);(\d{3});$/;

async function thrownBy(act: () => Promise<unknown>): Promise<unknown> {
  try {
    await act();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** The `Location` and status of the redirect the bare page throws; fails the test on anything else. */
async function redirectOf(
  props: PageProps<"/courses/[courseId]/lessons/[lessonId]">,
): Promise<{ location: string; status: number }> {
  const error = await thrownBy(() => LessonPage(props));
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
  const match = REDIRECT_DIGEST.exec(digest);
  if (match === null) throw new Error(`the bare page threw no redirect: ${String(error)}`);
  return { location: match[1] ?? "", status: Number(match[2]) };
}

describe.each([
  {
    page: "catalog",
    render: (courseId: string): Promise<ReactElement> => CatalogPage(catalogProps(courseId)),
    renderReadable: (courseId: string): Promise<ReactElement> =>
      CatalogPage(catalogProps(courseId)),
    heading: "Fixture course",
  },
  {
    page: "lesson",
    // The bare lesson URL: not found and the course error are its own answers; a readable course redirects, so the
    // readable rows render the step page it reaches.
    render: (courseId: string): Promise<ReactElement> => LessonPage(lessonProps(courseId)),
    renderReadable: (courseId: string): Promise<ReactElement> => TheoryPage(theoryProps(courseId)),
    heading: stepTitle("theory", "First lesson"),
  },
])("the $page page", ({ render: renderPage, renderReadable, heading }) => {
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
    render(await renderReadable(FIXTURE_COURSE_ID));

    expect(screen.getByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
    expect(document.title).toBe(heading);
  });

  // #337: Next's route announcer speaks document.title, or the document's first h1 when the title is
  // empty, so the first h1 under the layout holds the exact title text (not the normalised name) and
  // both say the same.
  it.each([
    ["the readable course", FIXTURE_COURSE_ID, renderReadable],
    ["the failing course", BROKEN_COURSE_ID, renderPage],
  ])(
    "gives the first h1 under the layout the text of its title for %s (#337)",
    async (_, courseId, renderIt) => {
      const page = await renderIt(courseId);
      render(await AppLayout({ children: page, params: Promise.resolve({}) }));

      expect(document.querySelector("h1")?.textContent).toBe(document.title);
    },
  );
});

describe("the bare lesson URL", () => {
  const ATTEMPT_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const BARE_PATH = `/courses/${FIXTURE_COURSE_ID}/lessons/${SECOND_LESSON_ID}`;

  afterEach(() => {
    vi.mocked(readFirstCheckState).mockResolvedValue(null);
  });

  /** second-lesson's check state with its quiz passed, through the real evaluation. */
  async function useQuizPassed(): Promise<void> {
    const course = await courseServerFake.getCourseById(FIXTURE_COURSE_ID);
    if (course.kind !== "course") throw new Error(`fixture course read as ${course.kind}`);
    const lesson = findLesson(course.tree, SECOND_LESSON_ID)?.node.lesson;
    if (lesson === undefined) throw new Error("fixture has no second-lesson");
    const attempts: AttemptSpec[] = [
      { results: [{ checkId: "quiz-check", kind: "quiz", status: "passed" }] },
    ];
    vi.mocked(readFirstCheckState).mockResolvedValue({
      kind: "state",
      state: stepCheckState(lesson, { attempts }),
    });
  }

  it("answers 307 to the theory step of a lesson not started", async () => {
    expect(await redirectOf(lessonProps(FIXTURE_COURSE_ID, SECOND_LESSON_ID))).toEqual({
      location: `${BARE_PATH}/theory`,
      status: 307,
    });
  });

  it("answers 307 to the practice step once the quiz is passed", async () => {
    await useQuizPassed();

    expect(await redirectOf(lessonProps(FIXTURE_COURSE_ID, SECOND_LESSON_ID))).toEqual({
      location: `${BARE_PATH}/practice`,
      status: 307,
    });
  });

  it.each<[string, Record<string, string | string[]>, string]>([
    [
      "keeps ?tab=checks and an attempt id",
      { tab: "checks", attempt: ATTEMPT_ID },
      `/practice?tab=checks&attempt=${ATTEMPT_ID}`,
    ],
    [
      "drops an attempt that is no attempt id",
      { tab: "checks", attempt: "../x?y=1" },
      "/practice?tab=checks",
    ],
    ["drops an attempt beside any other tab", { tab: "task", attempt: ATTEMPT_ID }, "/practice"],
    [
      "drops a repeated attempt",
      { tab: "checks", attempt: [ATTEMPT_ID, ATTEMPT_ID] },
      "/practice?tab=checks",
    ],
    ["maps ?tab=quiz to the quiz step", { tab: "quiz" }, "/quiz"],
    ["ignores a repeated tab", { tab: ["checks", "checks"] }, "/theory"],
    ["carries no other parameter", { tab: "task", next: "https://example.com" }, "/practice"],
  ])("%s in the redirect target", async (_, query, target) => {
    const { location } = await redirectOf(lessonProps(FIXTURE_COURSE_ID, SECOND_LESSON_ID, query));

    expect(location).toBe(`${BARE_PATH}${target}`);
  });

  it("falls back to the derived step when the lesson lacks the step ?tab= names", async () => {
    const { location } = await redirectOf(
      lessonProps(FIXTURE_COURSE_ID, FIRST_LESSON_ID, { tab: "checks", attempt: ATTEMPT_ID }),
    );

    expect(location).toBe(`/courses/${FIXTURE_COURSE_ID}/lessons/${FIRST_LESSON_ID}/theory`);
  });

  it.each<[string, Record<string, string | string[]>, string]>([
    [
      "a tab and an attempt id",
      { tab: "checks", attempt: ATTEMPT_ID },
      `?tab=checks&attempt=${ATTEMPT_ID}`,
    ],
    [
      "no attempt that is no attempt id",
      { tab: "checks", attempt: "x&next=//evil" },
      "?tab=checks",
    ],
    ["no tab no step maps", { tab: "x/../../admin" }, ""],
    ["no other parameter", { ref: "dash", tab: "quiz" }, "?tab=quiz"],
  ])("returns to sign-in with %s only", async (_, query, search) => {
    await thrownBy(() => LessonPage(lessonProps(FIXTURE_COURSE_ID, SECOND_LESSON_ID, query)));

    expect(requireSession).toHaveBeenLastCalledWith(`${BARE_PATH}${search}`);
  });

  it.each(["no-such-lesson", "draft-lesson"])("is not found for %s", async (lessonId) => {
    const error = await thrownBy(() => LessonPage(lessonProps(FIXTURE_COURSE_ID, lessonId)));

    expect(isNotFoundSignal(error)).toBe(true);
  });
});

describe("the theory step's breadcrumb", () => {
  // The "/" must wrap with the crumb it leads (#474), which jsdom cannot lay out; what it can pin is the
  // structure that makes it so. The li count goes first: on the old markup, with a separator li between the
  // items, it is the assertion that fails.
  it('keeps three list items and opens the second and third with a hidden "/" beside the crumb, not inside it', async () => {
    render(await TheoryPage(theoryProps(FIXTURE_COURSE_ID)));

    const nav = screen.getByRole("navigation", { name: breadcrumbLabel });
    const crumbs = within(nav);
    expect(nav.querySelectorAll("li")).toHaveLength(3);
    expect(nav.querySelectorAll("li[aria-hidden]")).toHaveLength(0);
    const items = crumbs.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    const links = crumbs.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Fixture course",
      "Basics",
      "First lesson",
    ]);
    expect(nav.querySelector("[aria-current]")).toBeNull();
    expect(items[0]?.querySelector('[aria-hidden="true"]')).toBeNull();
    for (const [index, text] of [
      [1, "/Basics"],
      [2, "/First lesson"],
    ] as const) {
      const separator = items[index]?.firstElementChild;
      expect(separator?.getAttribute("aria-hidden")).toBe("true");
      expect(separator?.textContent).toBe("/");
      expect(links[index]?.contains(separator ?? null)).toBe(false);
      expect(items[index]?.textContent).toBe(text);
    }
  });
});

describe("the quiz step's rail", () => {
  it("draws the rail's controls in one order, in the header and in the rail", async () => {
    render(await QuizPage(quizProps()));

    const inOrder = [
      stepNextLabel,
      `${moduleNavigationLabel} ${stepLinkLabels.quiz}`,
      `${railProgressLabel} 0 / 1`,
      quizRetryLabel,
    ].join("");
    expect(railTexts()).toEqual({ header: inOrder, rail: inOrder });
  });
});

describe("the quiz step's Далее", () => {
  it("is the enabled filled link to the practice in every copy with the quiz untouched", async () => {
    render(await QuizPage(quizProps()));

    const links = screen.getAllByRole("link", { name: stepNextLabel });
    // The step header's copy and the rail's; the step end shows none before a result.
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        `/courses/${FIXTURE_COURSE_ID}/lessons/${SECOND_LESSON_ID}/practice`,
      );
      expect(link).toHaveAttribute("data-variant", "default");
      expect(link).not.toHaveAttribute("aria-disabled");
    }
  });
});

describe("the practice step's tabs", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  function practiceProps(
    lessonId: string,
    tab: string,
  ): PageProps<"/courses/[courseId]/lessons/[lessonId]/practice"> {
    return {
      params: Promise.resolve({ courseId: FIXTURE_COURSE_ID, lessonId }),
      searchParams: Promise.resolve({ tab }),
    };
  }

  // As on a request, the page's search params and the browser URL hold the same query; the path stays the
  // mocked usePathname's, so the tabs see the URL naming the page rendered.
  async function openPractice(lessonId: string, tab: string): Promise<void> {
    window.history.replaceState(null, "", `/?tab=${tab}`);
    render(await PracticePage(practiceProps(lessonId, tab)));
  }

  function lessonTabs(): { names: (string | null)[]; selected: string | null } {
    const list = within(screen.getByRole("tablist", { name: lessonTabsLabel }));
    return {
      names: list.getAllByRole("tab").map((tab) => tab.textContent),
      selected: list.getByRole("tab", { selected: true }).textContent,
    };
  }

  function practiceState(checks: CheckView[] = []): CheckStateResult {
    return stateResult({ ...idleState(), checks });
  }

  it("PG2 opens the checks tab and its heading from ?tab=checks (AC4)", async () => {
    vi.mocked(readFirstCheckState).mockResolvedValueOnce(practiceState());

    await openPractice(SECOND_LESSON_ID, "checks");

    // The fixture lesson's quiz has its own step page, so the tab list holds no quiz tab.
    expect(lessonTabs()).toEqual({
      names: [taskTabLabel, checksTabLabel],
      selected: checksTabLabel,
    });
    expect(screen.getByRole("heading", { level: 2, name: checksHeading })).toHaveAttribute(
      "id",
      "checks-heading",
    );
    expect(requireSession).toHaveBeenLastCalledWith(
      `/courses/${FIXTURE_COURSE_ID}/lessons/${SECOND_LESSON_ID}/practice?tab=checks`,
    );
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
    const initial = practiceState([check]);
    vi.mocked(readFirstCheckState).mockClear();
    vi.mocked(readFirstCheckState).mockResolvedValueOnce(initial);

    await openPractice(SECOND_LESSON_ID, "checks");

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

  it("PG5 keeps the tabs and shows the load error of the check bar when the check-state query of a lesson with a quiz throws", async () => {
    const slot = await vi.importActual<typeof import("@/components/check-bar/check-bar-slot")>(
      "@/components/check-bar/check-bar-slot",
    );
    vi.mocked(readFirstCheckState).mockImplementationOnce(slot.readFirstCheckState);
    vi.mocked(CheckBarSlot).mockImplementationOnce(slot.CheckBarSlot);

    await openPractice(SECOND_LESSON_ID, "task");

    expect(failingQuery).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      stepTitle("practice", "Second lesson"),
    );
    expect(lessonTabs()).toEqual({
      names: [taskTabLabel, checksTabLabel],
      selected: taskTabLabel,
    });
    expect(screen.getByText("task text")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: runChecksLabel })).toBeInTheDocument();
  });
});
