import Link from "next/link";
import type { ReactElement } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import {
  modulePreparingLabel,
  moduleProgressLabel,
  noPassedLessonsMessage,
  passedLessonsLine,
  progressValueText,
} from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import type { CourseProgressView } from "@/lib/course/view";
import { moduleAnchorPath } from "@/lib/routes";
import { ModuleBar } from "./module-bar";

/** Copy "course line": "N of M" once a counted lesson is completed, else the no-passed text. */
export function courseLineText({ passedLessons, totalLessons }: CourseProgressView): string {
  return passedLessons >= 1
    ? passedLessonsLine(passedLessons, totalLessons)
    : noPassedLessonsMessage;
}

export interface CourseProgressProps {
  courseId: string;
  progress: CourseProgressView;
}

// design/pages/dashboard F18.1-F18.2: the readable block's body, the course line naming the course bar valued
// "N of M", N the course's completed counted lessons from stored progress, then one row per module linking its
// catalog section: an available module with its count and a decorative bar, a module being prepared with its
// Badge and no bar (dashboard AC5).
export function CourseProgress({ courseId, progress }: CourseProgressProps): ReactElement {
  const lineId = courseElementId(courseId, "line");
  const { passedLessons, totalLessons } = progress;
  return (
    <>
      <div className="flex flex-col gap-2">
        <p id={lineId}>{courseLineText(progress)}</p>
        <Progress
          value={passedLessons}
          max={totalLessons}
          valueText={progressValueText(passedLessons, totalLessons)}
          aria-labelledby={lineId}
        />
      </div>
      <ItemGroup>
        {progress.modules.map((module) => (
          <li key={module.id}>
            <Item asChild>
              <Link href={moduleAnchorPath(courseId, module.id)}>
                <ItemContent>
                  <ItemTitle>{module.title}</ItemTitle>
                  {module.isAvailable ? (
                    <>
                      <ItemDescription>
                        {moduleProgressLabel(module.passedCount, module.lessonCount)}
                      </ItemDescription>
                      <ModuleBar passed={module.passedCount} total={module.lessonCount} />
                    </>
                  ) : null}
                </ItemContent>
                {module.isAvailable ? null : (
                  <ItemActions>
                    <Badge variant="outline" tone="muted">
                      {modulePreparingLabel}
                    </Badge>
                  </ItemActions>
                )}
              </Link>
            </Item>
          </li>
        ))}
      </ItemGroup>
    </>
  );
}
