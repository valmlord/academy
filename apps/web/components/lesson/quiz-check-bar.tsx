"use client";

import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { checkRegionHeading, takeQuizLabel } from "@/lib/copy";
import { useQuizBar } from "./quiz-bar-context";

/** The bar's heading id, fixed so the server HTML names it the same on every render. */
export const QUIZ_CHECK_BAR_HEADING_ID = "quiz-check-bar-heading";

// The check bar of a lesson with no environment and a quiz (#521 D2, deviation 2): the "Проверка" region with
// only "Пройти квиз". No status line and no live container: a quiz send never writes the bar's status (P6).
export function QuizCheckBar(): ReactElement | null {
  const bar = useQuizBar();
  if (bar === null || bar.isQuizShown) return null;
  return (
    <section
      data-region
      aria-labelledby={QUIZ_CHECK_BAR_HEADING_ID}
      // Only `check-bar` and the text size: the layout's unlayered rule sets the box (globals.css).
      className="check-bar text-sm"
    >
      <h2 id={QUIZ_CHECK_BAR_HEADING_ID} className="sr-only">
        {checkRegionHeading}
      </h2>
      <Button type="button" onClick={() => bar.takeQuiz?.()}>
        {takeQuizLabel}
      </Button>
    </section>
  );
}
