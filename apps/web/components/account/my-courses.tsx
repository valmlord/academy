import { CircleXIcon } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";
import { courseLineText } from "@/components/dashboard/course-progress";
import { IconNote } from "@/components/dashboard/icon-note";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Item, ItemContent, ItemDescription, ItemGroup } from "@/components/ui/item";
import { headingLinkClassName } from "@/components/ui/link-styles";
import { Progress } from "@/components/ui/progress";
import {
  courseErrorTitle,
  myCoursesHeading,
  noReadyLessonsMessage,
  progressUnavailableTitle,
  progressValueText,
  rootErrorTitle,
} from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import { getEveryCourse } from "@/lib/course/server";
import { type CourseBlockView, type DashboardPageView, toDashboardPage } from "@/lib/course/view";
import { getStoredProgress } from "@/lib/progress/server";
import { catalogPath } from "@/lib/routes";

const HEADING_ID = "my-courses-title";

// design/pages/account F26.3: one static Item per course of the root, its h3 linking to the catalog as the
// dashboard block heading does, then the dashboard's course line and Progress over the user's stored progress.
// The view is the dashboard's, so a failed progress read gives its ES3 form: heading-only rows and the progress
// error's text above them, here without retry, as every error in this section (a reload retries). A root that
// cannot be read shows its error in place of the list.
export async function MyCourses({ userId }: { userId: string }): Promise<ReactElement> {
  const [every, progress] = await Promise.all([getEveryCourse(), getStoredProgress(userId)]);
  const view: DashboardPageView | null =
    every.kind === "root-failure" ? null : toDashboardPage(every.courses, progress);
  return (
    <Card role="region" aria-labelledby={HEADING_ID}>
      <CardHeader>
        <h2 id={HEADING_ID} className="text-lg font-semibold">
          {myCoursesHeading}
        </h2>
      </CardHeader>
      <CardContent>
        {view === null ? <StaticError title={rootErrorTitle} /> : <CourseList view={view} />}
      </CardContent>
    </Card>
  );
}

function CourseList({ view }: { view: DashboardPageView }): ReactElement {
  return (
    <div className="flex flex-col gap-4">
      {view.isProgressUnavailable ? <IconNote text={progressUnavailableTitle} /> : null}
      <ItemGroup>
        {view.blocks.map((block) => (
          <li key={block.courseId}>
            <Item>
              <ItemContent className="gap-2">
                <CourseRow block={block} />
              </ItemContent>
            </Item>
          </li>
        ))}
      </ItemGroup>
    </div>
  );
}

function CourseRow({ block }: { block: CourseBlockView }): ReactElement {
  if (block.form === "error") {
    // Not drawn: the nearest dashboard form, the course name as text and the read error, without retry (#223 5.2).
    return (
      <>
        <h3 className="text-base font-semibold">{block.courseName}</h3>
        <StaticError title={courseErrorTitle} />
      </>
    );
  }
  const heading = (
    <h3 className="text-base font-semibold">
      <Link href={catalogPath(block.courseId)} className={headingLinkClassName}>
        {block.courseTitle}
      </Link>
    </h3>
  );
  if (block.form === "empty") {
    return (
      <>
        {heading}
        <ItemDescription>{noReadyLessonsMessage}</ItemDescription>
      </>
    );
  }
  if (block.progress === null) return heading;
  const lineId = courseElementId(block.courseId, "line");
  const { passedLessons, totalLessons } = block.progress;
  return (
    <>
      {heading}
      <ItemDescription id={lineId}>{courseLineText(block.progress)}</ItemDescription>
      <Progress
        value={passedLessons}
        max={totalLessons}
        valueText={progressValueText(passedLessons, totalLessons)}
        aria-labelledby={lineId}
      />
    </>
  );
}

// A static destructive Alert: its default role="alert" removed, as the dashboard's read errors.
function StaticError({ title }: { title: string }): ReactElement {
  return (
    <Alert variant="destructive" role={undefined}>
      <CircleXIcon aria-hidden />
      <AlertTitle>{title}</AlertTitle>
    </Alert>
  );
}
