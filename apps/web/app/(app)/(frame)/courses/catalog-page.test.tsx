import { rmSync } from "node:fs";
import type { LessonProgressStatus } from "@academy/db";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { headers } from "next/headers";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import {
  courseErrorTitle,
  moduleInProgressMark,
  moduleNotStartedMark,
  nextLessonMark,
  noModuleLessonsMessage,
  notFoundTitle,
  practicePassedMark,
  programHeading,
  progressUnavailableTitle,
  retryLabel,
  stepLinkLabels,
} from "@/lib/copy";
import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import { PATHNAME_HEADER } from "@/lib/next-path";
import type { ProgressRead } from "@/lib/progress/stored-progress";
import { requireSession } from "@/lib/session";
import type { SessionData } from "@/lib/session-reader";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  makeBrokenCourseReadable,
} from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import {
  NO_CHECK_MARKS,
  progressServerFake,
  useCheckMarks,
  useStoredProgress,
} from "@/test/progress-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import AppLayout from "../../layout";
import NotFound from "../../not-found";
import CatalogPage from "./[courseId]/page";

// The course page (design/pages/catalog, A764-13) over the fixture root: the program with its module dialogs, the
// progress forms, and the retry focus guard under the real (app) layout (catalog AC7).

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
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: refreshRetriedPage, push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/app/(app)/actions", () => ({ signOutAction: vi.fn() }));

const SECOND_LESSON_ID = "second-lesson";

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
  vi.mocked(headers).mockResolvedValue(new Headers());
});

afterEach(() => {
  fixture.remove();
  takeAnyRetryFocus();
  useStoredProgress(FIRST_RUN_PROGRESS);
  useCheckMarks(NO_CHECK_MARKS);
});

function catalogPage(courseId: string): Promise<ReactElement> {
  return CatalogPage({ params: Promise.resolve({ courseId }), searchParams: Promise.resolve({}) });
}

const storedRead = (rows: [string, LessonProgressStatus][]): ProgressRead => ({
  kind: "read",
  progress: new Map([[FIXTURE_COURSE_ID, new Map(rows)]]),
});

async function renderCatalog(progress: ProgressRead = FIRST_RUN_PROGRESS): Promise<HTMLElement> {
  useStoredProgress(progress);
  render(await catalogPage(FIXTURE_COURSE_ID));
  return screen.getByRole("main");
}

/** The dialog that the module's button opens. */
function openModule(name: string): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name }));
  return screen.getByRole("dialog");
}

function lessonNames(dialog: HTMLElement): (string | null)[] {
  return within(dialog)
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent);
}

describe("the catalog page's program", () => {
  it("shows the header, then one list of modules: a button per ready module, plain text for one being prepared", async () => {
    const main = await renderCatalog();

    const [title, program] = within(main).getAllByRole("heading");
    expect([title?.textContent, program?.textContent]).toEqual(["Fixture course", programHeading]);
    const items = within(within(main).getByRole("list", { name: programHeading })).getAllByRole(
      "listitem",
    );
    expect(items.map((item) => item.textContent)).toEqual([
      `Basics${moduleNotStartedMark}`,
      `Later${noModuleLessonsMessage}`,
    ]);
    expect(items.map((item) => within(item).queryAllByRole("button").length)).toEqual([1, 0]);
    expect(within(main).queryByRole("link")).toBeNull();
  });

  // Literals: the ids are what `/courses/<courseId>#<moduleId>` leads to.
  it.each([
    ["basics", "button"],
    ["later", "title"],
  ])("focuses the module on an arrival with #%s: its %s", async (moduleId, _what) => {
    window.history.replaceState(null, "", `#${moduleId}`);
    // jsdom has no scrollIntoView.
    const scrolled = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: scrolled,
    });
    onTestFinished(() => {
      window.history.replaceState(null, "", "/");
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });

    await renderCatalog();

    expect(document.activeElement).toBe(document.getElementById(`${moduleId}-heading`));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("hides the modules on a press of the heading's button and keeps the list its aria-controls names", async () => {
    await renderCatalog();
    const collapse = screen.getByRole("button", { name: programHeading });
    const body = document.getElementById(collapse.getAttribute("aria-controls") ?? "");
    expect(collapse).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(collapse);

    expect(collapse).toHaveAttribute("aria-expanded", "false");
    expect(body).toBeInTheDocument();
    expect(body).not.toBeVisible();
  });

  it("opens a module's dialog with its lessons and marks the course's next one", async () => {
    await renderCatalog();

    const dialog = openModule(`Basics${moduleNotStartedMark}`);

    expect(lessonNames(dialog)).toEqual(["First lesson", `Second lesson${nextLessonMark}`]);
  });
});

