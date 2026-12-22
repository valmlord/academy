"use client";

import Link from "next/link";
import type { ReactElement } from "react";
import { StatusIcon } from "@/components/status-icon";
import { practicePassedMark, quizNotPassedMark, quizPassedMark, stepLinkLabels } from "@/lib/copy";
import type { RailStepView, StepMark } from "@/lib/lesson-steps/rail-view";
import type { QuizState } from "@/lib/quiz/view-data";
import { navLinkClassName, srOnlyInlineClassName } from "./nav-list-styles";
import { useStepState } from "./step-state-context";

const STEP_MARKS = {
  quiz: { passed: quizPassedMark, "not-passed": quizNotPassedMark },
  practice: { passed: practicePassedMark, "not-passed": null },
} as const;

const QUIZ_MARKS: Record<QuizState, StepMark | null> = {
  open: null,
  passed: "passed",
  closed: "not-passed",
};

// A step link of the current lesson in "Уроки модуля". On the quiz step the "Квиз" mark follows the
// quiz on the page, so a passing send marks it at once; elsewhere it is the mark the server read.
export function StepRow({ step }: { step: RailStepView }): ReactElement {
  const quizState = useStepState()?.quizState ?? null;
  const mark = step.step === "quiz" && quizState !== null ? QUIZ_MARKS[quizState] : step.mark;
  const markText = step.step === "theory" || mark === null ? null : STEP_MARKS[step.step][mark];
  return (
    <li>
      <Link
        href={step.href}
        aria-current={step.isCurrent ? "page" : undefined}
        className={navLinkClassName}
      >
        {markText === null ? (
          stepLinkLabels[step.step]
        ) : (
          <>
            <span>
              {stepLinkLabels[step.step]}
              <span className={srOnlyInlineClassName}>{markText}</span>
            </span>
            <StatusIcon kind={mark === "passed" ? "success" : "closed"} className="ml-auto" />
          </>
        )}
      </Link>
    </li>
  );
}
