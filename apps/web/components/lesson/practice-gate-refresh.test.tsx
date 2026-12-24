import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LessonsSheet } from "@/components/lesson-steps/lessons-sheet";
import { StepArrival } from "@/components/lesson-steps/step-arrival";
import { takeAnyRetryFocus } from "@/components/retry-button";
import { moduleLessonsHeading } from "@/lib/copy";
import {
  queueRetryAnswer,
  RetriedPage,
  refreshRetriedPage,
  releaseRetryAnswer,
} from "@/test/retried-page";
import { PracticeGateRefresh, usePracticeGateRefresh } from "./practice-gate-refresh";

// U-PG (#563): the practice surface's one refresh after a `practice-locked` refusal, over a page
// whose refresh answer the test holds, as Next holds it until the payload is in. The answers are
// the gated step (the surface and its provider gone), the open step again (the provider kept), or
// a view with no step h1 (the gate-unknown load error).

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const PRACTICE = "/courses/c/lessons/l/practice";
const TARGET_ID = "step-title";
const REQUEST_LABEL = "request";

/** A button that requests the gate refresh and shows whether it is pending. */
function GateConsumer(): ReactElement {
  const gate = usePracticeGateRefresh();
  return (
    <button type="button" data-pending={gate?.isPending} onClick={() => gate?.request()}>
      {REQUEST_LABEL}
    </button>
  );
}

function Surface({ renderId, sheet = false }: { renderId: string; sheet?: boolean }): ReactElement {
  return (
    <PracticeGateRefresh targetId={TARGET_ID}>
      <h1 id={TARGET_ID} tabIndex={-1}>
        practice
      </h1>
      <StepArrival targetId={TARGET_ID} renderId={renderId} />
      {sheet ? (
        <LessonsSheet>
          <a href="#first">first lesson</a>
        </LessonsSheet>
      ) : null}
      <GateConsumer />
    </PracticeGateRefresh>
  );
}

function Gated(): ReactElement {
  return (
    <>
      <h1 id={TARGET_ID} tabIndex={-1}>
        gated
      </h1>
      <StepArrival targetId={TARGET_ID} renderId="gated" />
    </>
  );
}

function renderPage(initial: ReactElement): void {
  render(
    <>
      <header>
        <button type="button">learner@example.com</button>
      </header>
      <main id="main" tabIndex={-1}>
        <RetriedPage initial={initial} />
      </main>
    </>,
  );
}

function requestButton(): HTMLElement {
  return screen.getByRole("button", { name: REQUEST_LABEL });
}

async function pressRequest(): Promise<void> {
  await act(async () => {
    fireEvent.click(requestButton());
  });
}

/** Lets the macrotask drops of the flag and Radix's focus return run. */
async function flushTimers(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", PRACTICE);
  refresh.mockImplementation(refreshRetriedPage);
});
afterEach(() => {
  cleanup();
  takeAnyRetryFocus();
  refresh.mockReset();
});

describe("PracticeGateRefresh", () => {
  it("refreshes once and focuses the gated step h1 when focus was inside main", async () => {
    renderPage(<Surface renderId="r1" />);
    queueRetryAnswer(<Gated />);
    requestButton().focus();

    await pressRequest();
    await releaseRetryAnswer();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "gated" }));
  });

  it("leaves focus outside main where it is", async () => {
    renderPage(<Surface renderId="r1" />);
    queueRetryAnswer(<Gated />);
    await pressRequest();
    const account = screen.getByRole("button", { name: "learner@example.com" });
    account.focus();

    await releaseRetryAnswer();

    expect(document.activeElement).toBe(account);
  });

  it("ignores requests while one is held and tells consumers it is pending", async () => {
    renderPage(<Surface renderId="r1" />);
    queueRetryAnswer(<Gated />);

    await pressRequest();
    await pressRequest();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(requestButton()).toHaveAttribute("data-pending", "true");
  });

  it("stays mounted when the open step renders again, ends pending and refreshes on the next request", async () => {
    renderPage(<Surface renderId="r1" />);
    queueRetryAnswer(<Surface renderId="r2" />);
    const button = requestButton();
    await pressRequest();

    await releaseRetryAnswer();
    await flushTimers();

    expect(requestButton()).toBe(button);
    expect(button).toHaveAttribute("data-pending", "false");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "practice" }));
    queueRetryAnswer(<Surface renderId="r3" />);
    await pressRequest();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("focuses the gated step h1 when an open Sheet goes with the surface", async () => {
    renderPage(<Surface renderId="r1" sheet />);
    queueRetryAnswer(<Gated />);
    await pressRequest();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: moduleLessonsHeading }));
    });
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "first lesson" }));

    await releaseRetryAnswer();
    await flushTimers();

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "gated" }));
  });

  it("drops its flag after a macrotask when the answer has no taker", async () => {
    renderPage(<Surface renderId="r1" />);
    queueRetryAnswer(<p>load error</p>);
    await pressRequest();

    await releaseRetryAnswer();
    await flushTimers();

    expect(takeAnyRetryFocus()).toBe(false);
  });
});
