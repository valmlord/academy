import { rmSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import { lessonTextErrorTitle, retryLabel } from "@/lib/copy";
import type { LessonTextKind } from "@/lib/course/text";
import { type CourseFixture, createCourseFixture } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { LESSON_PANEL_IDS } from "./lesson-panels";
import { LessonText } from "./lesson-text";

vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshRetriedPage }) }));

const LESSON_DIR = "fixture-course/00-basics/01-first";
const OUTSIDE_LINK_NAME = "outside";

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
});

afterEach(() => {
  cleanup();
  takeAnyRetryFocus();
  fixture.remove();
});

function lessonTextPath(kind: LessonTextKind): string {
  return `${LESSON_DIR}/${kind}.md`;
}

function renderLessonText(kind: LessonTextKind): Promise<ReactElement> {
  return LessonText({ lessonDir: LESSON_DIR, kind, sources: [] });
}

// The outside link stands for everything outside the retry's block: the tab list and the terminal. The wrapper
// stands for Radix's TabsContent; without it the guard block falls back to the button alone.
async function renderFailedText(kind: LessonTextKind): Promise<void> {
  rmSync(fixture.path(lessonTextPath(kind)));
  const initial = await renderLessonText(kind);
  render(
    <>
      <a href="#outside">{OUTSIDE_LINK_NAME}</a>
      <div role="tabpanel" id={LESSON_PANEL_IDS[kind]} tabIndex={0}>
        <RetriedPage initial={initial} />
      </div>
    </>,
  );
}

// Each answer is a fresh render of the same structure, so React updates the same RetryButton rather than
// remounting it; a remount would reset its pending state and move focus nowhere.
async function retry(kind: LessonTextKind, beforeAnswer?: () => void): Promise<void> {
  queueRetryAnswer(await renderLessonText(kind));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: retryLabel }));
  });
  beforeAnswer?.();
  await releaseRetryAnswer();
}

describe.each(["theory", "task"] as const)("the %s text error", (kind) => {
  it(`focuses the ${kind} error heading after the first, second and third failed retry`, async () => {
    await renderFailedText(kind);

    for (let round = 1; round <= 3; round += 1) {
      await retry(kind);

      const heading = screen.getByRole("heading", { level: 2, name: lessonTextErrorTitle });
      expect(heading.id).toBe(`${kind}-text-error-title`);
      expect(document.activeElement, `round ${round}`).toBe(heading);
    }
  });

  it("keeps focus where the learner moved it outside the tab panel when the retry fails again", async () => {
    await renderFailedText(kind);
    const outside = screen.getByRole("link", { name: OUTSIDE_LINK_NAME });

    await retry(kind, () => outside.focus());

    expect(document.activeElement).toBe(outside);
  });
});

describe("the theory text error", () => {
  it("focuses the tab panel when the retry loads", async () => {
    await renderFailedText("theory");
    fixture.write(lessonTextPath("theory"), "# First lesson\n\nThe theory is back.\n");

    await retry("theory");

    expect(document.activeElement).toBe(document.getElementById(LESSON_PANEL_IDS.theory));
  });
});