describe("the catalog page over stored progress", () => {
  it("shows the learner's marks on the step dots of the dialog", async () => {
    const checkMark = { checkId: "run-check", checkKind: "command", mark: "passed" } as const;
    useCheckMarks({
      kind: "read",
      marks: new Map([[FIXTURE_COURSE_ID, new Map([[SECOND_LESSON_ID, [checkMark]]])]]),
    });
    await renderCatalog(storedRead([[SECOND_LESSON_ID, "in-progress"]]));

    const dialog = openModule(`Basics${moduleInProgressMark}`);

    expect(
      within(dialog)
        .getAllByRole("link")
        .slice(-2)
        .map((link) => link.textContent),
    ).toEqual([stepLinkLabels.quiz, `${stepLinkLabels.practice}${practicePassedMark}`]);
  });

  it("labels the course bar by its course line", async () => {
    await renderCatalog(storedRead([[SECOND_LESSON_ID, "completed"]]));

    expect(screen.getByRole("progressbar")).toHaveAccessibleName("Пройдено уроков: 1 из 1");
  });

  it('shows "Прогресс недоступен" once in the header and no module state or next lesson (AC2)', async () => {
    const main = await renderCatalog({ kind: "failed" });

    expect(within(main).getAllByText(progressUnavailableTitle)).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(lessonNames(openModule("Basics"))).toEqual(["First lesson", "Second lesson"]);
  });

  it("reads the stored progress and the marks of the session's user", async () => {
    vi.mocked(requireSession).mockResolvedValueOnce({
      ...SESSION,
      user: { ...SESSION.user, id: "user-2" },
    });
    const reads = [
      vi.spyOn(progressServerFake, "getStoredProgress"),
      vi.spyOn(progressServerFake, "getCheckMarks"),
    ];
    onTestFinished(() => {
      for (const read of reads) read.mockRestore();
    });

    await renderCatalog();

    expect(reads.map((read) => read.mock.calls)).toEqual([[["user-2"]], [["user-2"]]]);
  });
});

/** Renders the page under the (app) layout at `pathname` and checks it shows the course error. */
async function renderRetried(pathname: string, page: ReactElement): Promise<void> {
  window.history.replaceState(null, "", pathname);
  render(
    await AppLayout({ children: <RetriedPage initial={page} />, params: Promise.resolve({}) }),
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(courseErrorTitle);
}

/** Presses the retry, whose answer `queueRetryAnswer` has set, and checks the press focused the button. */
async function pressRetry(): Promise<void> {
  const button = within(screen.getByRole("main")).getByRole("button", { name: retryLabel });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(document.activeElement).toBe(button);
}

function userMenuButton(): HTMLElement {
  return within(screen.getByRole("banner")).getByRole("button", { name: SESSION.user.email });
}

describe("the catalog retry focus guard", () => {
  const brokenPath = `/courses/${BROKEN_COURSE_ID}`;

  beforeEach(async () => {
    await renderRetried(brokenPath, await catalogPage(BROKEN_COURSE_ID));
  });

  it("moves focus to the course h1 when the course loads and focus stayed on Повторить", async () => {
    makeBrokenCourseReadable(fixture);
    queueRetryAnswer(await catalogPage(BROKEN_COURSE_ID));
    await pressRetry();

    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Broken course" }),
    );
  });

  it("moves focus to the error h1 when the course fails again and focus stayed on Повторить", async () => {
    queueRetryAnswer(await catalogPage(BROKEN_COURSE_ID));
    await pressRetry();

    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: courseErrorTitle }),
    );
  });

  it("keeps focus in the top bar when the course loads", async () => {
    makeBrokenCourseReadable(fixture);
    queueRetryAnswer(await catalogPage(BROKEN_COURSE_ID));
    await pressRetry();

    userMenuButton().focus();
    await releaseRetryAnswer();

    expect(screen.getByRole("heading", { level: 1, name: "Broken course" })).toBeInTheDocument();
    expect(document.activeElement).toBe(userMenuButton());
  });

  it("keeps focus in the top bar when the course fails again", async () => {
    queueRetryAnswer(await catalogPage(BROKEN_COURSE_ID));
    await pressRetry();

    userMenuButton().focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(userMenuButton());
  });

  it("moves focus to the course h1 when focus moved to main itself before the course loads", async () => {
    makeBrokenCourseReadable(fixture);
    queueRetryAnswer(await catalogPage(BROKEN_COURSE_ID));
    await pressRetry();

    screen.getByRole("main").focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Broken course" }),
    );
  });

  it("focuses the not-found h1 after a catalog retry that ends on not-found, although focus moved to the top bar", async () => {
    rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
    vi.mocked(headers).mockResolvedValue(new Headers({ [PATHNAME_HEADER]: brokenPath }));
    queueRetryAnswer(await NotFound());
    await pressRetry();

    userMenuButton().focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: notFoundTitle }),
    );
  });
});
