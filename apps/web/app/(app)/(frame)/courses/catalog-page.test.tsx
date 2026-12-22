import { rmSync } from "node:fs";
import type { LessonProgressStatus } from "@academy/db";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { headers } from "next/headers";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import {
  courseErrorTitle,
  lessonInProgressLabel,
  lessonNotPassedLabel,
  lessonNotStartedLabel,
  lessonPassedLabel,
  nextLessonHeading,
  noModuleLessonsMessage,
  notFoundTitle,
  outcomesHeading,
  prerequisiteNotePrefix,
  progressUnavailableTitle,
  retryLabel,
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
import { progressServerFake, useStoredProgress } from "@/test/progress-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import AppLayout from "../../layout";
import NotFound from "../../not-found";
import CatalogPage from "./[courseId]/page";

// The course page (design/pages/catalog, A525-15) over the fixture root: the module sections, the lesson lines with
// their status, next marker and prerequisite note, the progress forms, and the retry focus guard under the real
// (app) layout (catalog AC8).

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
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/app/(app)/actions", () => ({ signOutAction: vi.fn() }));

const FIRST_LESSON_ID = "first-lesson";
const SECOND_LESSON_ID = "second-lesson";
const BASICS = "00. Basics";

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

// The li of a lesson line in the "00. Basics" section, found by the line link's href.
function lessonItem(lessonId: string): HTMLElement {
  const section = screen.getByRole("region", { name: BASICS });
  const href = `/courses/${FIXTURE_COURSE_ID}/lessons/${lessonId}`;
  const item = section.querySelector(`a[data-slot="item"][href="${href}"]`)?.closest("li");
  if (!(item instanceof HTMLElement)) throw new Error(`no lesson line for ${lessonId}`);
  return item;
}

function lineLink(lessonId: string): HTMLElement {
  const link = lessonItem(lessonId).querySelector('a[data-slot="item"]');
  if (!(link instanceof HTMLElement)) throw new Error(`no line link for ${lessonId}`);
  return link;
}

describe("the catalog page's module sections", () => {
  // Literals, not the helpers' output: a changed template must turn this red. The heading id is also built
  // on its own by FragmentFocus, so it is a contract between two files.
  it("titles each lesson line by number and title and gives the module heading the id FragmentFocus looks up", async () => {
    await renderCatalog();

    expect(screen.getByRole("heading", { level: 2, name: BASICS })).toHaveAttribute(
      "id",
      "basics-heading",
    );
    const section = within(screen.getByRole("region", { name: BASICS }));
    expect(section.getByText("01. First lesson", { exact: true })).toBeInTheDocument();
    expect(section.getByText("02. Second lesson", { exact: true })).toBeInTheDocument();
  });

  it("puts each module in a section whose id is the module id, with its lessons in a list named by the h2", async () => {
    const main = await renderCatalog();

    const sections = Array.from(main.querySelectorAll("section"));
    expect(sections.map((section) => section.id)).toEqual(["basics", "later"]);
    expect(within(main).getByRole("list", { name: BASICS })).toBeInTheDocument();
    expect(within(sections[1] as HTMLElement).getByText(noModuleLessonsMessage)).toBeVisible();
  });

  it("closes Чему научитесь on load and opens the module's outcomes on a press, only where the module has them", async () => {
    await renderCatalog();

    const triggers = screen.getAllByRole("button", { name: outcomesHeading });
    expect(triggers).toHaveLength(1);
    const [trigger] = triggers as [HTMLElement];
    const list = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(list).not.toBeVisible();

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(list).toBeVisible();
    expect(list).toHaveTextContent("Knows the basics.");
  });

  it("names no module status and no other courses (A525-15)", async () => {
    const main = await renderCatalog();

    expect(main.querySelector('[data-slot="badge"]:not([data-variant="default"])')).toBeNull();
    expect(
      within(main)
        .getAllByRole("region")
        .map((region) => region.id),
    ).toEqual(["basics", "later"]);
  });
});

describe("the catalog page over stored progress", () => {
  it.each<[LessonProgressStatus | null, string, string]>([
    [null, lessonNotStartedLabel, "muted"],
    ["in-progress", lessonInProgressLabel, "partial"],
    ["completed", lessonPassedLabel, "success"],
    ["not-passed", lessonNotPassedLabel, "destructive"],
  ])(
    "on a lesson stored as %s shows the label %s beside its %s icon, both inside the link",
    async (row, label, icon) => {
      await renderCatalog(storedRead(row === null ? [] : [[FIRST_LESSON_ID, row]]));

      const link = lineLink(FIRST_LESSON_ID);
      expect(link).toHaveTextContent(label);
      expect(link.querySelector("svg[data-status]")).toHaveAttribute("data-status", icon);
    },
  );

  it("marks the rule-8 next lesson, and only it, with Следующий урок", async () => {
    await renderCatalog();

    expect(lineLink(SECOND_LESSON_ID)).toHaveTextContent(nextLessonHeading);
    expect(lineLink(FIRST_LESSON_ID)).not.toHaveTextContent(nextLessonHeading);
  });

  it("shows the prerequisite note on the next lesson although the missing lesson is right above it", async () => {
    await renderCatalog(storedRead([[FIRST_LESSON_ID, "not-passed"]]));

    const note = lessonItem(SECOND_LESSON_ID).querySelector("p");
    expect(note?.textContent).toBe(`${prerequisiteNotePrefix}First lesson`);
    expect(note?.querySelector("a")).toHaveAttribute(
      "href",
      `/courses/${FIXTURE_COURSE_ID}/lessons/${FIRST_LESSON_ID}`,
    );
  });

  it("leaves a completed prerequisite out of the note, and drops the note when none is left (AC5)", async () => {
    const main = await renderCatalog(storedRead([[FIRST_LESSON_ID, "completed"]]));

    expect(lessonItem(SECOND_LESSON_ID).querySelector("p")).toBeNull();
    expect(main).not.toHaveTextContent(prerequisiteNotePrefix.trim());
  });

  it("labels the course bar by its course line", async () => {
    await renderCatalog(storedRead([[SECOND_LESSON_ID, "completed"]]));

    expect(screen.getByRole("progressbar")).toHaveAccessibleName("Пройдено уроков: 1 из 1");
  });

  it('shows "Прогресс недоступен" once in the header, with no status, marker or note, and keeps every line a link (AC2, AC5)', async () => {
    const main = await renderCatalog({ kind: "failed" });

    const notes = within(main).getAllByText(progressUnavailableTitle);
    expect(notes).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    for (const lessonId of [FIRST_LESSON_ID, SECOND_LESSON_ID]) {
      const item = lessonItem(lessonId);
      expect(item.querySelector('svg[data-status], [data-slot="item-actions"], p')).toBeNull();
      expect(item.querySelector("a")).toHaveAttribute(
        "href",
        `/courses/${FIXTURE_COURSE_ID}/lessons/${lessonId}`,
      );
    }
  });

  it("reads the stored progress of the session's user", async () => {
    vi.mocked(requireSession).mockResolvedValueOnce({
      ...SESSION,
      user: { ...SESSION.user, id: "user-2" },
    });
    const spy = vi.spyOn(progressServerFake, "getStoredProgress");
    onTestFinished(() => spy.mockRestore());

    await renderCatalog();

    expect(spy).toHaveBeenCalledWith("user-2");
    expect(spy).toHaveBeenCalledTimes(1);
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
