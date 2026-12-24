import "server-only";
import { randomUUID } from "node:crypto";
import type { Lesson } from "@academy/lesson-schema/schema";
import type { ReactElement, ReactNode } from "react";
import { readLessonCheckState } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import type { CheckStateResult } from "@/lib/check-run/reads";
import { countedCheckCount } from "@/lib/progress/rules";
import {
  CHECK_RECONNECT_ATTEMPTS,
  readIntegerSetting,
  STATUS_TEXT_GAP_MS,
} from "@/lib/workspace/env";
import { CheckBar } from "./check-bar";

// The server side of the check bar: the page's one check-state read, and the bar rendered from it, so
// the nothing-to-run text and reason are in the page's HTML (checks.md B2, AC21). The page hands the
// same read to the lesson layout, whose output tab draws the check rows from it.

export interface FirstCheckStateInput {
  lesson: Lesson;
  courseId: string;
  lessonId: string;
}

/** Null on a lesson without a counted check (rules.ts rule 8): it has no check bar and no rows. */
export async function readFirstCheckState({
  lesson,
  courseId,
  lessonId,
}: FirstCheckStateInput): Promise<CheckStateResult | null> {
  if (countedCheckCount(lesson) < 1) return null;
  return readLessonCheckState(courseId, lessonId);
}

export interface CheckBarSlotProps {
  courseId: string;
  lessonId: string;
  initial: CheckStateResult;
  /** The lesson's quiz step, null when it has none. */
  quizHref: string | null;
  /** The workspace, whose parts read the run. */
  children: ReactNode;
}

export function CheckBarSlot({
  courseId,
  lessonId,
  initial,
  quizHref,
  children,
}: CheckBarSlotProps): ReactElement {
  return (
    <CheckBar
      courseId={courseId}
      lessonId={lessonId}
      initial={initial}
      // New for every render of the page: the bar tells a page restored from Next's client router
      // cache, which brings the id back, from a load.
      readId={randomUUID()}
      // Read per request; the startup check already refused an invalid value.
      gapMs={readIntegerSetting(
        { CHECK_STATUS_TEXT_GAP_MS: process.env.CHECK_STATUS_TEXT_GAP_MS },
        STATUS_TEXT_GAP_MS,
      )}
      reconnectAttempts={readIntegerSetting(
        { CHECK_STREAM_RECONNECT_ATTEMPTS: process.env.CHECK_STREAM_RECONNECT_ATTEMPTS },
        CHECK_RECONNECT_ATTEMPTS,
      )}
      quizHref={quizHref}
    >
      {children}
    </CheckBar>
  );
}
