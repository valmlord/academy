import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardMain } from "@/components/dashboard/frame";
import { takeAnyRetryFocus } from "@/components/retry-button";
import { courseErrorTitle, nextLessonHeading, retryLabel, rootErrorTitle } from "@/lib/copy";
import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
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
import { useStoredProgress } from "@/test/progress-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { resolveServerTree } from "@/test/server-tree";
import DashboardPage from "./page";

// The dashboard's retries on the real page with the refresh answer held: where focus lands when a block's retry
// loads or fails again or the root error's retry loads, where the retry focus guard keeps it, and which course the
// Card shows after.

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

const FIXTURE_MODULE = `${FIXTURE_COURSE_ID}/00-basics/module.yaml`;
const UNPARSABLE_YAML = "id: [unclosed\n";

let fixture: CourseFixture;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  fixture = createCourseFixture();
  vi.stubEnv("ACADEMY_E2E_READ_HOLD", undefined);
});

afterEach(() => {
  takeAnyRetryFocus();
  fixture.remove();
  vi.unstubAllEnvs();
  useStoredProgress(FIRST_RUN_PROGRESS);
});

/** Breaks `rel` and returns the step that writes its original text back. */
function breakFile(rel: string): () => void {
  const original = readFileSync(fixture.path(rel), "utf8");
  fixture.write(rel, UNPARSABLE_YAML);
  return () => fixture.write(rel, original);
}

async function renderDashboard(): Promise<void> {
  render(
    <DashboardMain>
      <RetriedPage initial={await resolveServerTree(await DashboardPage())} />
    </DashboardMain>,
  );
}

/** The dashboard after a link that stands in for the top bar, outside `main`. */
async function renderDashboardAfterOutsideLink(): Promise<HTMLElement> {
  render(
    <>
      <a href="/">Главная</a>
      <DashboardMain>
        <RetriedPage initial={await resolveServerTree(await DashboardPage())} />
      </DashboardMain>
    </>,
  );
  return screen.getByRole("link", { name: "Главная" });
}

/** Queues the page as the fixture reads now; a retry's answer must be queued before its press. */
async function queueDashboard(): Promise<void> {
  queueRetryAnswer(await resolveServerTree(await DashboardPage()));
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

describe("the dashboard progress retry", () => {
  /** broken-course's Card and the progress error (ES3): progress cannot be read. */
  async function renderProgressFailed(): Promise<void> {
    makeBrokenCourseReadable(fixture);
    useCourseRoot(fixture.root);
    useStoredProgress({ kind: "failed" });
    await renderDashboard();
  }

  it("focuses the Card heading when the progress retry loads progress (AC89, RO6)", async () => {
    await renderProgressFailed();
    useStoredProgress(FIRST_RUN_PROGRESS);
    await queueDashboard();

    await pressRetry();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId("next-lesson-heading"));
  });

  it("focuses the progress error's h2 when the progress retry fails again (AC90, RO7)", async () => {
    await renderProgressFailed();
    await queueDashboard();

    await pressRetry();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(byId("progress-unavailable-heading"));
  });
});

// broken-course's own module: with its course.yaml readable, breaking it fails the course with the title known.
const BROKEN_MODULE = `${BROKEN_COURSE_ID}/00-only/module.yaml`;

function statusText(): string | null {
  return byId("dashboard-status").textContent;
}

function runPendingTimers(): void {
  act(() => {
    vi.runOnlyPendingTimers();
  });
}

/**
 * A1's walk up to the answer's commit: fixture-course loads, broken-course breaks meanwhile with its title known.
 * Returns the step that restores broken-course's module.
 */
async function walkToOtherBroke(): Promise<() => void> {
  const restoreFixture = await renderFixtureModuleBroken();
  restoreFixture();
  const restoreBroken = breakFile(BROKEN_MODULE);
  await queueDashboard();
  await pressRetry(FIXTURE_COURSE_ID);
  await releaseRetryAnswer();
  return restoreBroken;
}

