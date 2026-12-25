import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  continueWorkLabel,
  idleStopMessage,
  idleWarningMessage,
  stepTitle,
  theoryPageLinkLabel,
} from "@/lib/copy";
import {
  IDLE_CLEARED_EVENT,
  IDLE_CONTINUE_EVENT,
  IDLE_STEP_LEFT_EVENT,
  IDLE_STOPPED_EVENT,
  IDLE_WARNING_EVENT,
} from "@/lib/environment/idle";
import { TheoryDialog } from "./theory-dialog";

// The idle notice of the open dialog; its opening, focus and text are step-rail.test.tsx's.

const PRACTICE_HREF = "/courses/c/lessons/l/practice";
const MINUTES = 7;

function renderOpen(): void {
  render(
    <TheoryDialog
      lessonTitle="Lesson"
      pageHref="/courses/c/lessons/l/theory"
      text={<p>The text.</p>}
      isOpen
      onClose={vi.fn()}
      returnFocus={vi.fn()}
    />,
  );
}

function send(name: string, detail?: unknown): void {
  act(() => {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  });
}

function continueButton(): HTMLElement {
  return screen.getByRole("button", { name: continueWorkLabel });
}

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 2, name: stepTitle("theory", "Lesson") });
}

const onContinue = vi.fn();
afterEach(() => {
  window.removeEventListener(IDLE_CONTINUE_EVENT, onContinue);
  onContinue.mockClear();
});

describe("the theory dialog's idle notice", () => {
  it("shows a warning without moving focus and without a live role", () => {
    renderOpen();
    const text = screen.getByRole("group");
    text.focus();

    send(IDLE_WARNING_EVENT, { minutes: MINUTES });

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(idleWarningMessage(MINUTES))).toBeInTheDocument();
    expect(dialog.queryByRole("status")).toBeNull();
    expect(dialog.queryByRole("alert")).toBeNull();
    expect(text).toHaveFocus();
  });

  it("asks the page's watcher to continue and keeps the warning until the watcher answers", () => {
    window.addEventListener(IDLE_CONTINUE_EVENT, onContinue);
    renderOpen();
    send(IDLE_WARNING_EVENT, { minutes: MINUTES });

    fireEvent.click(continueButton());

    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(continueButton()).toBeInTheDocument();
  });

  it.each([
    ["the warning is cleared", IDLE_CLEARED_EVENT, undefined],
    ["the step is left", IDLE_STEP_LEFT_EVENT, undefined],
    ["a stop names no practice step", IDLE_STOPPED_EVENT, { practiceHref: "/courses/c" }],
  ])("drops the warning when %s, focus inside it going to the title", (_case, name, detail) => {
    renderOpen();
    send(IDLE_WARNING_EVENT, { minutes: MINUTES });
    continueButton().focus();

    send(name, detail);

    expect(screen.queryByText(idleWarningMessage(MINUTES))).toBeNull();
    expect(screen.queryByText(idleStopMessage)).toBeNull();
    expect(title()).toHaveFocus();
  });

  it("replaces the warning by the stop text alone, focus inside it going to the title", () => {
    renderOpen();
    send(IDLE_WARNING_EVENT, { minutes: MINUTES });
    continueButton().focus();

    send(IDLE_STOPPED_EVENT, { practiceHref: PRACTICE_HREF });

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(idleStopMessage)).toBeInTheDocument();
    expect(dialog.queryByText(idleWarningMessage(MINUTES))).toBeNull();
    expect(dialog.getAllByRole("link").map((link) => link.textContent)).toEqual([
      theoryPageLinkLabel,
    ]);
    expect(title()).toHaveFocus();
  });

  it("ignores a warning whose minutes no service can send", () => {
    renderOpen();

    send(IDLE_WARNING_EVENT, { minutes: 0 });

    expect(screen.queryByRole("button", { name: continueWorkLabel })).toBeNull();
  });
});
