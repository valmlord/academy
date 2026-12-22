import Link from "next/link";
import type { ReactElement } from "react";
import { CourseLine } from "@/components/course/course-line";
import { LoadErrorAlert } from "@/components/dashboard/load-error";
import { FocusOnMount } from "@/components/focus-on-mount";
import { FRAME_COLUMN_CLASS_NAME, FRAME_MAIN_CLASS_NAME } from "@/components/frame/frame-page";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  courseColumnHeading,
  courseErrorTitle,
  myCoursesTitle,
  progressColumnHeading,
  rootErrorTitle,
} from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import { getEveryCourse } from "@/lib/course/server";
import { type MyCourseRow, toMyCourseRows } from "@/lib/course/view";
import { getStoredProgress } from "@/lib/progress/server";
import { catalogPath, MY_COURSES_PATH } from "@/lib/routes";
import { requireSession } from "@/lib/session";

const TITLE_ID = "my-courses-title";
const ROOT_ERROR_TITLE_ID = "root-error-title";

// design/pages/my-courses (F31, A525-13): h1 and one table row per listed course in root order, the course link and
// its course line. The user id comes from this page's own session check (ADR-0008 item 8), never from the layout. A
// root that cannot be read replaces the table with the root error, whose retry focuses the h1 when the list loads.
export default async function MyCoursesPage(): Promise<ReactElement> {
  const session = await requireSession(MY_COURSES_PATH);
  const [every, progress] = await Promise.all([
    getEveryCourse(),
    getStoredProgress(session.user.id),
  ]);
  return (
    <main id="main" tabIndex={-1} data-region className={FRAME_MAIN_CLASS_NAME}>
      <title>{myCoursesTitle}</title>
      <div className={FRAME_COLUMN_CLASS_NAME}>
        <h1 id={TITLE_ID} tabIndex={-1} className="text-2xl font-semibold">
          {myCoursesTitle}
        </h1>
        {every.kind === "root-failure" ? (
          <LoadErrorAlert
            titleId={ROOT_ERROR_TITLE_ID}
            titleLevel={2}
            title={rootErrorTitle}
            successTargetId={TITLE_ID}
          />
        ) : (
          <>
            <FocusOnMount id={TITLE_ID} />
            <CourseTable rows={toMyCourseRows(every.courses, progress)} />
          </>
        )}
      </div>
    </main>
  );
}

function CourseTable({ rows }: { rows: MyCourseRow[] }): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{courseColumnHeading}</TableHead>
          <TableHead scope="col">{progressColumnHeading}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            {row.kind === "course" ? (
              <>
                <TableCell>
                  <Link href={catalogPath(row.id)} className={`font-medium ${inlineLinkClassName}`}>
                    {row.title}
                  </Link>
                </TableCell>
                <TableCell>
                  <CourseLine id={courseElementId(row.id, "line")} line={row.line} />
                </TableCell>
              </>
            ) : (
              // Q2: a course that cannot be read keeps its row, named as the frame names it, with no retry.
              <>
                <TableCell>{row.name}</TableCell>
                <TableCell>
                  <p className="text-sm text-muted-foreground">{courseErrorTitle}</p>
                </TableCell>
              </>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