describe("the dashboard status container after a retry (AN1)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("announces a course that broke meanwhile one task after the focus move (AC83, AN1)", async () => {
    await walkToOtherBroke();

    expect(document.activeElement).toBe(byId(`course-${FIXTURE_COURSE_ID}-heading`));
    expect(statusText()).toBe("");
    runPendingTimers();
    expect(statusText()).toBe(`${courseErrorTitle}: Broken course`);
  });

  // The focus target after the release proves the re-read committed, so the empty text is not a missed commit.
  it.each<[string, () => Promise<string | undefined>, string]>([
    [
      "a RO1 Card before and after",
      async () => {
        const restore = await renderFixtureModuleBroken();
        restore();
        return FIXTURE_COURSE_ID;
      },
      `course-${FIXTURE_COURSE_ID}-heading`,
    ],
    [
      "b RO2 the course fails again",
      async () => {
        await renderFixtureModuleBroken();
        return FIXTURE_COURSE_ID;
      },
      `course-${FIXTURE_COURSE_ID}-error-title`,
    ],
    [
      "c RO3 the root error loads",
      async () => {
        useCourseRoot(path.join(fixture.root, "absent"));
        await renderDashboard();
        makeBrokenCourseReadable(fixture);
        useCourseRoot(fixture.root);
        return undefined;
      },
      "next-lesson-heading",
    ],
    [
      "d RO5 the root error fails again",
      async () => {
        useCourseRoot(path.join(fixture.root, "absent"));
        await renderDashboard();
        return undefined;
      },
      "root-error-title",
    ],
    [
      "e FB7 the root became unreadable",
      async () => {
        await renderFixtureModuleBroken();
        useCourseRoot(path.join(fixture.root, "absent"));
        return FIXTURE_COURSE_ID;
      },
      "root-error-title",
    ],
    [
      "f FB2 the retried course was removed",
      async () => {
        await renderFixtureModuleBroken();
        rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
        return FIXTURE_COURSE_ID;
      },
      `course-${BROKEN_COURSE_ID}-heading`,
    ],
    [
      "g FB2 the retried course was renamed",
      async () => {
        await renderFixtureModuleBroken();
        rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
        writeTheoryOnlyCourse(fixture, "fixture-renamed");
        return FIXTURE_COURSE_ID;
      },
      "course-fixture-renamed-heading",
    ],
    [
      "h another course still fails as before",
      async () => {
        const restore = breakFile(FIXTURE_MODULE);
        useCourseRoot(fixture.root);
        await renderDashboard();
        restore();
        return FIXTURE_COURSE_ID;
      },
      `course-${FIXTURE_COURSE_ID}-heading`,
    ],
  ])("announces nothing when %s (AN1, AC83)", async (_case, arrange, focusTargetId) => {
    const courseId = await arrange();
    await queueDashboard();

    await pressRetry(courseId);
    await releaseRetryAnswer();
    expect(document.activeElement).toBe(byId(focusTargetId));
    runPendingTimers();

    expect(statusText()).toBe("");
  });

  it("announces a newly broken course beside a retried course that fails again (AN1)", async () => {
    await renderFixtureModuleBroken();
    breakFile(BROKEN_MODULE);
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    await releaseRetryAnswer();
    runPendingTimers();

    expect(document.activeElement).toBe(byId(`course-${FIXTURE_COURSE_ID}-error-title`));
    expect(statusText()).toBe(`${courseErrorTitle}: Broken course`);
  });

  it("announces the root error when focus did not land on its title (AN1)", async () => {
    await renderFixtureModuleBroken();
    useCourseRoot(path.join(fixture.root, "absent"));
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    const focus = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(() => undefined);
    try {
      await releaseRetryAnswer();
    } finally {
      focus.mockRestore();
    }
    expect(document.activeElement).toBe(document.body);
    runPendingTimers();

    expect(statusText()).toBe(rootErrorTitle);
  });

  it("announces a newly broken course when the learner moved focus outside main (AN1, RG1)", async () => {
    makeBrokenCourseReadable(fixture);
    const restore = breakFile(FIXTURE_MODULE);
    useCourseRoot(fixture.root);
    const outside = await renderDashboardAfterOutsideLink();
    restore();
    breakFile(BROKEN_MODULE);
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    outside.focus();
    await releaseRetryAnswer();
    runPendingTimers();

    expect(document.activeElement).toBe(outside);
    expect(statusText()).toBe(`${courseErrorTitle}: Broken course`);
  });

  it("announces the root error when the learner moved focus outside main (AN1, RG1)", async () => {
    makeBrokenCourseReadable(fixture);
    const restore = breakFile(FIXTURE_MODULE);
    useCourseRoot(fixture.root);
    const outside = await renderDashboardAfterOutsideLink();
    restore();
    useCourseRoot(path.join(fixture.root, "absent"));
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    outside.focus();
    await releaseRetryAnswer();
    runPendingTimers();

    expect(document.activeElement).toBe(outside);
    expect(statusText()).toBe(rootErrorTitle);
  });

  it("announces each error block the root error's retry shows (AN1, D4)", async () => {
    useCourseRoot(path.join(fixture.root, "absent"));
    await renderDashboard();
    useCourseRoot(fixture.root);
    await queueDashboard();

    await pressRetry();
    await releaseRetryAnswer();
    runPendingTimers();

    expect(document.activeElement).toBe(byId("next-lesson-heading"));
    expect(statusText()).toBe(`${courseErrorTitle}: ${BROKEN_COURSE_ID}`);
  });

  it("announces a renamed course that still fails (AN1, FB2)", async () => {
    await renderFixtureModuleBroken();
    rmSync(fixture.path(FIXTURE_COURSE_ID), { recursive: true });
    writeTheoryOnlyCourse(fixture, "fixture-renamed");
    breakFile("fixture-renamed/00-reading/module.yaml");
    await queueDashboard();

    await pressRetry(FIXTURE_COURSE_ID);
    await releaseRetryAnswer();
    runPendingTimers();

    expect(document.activeElement).toBe(byId("course-fixture-renamed-heading"));
    expect(statusText()).toBe(`${courseErrorTitle}: ${THEORY_COURSE_TITLE}`);
  });

  it("announces nothing on an update without a retry (AN1, D3)", async () => {
    makeBrokenCourseReadable(fixture);
    useCourseRoot(fixture.root);
    const { rerender } = render(
      <DashboardMain>{await resolveServerTree(await DashboardPage())}</DashboardMain>,
    );
    breakFile(BROKEN_MODULE);
    const page = await resolveServerTree(await DashboardPage());

    act(() => {
      rerender(<DashboardMain>{page}</DashboardMain>);
    });
    expect(byId(`course-${BROKEN_COURSE_ID}-error-title`)).toBeInTheDocument();
    runPendingTimers();

    expect(statusText()).toBe("");
  });

  it("empties the status container when the next retry is pressed (AN1)", async () => {
    const restore = await walkToOtherBroke();
    runPendingTimers();
    expect(statusText()).toBe(`${courseErrorTitle}: Broken course`);
    restore();
    await queueDashboard();

    await pressRetry(BROKEN_COURSE_ID);
    expect(statusText()).toBe("");
    await releaseRetryAnswer();
    expect(document.activeElement).toBe(byId(`course-${BROKEN_COURSE_ID}-heading`));
    runPendingTimers();

    expect(statusText()).toBe("");
  });

  it("drops a scheduled text when the next retry is pressed before it is written (AN1)", async () => {
    const restore = await walkToOtherBroke();
    expect(statusText()).toBe("");
    restore();
    await queueDashboard();

    await pressRetry(BROKEN_COURSE_ID);
    // An async act: after a sync one here the release below does not commit and focus stays on the button.
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(statusText()).toBe("");
    await releaseRetryAnswer();
    expect(document.activeElement).toBe(byId(`course-${BROKEN_COURSE_ID}-heading`));
    runPendingTimers();

    expect(statusText()).toBe("");
  });
});
