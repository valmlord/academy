import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { quizNotPassedMark, quizPassedMark, stepLinkLabels } from "@/lib/copy";
import type { RailStepView } from "@/lib/lesson-steps/rail-view";
import { StepRow } from "./step-row";
import { type StepState, StepStateProvider, useStepState } from "./step-state-context";

const QUIZ_STEP: RailStepView = {
  step: "quiz",
  href: "/courses/c/lessons/l/quiz",
  isCurrent: true,
  mark: null,
};

// Hands the test the provider's state, so a test can play the quiz step's send.
function StateProbe({ onState }: { onState: (state: StepState | null) => void }): null {
  onState(useStepState());
  return null;
}

describe("StepRow", () => {
  it.each([
    { state: "passed", name: `${stepLinkLabels.quiz}${quizPassedMark}` },
    { state: "closed", name: `${stepLinkLabels.quiz}${quizNotPassedMark}` },
  ] as const)(
    "marks the quiz step link at once when the quiz on the page becomes $state",
    ({ state, name }) => {
      let latest: StepState | null = null;
      render(
        <StepStateProvider initialQuizState="open" isPracticeLocked={false}>
          <StateProbe
            onState={(value) => {
              latest = value;
            }}
          />
          <ul>
            <StepRow step={QUIZ_STEP} />
          </ul>
        </StepStateProvider>,
      );
      expect(screen.getByRole("link", { name: stepLinkLabels.quiz })).toBeInTheDocument();

      act(() => latest?.setQuizState(state));

      expect(screen.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    },
  );

  it("keeps the server's mark outside the quiz step", () => {
    render(
      <ul>
        <StepRow step={{ ...QUIZ_STEP, isCurrent: false, mark: "passed" }} />
      </ul>,
    );

    expect(
      screen.getByRole("link", { name: `${stepLinkLabels.quiz}${quizPassedMark}` }),
    ).toBeInTheDocument();
  });
});
