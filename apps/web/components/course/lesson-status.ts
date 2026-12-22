import type { StatusIconKind } from "@/components/status-icon";
import {
  lessonInProgressLabel,
  lessonNotPassedLabel,
  lessonNotStartedLabel,
  lessonPassedLabel,
} from "@/lib/copy";
import type { LessonOutcome } from "@/lib/progress/rules";

// design/system/README.md "Lesson status set": an icon and its visible label for each outcome. A Record, so a new
// outcome is a type error here instead of a line with no status.
export const LESSON_STATUS: Record<LessonOutcome, { icon: StatusIconKind; label: string }> = {
  "not-started": { icon: "muted", label: lessonNotStartedLabel },
  "in-progress": { icon: "partial", label: lessonInProgressLabel },
  passed: { icon: "success", label: lessonPassedLabel },
  "not-passed": { icon: "destructive", label: lessonNotPassedLabel },
};
