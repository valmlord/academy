import { rmSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeAnyRetryFocus } from "@/components/retry-button";
import { lessonTextErrorTitle, retryLabel } from "@/lib/copy";
import { type CourseFixture, createCourseFixture } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { LESSON_PANEL_IDS, THEORY_TEXT_ID } from "./lesson-panels";
import { LessonText, TheoryDialogText } from "./lesson-text";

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

const TASK_TEXT_PATH = `${LESSON_DIR}/task.md`;

function renderLessonText(): Promise<ReactElement> {
  return LessonText({ lessonDir: LESSON_DIR });
}

// The outside link stands for everything outside the retry's block: the tab list and the terminal. The wrapper
// stands for Radix's TabsContent; without it the guard block falls back to the button alone.
async function renderFailedText(): Promise<void> {
  rmSync(fixture.path(TASK_TEXT_PATH));
  const initial = await renderLessonText();
  render(
    <>
      <a href="#outside">{OUTSIDE_LINK_NAME}</a>
      <div role="tabpanel" id={LESSON_PANEL_IDS.task} tabIndex={0}>
        <RetriedPage initial={initial} />
      </div>
    </>,
  );
}

// Each answer is a fresh render of the same structure, so React updates the same RetryButton rather than
// remounting it; a remount would reset its pending state and move focus nowhere.
async function retry(beforeAnswer?: () => void): Promise<void> {
  queueRetryAnswer(await renderLessonText());
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: retryLabel }));
  });
  beforeAnswer?.();
  await releaseRetryAnswer();
}

describe("the task text error", () => {
  it("focuses the task error heading after the first, second and third failed retry", async () => {
    await renderFailedText();

    for (let round = 1; round <= 3; round += 1) {
      await retry();

      const heading = screen.getByRole("heading", { level: 2, name: lessonTextErrorTitle });
      expect(heading.id).toBe("task-text-error-title");
      expect(document.activeElement, `round ${round}`).toBe(heading);
    }
  });

  it("keeps focus where the learner moved it outside the tab panel when the retry fails again", async () => {
    await renderFailedText();
    const outside = screen.getByRole("link", { name: OUTSIDE_LINK_NAME });

    await retry(() => outside.focus());

    expect(document.activeElement).toBe(outside);
  });

  it("focuses the tab panel when the retry loads", async () => {
    await renderFailedText();
    fixture.write(TASK_TEXT_PATH, "# Task\n\nThe task is back.\n");

    await retry();

    expect(document.activeElement).toBe(document.getElementById(LESSON_PANEL_IDS.task));
  });
});

describe("the theory dialog's text error", () => {
  // The wrappers stand for TheoryDialog: the dialog, its link and the text's focusable container.
  async function retryAfterMovingToTheLink(answer: ReactElement): Promise<void> {
    render(
      <div role="dialog">
        <a href="#inside">inside</a>
        <div id={THEORY_TEXT_ID} tabIndex={0}>
          <RetriedPage initial={<TheoryDialogText markdown={null} />} />
        </div>
      </div>,
    );
    queueRetryAnswer(answer);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    });
    screen.getByRole("link", { name: "inside" }).focus();
    await releaseRetryAnswer();
  }

  it("focuses the text when the retry loads after focus moved elsewhere in the dialog", async () => {
    await retryAfterMovingToTheLink(<TheoryDialogText markdown="The text." />);

    expect(document.activeElement).toBe(document.getElementById(THEORY_TEXT_ID));
  });

  it("focuses the error heading when the retry fails again after focus moved elsewhere in the dialog", async () => {
    await retryAfterMovingToTheLink(<TheoryDialogText markdown={null} />);

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: lessonTextErrorTitle }),
    );
  });
});
