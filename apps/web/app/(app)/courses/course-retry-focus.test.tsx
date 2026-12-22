import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { headers } from "next/headers";
import { startTransition } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import { courseErrorTitle, retryLabel, stepTitle } from "@/lib/copy";
import { recordTransitionStart } from "@/lib/router-transition-log";
import type { SessionData } from "@/lib/session-reader";
import { type CourseFixture, createCourseFixture, FIXTURE_COURSE_ID } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import AppLayout from "../layout";
import LessonPage from "./[courseId]/lessons/[lessonId]/page";
import TheoryPage from "./[courseId]/lessons/[lessonId]/theory/page";

// The retry focus guard on the bare lesson URL's course error under the real (app) layout (lesson AC19, ia.md R2;
// the catalog's guard is in (frame)/courses/catalog-page.test.tsx), across the redirect the bare URL answers with
// once the course reads (design/flows/frame-and-steps.md F37). The refresh answer is held, so a test can move focus
// after the press and before the answer commits. The top bar is outside `main`, the retry's block.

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
// Its server part reads the check state through the lesson's server actions, which reach the database.
vi.mock("@/components/check-bar/check-bar-slot", () => ({
  CheckBarSlot: () => null,
  readFirstCheckState: vi.fn(async () => null),
}));
vi.mock("server-only", () => ({}));
vi.mock("../actions", () => ({ signOutAction: vi.fn() }));

const FIRST_LESSON_ID = "first-lesson";
const FIXTURE_COURSE_YAML = `${FIXTURE_COURSE_ID}/course.yaml`;
const BARE_PATH = `/courses/${FIXTURE_COURSE_ID}/lessons/${FIRST_LESSON_ID}`;
const THEORY_PATH = `${BARE_PATH}/theory`;

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
  vi.mocked(headers).mockResolvedValue(new Headers());
});

afterEach(() => {
  fixture.remove();
  takeAnyRetryFocus();
});

function lessonProps(): PageProps<"/courses/[courseId]/lessons/[lessonId]"> {
  return {
    params: Promise.resolve({ courseId: FIXTURE_COURSE_ID, lessonId: FIRST_LESSON_ID }),
    searchParams: Promise.resolve({}),
  };
}

function theoryProps(): PageProps<"/courses/[courseId]/lessons/[lessonId]/theory"> {
  return {
    params: Promise.resolve({ courseId: FIXTURE_COURSE_ID, lessonId: FIRST_LESSON_ID }),
    searchParams: Promise.resolve({}),
  };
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

function stepHeading(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: stepTitle("theory", "First lesson") });
}

/** The `Location` the bare page redirects to now; fails the test when it answers anything else. */
async function redirectTarget(): Promise<string> {
  try {
    await LessonPage(lessonProps());
  } catch (error) {
    const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
    const location = /^NEXT_REDIRECT;replace;(.+);307;$/.exec(digest)?.[1];
    if (location !== undefined) return location;
    throw error;
  }
  throw new Error("the bare page rendered instead of redirecting");
}

// The redirect leg as Next runs it after the refresh: the interim commit with no page content has unmounted the
// course error and its button, a macrotask passes (the one an ordinary retry button drops its flag in), then
// HandleRedirect's router.replace starts a transition to the step URL, which commits the step page there.
async function followRedirect(target: string, beforeStep: () => void): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  beforeStep();
  recordTransitionStart(target, "replace", window.location.href);
  window.history.replaceState(null, "", target);
  queueRetryAnswer(await TheoryPage(theoryProps()));
  // Next runs router.replace inside startTransition, so the old view stays until the step page is in.
  await act(async () => startTransition(() => refreshRetriedPage()));
  await releaseRetryAnswer();
}

describe("the bare lesson URL's retry focus guard", () => {
  let courseYaml: string;

  beforeEach(async () => {
    courseYaml = readFileSync(fixture.path(FIXTURE_COURSE_YAML), "utf8");
    fixture.write(FIXTURE_COURSE_YAML, "id: [");
    window.history.replaceState(null, "", BARE_PATH);
    render(
      await AppLayout({
        children: <RetriedPage initial={await LessonPage(lessonProps())} />,
        params: Promise.resolve({}),
      }),
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(courseErrorTitle);
  });

  /** Fixes the course, presses the retry and commits the redirect's interim view. */
  async function retryIntoTheRedirect(): Promise<string> {
    fixture.write(FIXTURE_COURSE_YAML, courseYaml);
    const target = await redirectTarget();
    queueRetryAnswer(<></>);
    await pressRetry();
    await releaseRetryAnswer();
    return target;
  }

  it("redirects to the theory step once the course reads again", async () => {
    expect(await retryIntoTheRedirect()).toBe(THEORY_PATH);
  });

  it("moves focus to the step h1 when the course loads and focus stayed on the retry button", async () => {
    await followRedirect(await retryIntoTheRedirect(), () => undefined);

    expect(document.activeElement).toBe(stepHeading());
  });

  it("keeps focus in the top bar when the course loads", async () => {
    await followRedirect(await retryIntoTheRedirect(), () => userMenuButton().focus());

    expect(stepHeading()).toBeInTheDocument();
    expect(document.activeElement).toBe(userMenuButton());
  });

  it("drops the retry's focus move when a Back or Forward starts before the step page arrives", async () => {
    const target = await retryIntoTheRedirect();

    await followRedirect(target, () =>
      recordTransitionStart(BARE_PATH, "traverse", window.location.href),
    );

    expect(document.activeElement).toBe(document.body);
  });

  it("keeps focus in the top bar when the course fails again", async () => {
    queueRetryAnswer(await LessonPage(lessonProps()));
    await pressRetry();

    userMenuButton().focus();
    await releaseRetryAnswer();

    expect(document.activeElement).toBe(userMenuButton());
  });
});
