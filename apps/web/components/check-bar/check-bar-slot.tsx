import "server-only";
import { randomUUID } from "node:crypto";
import type { Lesson } from "@academy/lesson-schema/schema";
import type { ReactElement } from "react";
import { readLessonCheckState } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import { countedCheckCount } from "@/lib/progress/rules";
import {
  CHECK_RECONNECT_ATTEMPTS,
  readIntegerSetting,
  STATUS_TEXT_GAP_MS,
} from "@/lib/workspace/env";
import { CheckBar } from "./check-bar";

// The check bar as the server renders it: only on a lesson with a counted check (rules.ts rule 8),
// with the check state read now, so the nothing-to-run text and reason are in the page's HTML
// (checks.md B2, AC21), a new id for that read, and the two settings read per request. The id lets
// the bar tell a page restored from Next's client router cache, which brings it back, from a load.

export interface CheckBarSlotProps {
  lesson: Lesson;
  courseId: string;
  lessonId: string;
}

export async function CheckBarSlot({
  lesson,
  courseId,
  lessonId,
}: CheckBarSlotProps): Promise<ReactElement | null> {
  if (countedCheckCount(lesson) < 1) return null;
  const initial = await readLessonCheckState(courseId, lessonId);
  return (
    <CheckBar
      courseId={courseId}
      lessonId={lessonId}
      initial={initial}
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
    />
  );
}
