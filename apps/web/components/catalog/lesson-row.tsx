import Link from "next/link";
import { Fragment, type ReactElement } from "react";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
import { BADGE_STATUS_ICON_CLASS_NAME, Badge } from "@/components/ui/badge";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import {
  lessonInProgressLabel,
  lessonNotPassedLabel,
  lessonNotStartedLabel,
  lessonPassedLabel,
  lessonRowMeta,
  lessonTypeLabels,
  prerequisiteNotePrefix,
} from "@/lib/copy";
import type { CatalogLessonView } from "@/lib/course/view";
import type { LessonOutcome } from "@/lib/progress/rules";
import { lessonPath } from "@/lib/routes";

interface StatusBadge {
  label: string;
  variant: "secondary" | "outline" | "success";
  tone: "default" | "muted" | "destructive";
  icon: StatusIconKind | null;
}

// design/pages/catalog/acceptance.md, Components "Badge" (AC3, AC7). A Record, so a new outcome is
// a type error here instead of a row with no Badge.
const STATUS_BADGES: Record<LessonOutcome, StatusBadge> = {
  "not-started": { label: lessonNotStartedLabel, variant: "outline", tone: "muted", icon: null },
  "in-progress": {
    label: lessonInProgressLabel,
    variant: "secondary",
    tone: "default",
    icon: null,
  },
  passed: { label: lessonPassedLabel, variant: "success", tone: "default", icon: "success" },
  "not-passed": {
    label: lessonNotPassedLabel,
    variant: "outline",
    tone: "destructive",
    icon: "destructive",
  },
};

function LessonStatusBadge({ status }: { status: LessonOutcome }): ReactElement {
  const { label, variant, tone, icon } = STATUS_BADGES[status];
  return (
    <Badge variant={variant} tone={tone}>
      {icon === null ? null : <StatusIcon kind={icon} className={BADGE_STATUS_ICON_CLASS_NAME} />}
      {label}
    </Badge>
  );
}

// Exported so code that needs the served row text calls this template instead of copying it.
export function lessonRowTitle(lesson: CatalogLessonView): string {
  return `${lesson.number}. ${lesson.title}`;
}

export interface LessonRowProps {
  courseId: string;
  lesson: CatalogLessonView;
}

// design/pages/catalog F5.3-F5.4 and F6.1: the row is one link (number and title, type and duration,
// the status Badge); the prerequisite note is a sibling `p` in the same `li`, so its links come right
// after the row in the Tab order and are never nested in the row link (catalog AC5).
// There is no status Badge when progress cannot be read (AC9).
export function LessonRow({ courseId, lesson }: LessonRowProps): ReactElement {
  return (
    <li>
      <Item asChild>
        <Link href={lessonPath(courseId, lesson.id)}>
          <ItemContent>
            <ItemTitle>{lessonRowTitle(lesson)}</ItemTitle>
            <ItemDescription>
              {lessonRowMeta(lessonTypeLabels[lesson.type], lesson.estimatedMinutes)}
            </ItemDescription>
          </ItemContent>
          {lesson.status === null ? null : (
            <ItemActions>
              <LessonStatusBadge status={lesson.status} />
            </ItemActions>
          )}
        </Link>
      </Item>
      {lesson.prerequisites.length === 0 ? null : (
        <p className="px-4 pb-3 text-sm text-muted-foreground">
          {prerequisiteNotePrefix}
          {lesson.prerequisites.map((prerequisite, index) => (
            <Fragment key={prerequisite.id}>
              {index === 0 ? null : ", "}
              <Link href={lessonPath(courseId, prerequisite.id)} className={inlineLinkClassName}>
                {prerequisite.title}
              </Link>
            </Fragment>
          ))}
        </p>
      )}
    </li>
  );
}
