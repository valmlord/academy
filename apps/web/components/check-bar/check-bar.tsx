"use client";

import { useRouter } from "next/navigation";
import { type ReactElement, type ReactNode, startTransition, useMemo } from "react";
import {
  readLessonCheckState,
  startLessonCheck,
} from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import type { CheckBarActions } from "@/lib/check-bar/machine";
import { fetchCheckStreamOpener, type OpenCheckStream } from "@/lib/check-bar/protocol";
import type { CheckStateResult } from "@/lib/check-run/reads";
import { CheckRunProvider } from "./check-run-provider";

// The real wiring of the check bar: the lesson page's server actions, the browser's fetch and the
// app router. Kept apart from the panel so its tests pass fakes, as environment-region.tsx does.

export interface CheckBarProps {
  courseId: string;
  lessonId: string;
  initial: CheckStateResult;
  readId: string;
  gapMs: number;
  reconnectAttempts: number;
  quizHref: string | null;
  children: ReactNode;
}

export function CheckBar({
  courseId,
  lessonId,
  initial,
  readId,
  gapMs,
  reconnectAttempts,
  quizHref,
  children,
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
  const router = useRouter();
  // A transition, as after a quiz send (use-quiz-session.ts): the end text the panel set just
  // before commits first and never waits for the page's render.
  const refreshPage = (): void => {
    startTransition(() => {
      router.refresh();
    });
  };
  return (
    <CheckRunProvider
      actions={actions}
      openStream={openStream}
      initial={initial}
      readId={readId}
      gapMs={gapMs}
      reconnectAttempts={reconnectAttempts}
      quizHref={quizHref}
      refreshPage={refreshPage}
    >
      {children}
    </CheckRunProvider>
  );
}
