import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RetryButton, takeAnyRetryFocus } from "@/components/retry-button";
import { retryLabel } from "@/lib/copy";
import { clearStepChangeMark, recordTransitionStart } from "@/lib/router-transition-log";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { StepArrival } from "./step-arrival";

// The retry's refresh answer is held until the test releases it, as Next holds it until the payload is in.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshRetriedPage }) }));

const THEORY = "/courses/c/lessons/l/theory";
const QUIZ = "/courses/c/lessons/l/quiz";

// The header stays across navigations, as the app shell's does; the step page's `main` is rendered anew.
function Shell({ children }: { children: ReactElement }): ReactElement {
  return (
    <>
      <header>
        <button type="button">learner@example.com</button>
      </header>
      {children}
    </>
  );
}

function StepPage({ title, renderId }: { title: string; renderId: string }): ReactElement {
  return (
    <Shell>
      <main>
        <h1 id="step-title" tabIndex={-1}>
          {title}
        </h1>
        <StepArrival targetId="step-title" renderId={renderId} />
      </main>
    </Shell>
  );
}

function navigate(from: string, to: string): void {
  recordTransitionStart(to, "push", `http://localhost${from}`);
  window.history.replaceState(null, "", to);
}

beforeEach(() => {
  window.history.replaceState(null, "", THEORY);
});
afterEach(() => {
  cleanup();
  clearStepChangeMark();
  takeAnyRetryFocus();
});

describe("StepArrival", () => {
  it("focuses the h1 of the step a step change arrives at", () => {
    navigate(THEORY, QUIZ);

    render(<StepPage title="quiz" renderId="r1" />);

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "quiz" }));
  });

  it("moves nothing on an arrival that is no step change", () => {
    render(<StepPage title="theory" renderId="r1" />);

    expect(document.activeElement).toBe(document.body);
  });

  it("focuses the h1 again when a link to the URL shown renders the page anew without a remount", () => {
    const { rerender } = render(<StepPage title="theory" renderId="r1" />);
    screen.getByRole("button", { name: "learner@example.com" }).focus();

    navigate(THEORY, THEORY);
    rerender(<StepPage title="theory" renderId="r2" />);

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "theory" }));
  });

  it("lets a course-error retry that named the h1 decide, and drops the step change mark", async () => {
    render(
      <Shell>
        <main>
          <RetriedPage
            initial={
              <RetryButton
                successTargetId="step-title"
                errorTargetId="nothing"
                guardBlockSelector="main"
              />
            }
          />
        </main>
      </Shell>,
    );
    queueRetryAnswer(
      <>
        <h1 id="step-title" tabIndex={-1}>
          theory
        </h1>
        <StepArrival targetId="step-title" renderId="r2" />
      </>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    });
    // A step change marked for this page while the retry's answer is on its way, and focus moved out of the
    // retry's block: the guard keeps it there, so the mark must not move it either.
    recordTransitionStart(THEORY, "push", `http://localhost${QUIZ}`);
    screen.getByRole("button", { name: "learner@example.com" }).focus();

    await releaseRetryAnswer();

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "learner@example.com" }),
    );
  });
});
