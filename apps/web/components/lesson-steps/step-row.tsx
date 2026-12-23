"use client";

import Link from "next/link";
import { type ReactElement, Suspense, use } from "react";
import { StatusIcon } from "@/components/status-icon";
import { practicePassedMark, quizNotPassedMark, quizPassedMark, stepLinkLabels } from "@/lib/copy";
import type { RailStepView, StepMark } from "@/lib/lesson-steps/rail-view";
import type { LessonStep } from "@/lib/lesson-steps/steps";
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

function StepLinkText({ step, mark }: { step: LessonStep; mark: StepMark | null }): ReactElement {
  const markText = step === "theory" || mark === null ? null : STEP_MARKS[step][mark];
  if (markText === null) return <>{stepLinkLabels[step]}</>;
  return (
    <>
      <span>
        {stepLinkLabels[step]}
        <span className={srOnlyInlineClassName}>{markText}</span>
      </span>
      <StatusIcon kind={mark === "passed" ? "success" : "closed"} className="ml-auto" />
    </>
  );
}

function StreamedStepLinkText({
  step,
  mark,
}: {
  step: LessonStep;
  mark: Promise<StepMark | null>;
}): ReactElement {
  return <StepLinkText step={step} mark={use(mark)} />;
}

// A step link of the current lesson in "Уроки модуля". On the quiz step the "Квиз" mark follows the
// quiz on the page, so a passing send marks it at once; elsewhere it is the mark the server read, which
// on the theory step arrives after the text (#471).
export function StepRow({ step }: { step: RailStepView }): ReactElement {
  const quizState = useStepState()?.quizState ?? null;
  const mark = step.step === "quiz" && quizState !== null ? QUIZ_MARKS[quizState] : step.mark;
  return (
    <li>
      <Link
        href={step.href}
        aria-current={step.isCurrent ? "page" : undefined}
        className={navLinkClassName}
      >
        {mark === null || typeof mark === "string" ? (
          <StepLinkText step={step.step} mark={mark} />
        ) : (
          <Suspense fallback={<StepLinkText step={step.step} mark={null} />}>
            <StreamedStepLinkText step={step.step} mark={mark} />
          </Suspense>
        )}
      </Link>
    </li>
  );
}
