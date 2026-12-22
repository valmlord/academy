import { act, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { openCourseLabel, practiceGatedReason, stepNextLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { QuizState } from "@/lib/quiz/view-data";
import { NextLink } from "./next-link";
import { type StepState, StepStateProvider, useStepState } from "./step-state-context";

const PRACTICE: NextStepTarget = {
  kind: "step",
  lessonId: "l",
  step: "practice",
  href: "/courses/c/lessons/l/practice",
};

// Hands the test the provider's state, so a test can play the quiz step's send.
function StateProbe({ onState }: { onState: (state: StepState | null) => void }): null {
  onState(useStepState());
  return null;
}

/** Two copies of "Далее" under one gate, as the step header and the step end draw them. */
function renderGated(initialQuizState: QuizState | null): () => StepState | null {
  let latest: StepState | null = null;
  function Page(): ReactElement {
    return (
      <StepStateProvider initialQuizState={initialQuizState} isPracticeLocked>
        <StateProbe
          onState={(state) => {
            latest = state;
          }}
        />
        <NextLink target={PRACTICE} variant="outline" />
        <NextLink target={PRACTICE} variant="outline" />
        <button type="button">result block</button>
      </StepStateProvider>
    );
  }
  render(<Page />);
  return () => latest;
}

describe("NextLink", () => {
  it("links the next step with the arrow after the word, in the variant asked for", () => {
    render(
      <NextLink
        target={{ kind: "step", lessonId: "l", step: "quiz", href: "/courses/c/lessons/l/quiz" }}
        variant="outline"
      />,
    );

    const link = screen.getByRole("link", { name: stepNextLabel });
    expect(link).toHaveAttribute("href", "/courses/c/lessons/l/quiz");
    expect(link).toHaveAttribute("data-variant", "outline");
    expect(link.lastElementChild?.tagName.toLowerCase()).toBe("svg");
  });

  it("reads the open-course label with no arrow on the course's last step", () => {
    render(<NextLink target={{ kind: "course", href: "/courses/c" }} variant="default" />);

    const link = screen.getByRole("link", { name: openCourseLabel });
    expect(link).toHaveAttribute("href", "/courses/c");
    expect(link.querySelector("svg")).toBeNull();
  });

  it("gates the practice step while the quiz is open: no href, aria-disabled, its own reason on each copy", () => {
    renderGated("open");

    const links = screen.getAllByRole("link", { name: stepNextLabel });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).not.toHaveAttribute("href");
      expect(link).toHaveAttribute("aria-disabled", "true");
      expect(link).toHaveAttribute("tabindex", "0");
      expect(link).toHaveAttribute("data-variant", "outline");
      expect(link).toHaveAccessibleDescription(practiceGatedReason);
    }
    const reasonIds = links.map((link) => link.getAttribute("aria-describedby"));
    expect(new Set(reasonIds).size).toBe(2);
  });

  it.each<QuizState>(["passed", "closed"])(
    "lifts the gate and turns to the default variant at once when the quiz becomes %s, focus staying put",
    (state) => {
      const stepState = renderGated("open");
      const result = screen.getByRole("button", { name: "result block" });
      result.focus();

      act(() => stepState()?.setQuizState(state));

      for (const link of screen.getAllByRole("link", { name: stepNextLabel })) {
        expect(link).toHaveAttribute("href", PRACTICE.href);
        expect(link).not.toHaveAttribute("aria-disabled");
        expect(link).toHaveAttribute("data-variant", "default");
        expect(link).not.toHaveAccessibleDescription(practiceGatedReason);
      }
      expect(result).toHaveFocus();
    },
  );
});
