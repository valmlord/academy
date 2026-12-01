import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import { nextLessonHeading, retryLabel } from "@/lib/copy";
import type { SessionData } from "@/lib/session-reader";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  makeBrokenCourseReadable,
  writeTheoryOnlyCourse,
} from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import DashboardPage from "./page";

// The dashboard's retries on the real page with the refresh answer held: where focus lands when a block's retry
// loads or fails again or the root error's retry loads, where the retry focus guard keeps it, and which course the
// Card shows after.

const SESSION: SessionData = {
  user: { id: "user-1", email: "learner@example.com" },
  session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
};

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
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

const FIXTURE_MODULE = `${FIXTURE_COURSE_ID}/00-basics/module.yaml`;
const UNPARSABLE_YAML = "id: [unclosed\n";

let fixture: CourseFixture;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  fixture = createCourseFixture();
});

afterEach(() => {
  takeAnyRetryFocus();
  fixture.remove();
});

/** Breaks `rel` and returns the step that writes its original text back. */
function breakFile(rel: string): () => void {
  const original = readFileSync(fixture.path(rel), "utf8");
  fixture.write(rel, UNPARSABLE_YAML);
  return () => fixture.write(rel, original);
}

async function renderDashboard(): Promise<void> {
  render(<RetriedPage initial={await DashboardPage()} />);
}

/** The dashboard after a link that stands in for the top bar, outside `main`. */
async function renderDashboardAfterOutsideLink(): Promise<HTMLElement> {
  render(
    <>
      <a href="/">Главная</a>
      <RetriedPage initial={await DashboardPage()} />
    </>,
  );
  return screen.getByRole("link", { name: "Главная" });
}

/** Queues the page as the fixture reads now; a retry's answer must be queued before its press. */
async function queueDashboard(): Promise<void> {
  queueRetryAnswer(await DashboardPage());
}

function main(): HTMLElement {
  return screen.getByRole("main");
}

function byId(id: string): HTMLElement {
  const element = main().querySelector<HTMLElement>(`#${id}`);
  if (element === null) throw new Error(`no element #${id} in main`);
  return element;
}

// By its label, not by counting sections: the Card is a section too.
function blockOf(courseId: string): HTMLElement {
  const block = main().querySelector<HTMLElement>(
    `section[aria-labelledby="course-${courseId}-heading"]`,
  );
  if (block === null) throw new Error(`no block for ${courseId}`);
  return block;
}

/** Presses the retry in `courseId`'s block, else the only one in main, and checks the press focused it. */
async function pressRetry(courseId?: string): Promise<void> {
  const scope = courseId === undefined ? main() : blockOf(courseId);
  const button = within(scope).getByRole("button", { name: retryLabel });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(document.activeElement).toBe(button);
}

function card(): HTMLElement | null {
  return screen.queryByRole("region", { name: nextLessonHeading });
}

/** Card before and after: broken-course reads and is the Card course, fixture-course's module fails. */
async function renderFixtureModuleBroken(): Promise<() => void> {
  makeBrokenCourseReadable(fixture);
  const restore = breakFile(FIXTURE_MODULE);
  useCourseRoot(fixture.root);
  await renderDashboard();
  return restore;
}

