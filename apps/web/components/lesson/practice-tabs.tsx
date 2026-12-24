"use client";

import { type ReactElement, useCallback } from "react";
import { readLessonAttemptHistory } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import type { HistoryResult } from "@/lib/check-run/reads";
import { LessonTabs, type LessonTabsProps } from "./lesson-tabs";

// The real wiring of the practice step's tabs: the lesson page's history read. Kept apart from the
// tabs so their tests pass a fake, as check-bar.tsx is kept apart from check-bar-panel.tsx.

export interface PracticeTabsProps extends Omit<LessonTabsProps, "initialHistory" | "readHistory"> {
  courseId: string;
  lessonId: string;
  initialHistory: HistoryResult | null;
}

export function PracticeTabs({
  courseId,
  lessonId,
  initialHistory,
  ...tabs
}: PracticeTabsProps): ReactElement {
  const readHistory = useCallback(
    () => readLessonAttemptHistory(courseId, lessonId),
    [courseId, lessonId],
  );
  return <LessonTabs {...tabs} initialHistory={initialHistory} readHistory={readHistory} />;
}
