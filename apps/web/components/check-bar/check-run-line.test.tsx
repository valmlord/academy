import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  checksPassedStatus,
  openQuizLabel,
  reconnectLabel,
  startEnvironmentFirstReason,
} from "@/lib/copy";
import { checkRunValue } from "@/test/practice-workspace";
import { type CheckRun, CheckRunContext } from "./check-run-context";
import { CheckRunLine } from "./check-run-line";

function renderLine(run: CheckRun | null): HTMLElement {
  return render(
    <CheckRunContext value={run}>
      <CheckRunLine />
    </CheckRunContext>,
  ).container;
}

describe("CheckRunLine", () => {
  it.each([
    ["on a lesson without a check run", null],
    ["before the first run of a running environment", checkRunValue()],
  ])("draws nothing %s", (_moment, run) => {
    expect(renderLine(run)).toBeEmptyDOMElement();
  });

  it("shows why no run can start beside what the last one did", () => {
    const text = checksPassedStatus(0, 1);

    renderLine(checkRunValue({ display: { runChecksReason: startEnvironmentFirstReason }, text }));

    expect(screen.getByText(startEnvironmentFirstReason)).toBeVisible();
    expect(screen.getByText(text)).toBeVisible();
  });

  // The provider's own live element speaks the text; a second one would say it twice.
  it("is no live region, the spinner included", () => {
    renderLine(checkRunValue({ display: { isSpinnerShown: true }, text: "text" }));

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("ends the text with a full stop before the link to the quiz", () => {
    renderLine(checkRunValue({ text: "text", quizLinkHref: "/quiz" }));

    const link = screen.getByRole("link", { name: openQuizLabel });
    expect(link).toHaveAttribute("href", "/quiz");
    expect(link.parentElement).toHaveTextContent(`text. ${openQuizLabel}`);
  });

  it("reconnects from its button", () => {
    const reconnect = vi.fn();
    renderLine(checkRunValue({ display: { isReconnectShown: true }, reconnect }));

    fireEvent.click(screen.getByRole("button", { name: reconnectLabel }));

    expect(reconnect).toHaveBeenCalledOnce();
  });
});