describe("the dashboard retry focus", () => {
  it.each<[string, () => Promise<string>, boolean]>([
    [
      "a Card before and after",
      async () => {
        const restore = await renderFixtureModuleBroken();
        restore();
        return FIXTURE_COURSE_ID;
      },
      true,
    ],
    [
      "no Card before or after",
      async () => {
        const courseId = "a-theory-course";
        rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
        rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
        writeTheoryOnlyCourse(fixture, courseId);
        const restore = breakFile(`${courseId}/course.yaml`);
        useCourseRoot(fixture.root);
        await renderDashboard();
        restore();
        return courseId;
      },
      false,
    ],
    [
      "no Card before and a Card after",
      async () => {
        rmSync(fixture.path(BROKEN_COURSE_ID), { recursive: true });
        const restore = breakFile(FIXTURE_MODULE);
        useCourseRoot(fixture.root);
        await renderDashboard();
        restore();
        return FIXTURE_COURSE_ID;
      },
      true,
    ],
  ])(
    "focuses the block's h2 when its retry loads the course with %s (AC84, RO1)",
    async (_case, arrange, hasCardAfter) => {
      const courseId = await arrange();
      await queueDashboard();

      await pressRetry(courseId);
      await releaseRetryAnswer();

      expect(document.activeElement).toBe(byId(`course-${courseId}-heading`));
      expect(card() !== null).toBe(hasCardAfter);
    },
  );

  it("focuses the block's error title when its retry fails again beside the Card (AC85, RO2)", async () => {
    await renderFixtureModuleBroken();
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId(`course-${FIXTURE_COURSE_ID}-error-title`));
  });

  it("focuses the Card heading when the root error's retry loads a Card (AC86, RO3)", async () => {
    useCourseRoot(path.join(fixture.root, "absent"));
    await renderDashboard();
    useCourseRoot(fixture.root);
    await queueDashboard();

    await pressRetry();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId("next-lesson-heading"));
  });

  it("focuses the first block's h2 when the root error's retry loads no Card (AC87, RO4)", async () => {
    useCourseRoot(path.join(fixture.root, "absent"));
    await renderDashboard();
    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, "z-theory-course");
    useCourseRoot(fixture.root);
    await queueDashboard();

    await pressRetry();
    await releaseRetryAnswer();

    expect(card()).toBeNull();
    expect(document.activeElement).toBe(byId(`course-${BROKEN_COURSE_ID}-heading`));
  });

  it("keeps focus on another block's link that the learner moved to before the block loads (AC82, RG2)", async () => {
    const restore = await renderFixtureModuleBroken();
    restore();
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    const link = within(blockOf(BROKEN_COURSE_ID)).getByRole("link", { name: "Broken course" });
    link.focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(link);
    expect(
      within(byId(`course-${FIXTURE_COURSE_ID}-heading`)).getByRole("link"),
    ).toBeInTheDocument();
  });

  it("moves focus from the block's own h2 to its error title when the retry fails again (AC82, RG2)", async () => {
    await renderFixtureModuleBroken();
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    byId(`course-${FIXTURE_COURSE_ID}-heading`).focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId(`course-${FIXTURE_COURSE_ID}-error-title`));
  });

  it("shows the Card of the first course with a next lesson after a block retry loads it (AC80, RR1)", async () => {
    useCourseRoot(fixture.root);
    await renderDashboard();
    makeBrokenCourseReadable(fixture);
    await queueDashboard();

    await pressRetry(BROKEN_COURSE_ID);
    await releaseRetryAnswer();

    const shown = screen.getByRole("region", { name: nextLessonHeading });
    expect(within(shown).getByText("Broken course")).toBeInTheDocument();
  });
});

describe("the dashboard retry focus judged before the result renders", () => {
  it("keeps focus on a link outside main that the learner moved to before the block loads (AC81)", async () => {
    makeBrokenCourseReadable(fixture);
    const restore = breakFile(FIXTURE_MODULE);
    useCourseRoot(fixture.root);
    const outside = await renderDashboardAfterOutsideLink();
    restore();
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    outside.focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(outside);
    expect(
      within(byId(`course-${FIXTURE_COURSE_ID}-heading`)).getByRole("link"),
    ).toBeInTheDocument();
  });

  it("focuses the h2 of the block whose focused module row the re-read removed (AC81, AC91 stand-in, FB1)", async () => {
    const restore = await renderFixtureModuleBroken();
    restore();
    breakFile(`${BROKEN_COURSE_ID}/course.yaml`);
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    within(blockOf(BROKEN_COURSE_ID))
      .getByRole("link", { name: /Only module/ })
      .focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId(`course-${BROKEN_COURSE_ID}-heading`));
    expect(byId(`course-${BROKEN_COURSE_ID}-error-title`)).toBeInTheDocument();
  });

  it.each<[string, string, () => void]>([
    [
      "G3a renamed",
      "fixture-renamed",
      () => {
        rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
        writeTheoryOnlyCourse(fixture, "fixture-renamed");
      },
    ],
    [
      "G3b removed",
      BROKEN_COURSE_ID,
      () => {
        rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
      },
    ],
  ])(
    "focuses the block in the retried block's place when the retried course is %s (AC92, FB2)",
    async (row, expectedCourseId, change) => {
      await renderFixtureModuleBroken();
      change();
      await queueDashboard();

      await pressRetry(FIXTURE_COURSE_ID);
      await releaseRetryAnswer();

      expect(document.activeElement).toBe(byId(`course-${expectedCourseId}-heading`));
    },
  );

  it("focuses the first block's h2 when the re-read removes the Card with its focused link (AC96, FB6)", async () => {
    makeBrokenCourseReadable(fixture);
    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, "z-theory-course");
    const restore = breakFile("z-theory-course/course.yaml");
    useCourseRoot(fixture.root);
    await renderDashboard();
    restore();
    breakFile(`${BROKEN_COURSE_ID}/course.yaml`);
    await queueDashboard();

    await pressRetry("z-theory-course");
    const shownCard = card();
    if (shownCard === null) throw new Error("no Card before the retry");
    within(shownCard).getByRole("link").focus();
    await releaseRetryAnswer();

    expect(card()).toBeNull();
    expect(document.activeElement).toBe(byId(`course-${BROKEN_COURSE_ID}-heading`));
  });

  it("focuses the root error title when a block's retry finds the course root unreadable (AC97, FB7)", async () => {
    await renderFixtureModuleBroken();
    useCourseRoot(path.join(fixture.root, "absent"));
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId("root-error-title"));
  });
});
