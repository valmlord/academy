import Link from "next/link";
import type { ReactElement } from "react";
import {
  lessonInProgressLabel,
  lessonNotStartedLabel,
  lessonPassedLabel,
  projectLabel,
  projectProgressLabel,
} from "@/lib/copy";
import type { DashboardProjectView, ModuleView } from "@/lib/course/view";
import { lessonPath } from "@/lib/routes";
import {
  LEAD_CLASS_NAME,
  LEAD_HEADING_CLASS_NAME,
  LEAD_HEADING_LINK_CLASS_NAME,
  LeadCard,
} from "./lead-card";

const DOT_STATUS: Record<NonNullable<ModuleView["dot"]>, string> = {
  empty: lessonNotStartedLabel,
  half: lessonInProgressLabel,
  full: lessonPassedLabel,
};

// design/pages/dashboard F32.1, Card 2 (reference-structure.md A764-11). The status word follows the module's dot in
// the program, so the two agree.
export function ProjectCard({ project }: { project: DashboardProjectView }): ReactElement {
  const { courseId, lessonId, title, state } = project;
  return (
    <div className={LEAD_CLASS_NAME}>
      <LeadCard bar={state === null ? null : { label: projectProgressLabel, count: state }}>
        <p className="text-muted-foreground">{projectLabel}</p>
        <h2 className={LEAD_HEADING_CLASS_NAME}>
          <Link href={lessonPath(courseId, lessonId)} className={LEAD_HEADING_LINK_CLASS_NAME}>
            {title}
          </Link>
        </h2>
        {state === null ? null : <p className="text-muted-foreground">{DOT_STATUS[state.dot]}</p>}
      </LeadCard>
    </div>
  );
}
