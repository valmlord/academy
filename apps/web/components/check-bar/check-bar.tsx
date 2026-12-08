"use client";

import { type ReactElement, useMemo } from "react";
import {
  readLessonCheckState,
  startLessonCheck,
} from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import type { CheckBarActions } from "@/lib/check-bar/machine";
import { fetchCheckStreamOpener, type OpenCheckStream } from "@/lib/check-bar/protocol";
import type { CheckStateResult } from "@/lib/check-run/reads";
import { CheckBarPanel } from "./check-bar-panel";

// The real wiring of the check bar: the lesson page's server actions and the browser's fetch. Kept
// apart from the panel so its tests pass fakes, as environment-region.tsx does.

export interface CheckBarProps {
  courseId: string;
  lessonId: string;
  initial: CheckStateResult;
  readId: string;
  gapMs: number;
  reconnectAttempts: number;
}

export function CheckBar({
  courseId,
  lessonId,
  initial,
  readId,
  gapMs,
  reconnectAttempts,
}: CheckBarProps): ReactElement {
  const actions = useMemo<CheckBarActions>(
    () => ({
      readCheckState: () => readLessonCheckState(courseId, lessonId),
      startCheck: () => startLessonCheck(courseId, lessonId),
    }),
    [courseId, lessonId],
  );
  const openStream = useMemo<OpenCheckStream>(
    () => fetchCheckStreamOpener(fetch, courseId, lessonId),
    [courseId, lessonId],
  );
  return (
    <CheckBarPanel
      actions={actions}
      openStream={openStream}
      initial={initial}
      readId={readId}
      gapMs={gapMs}
      reconnectAttempts={reconnectAttempts}
    />
  );
}
