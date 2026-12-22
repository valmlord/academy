import type { ReactElement } from "react";
import { moduleHeading } from "@/components/catalog/module-section";
import { LessonLine } from "@/components/course/lesson-line";
import { ModuleLine } from "@/components/course/module-line";
import { ItemGroup } from "@/components/ui/item";
import { noModuleLessonsMessage, programHeading } from "@/lib/copy";
import type { CourseModuleView, CourseProgramView } from "@/lib/course/view";

const PROGRAM_HEADING_ID = "program-heading";

// F32.2, proto.css `.program`: the Card course's modules in course order, each a section labelled by its h3 with
// its module line and its lesson lines. The program shows no prerequisite notes and no durations.
export function Program({ course }: { course: CourseProgramView }): ReactElement {
  return (
    <section aria-labelledby={PROGRAM_HEADING_ID} className="flex flex-col gap-8">
      <h2 id={PROGRAM_HEADING_ID} className="text-xl font-semibold">
        {programHeading}
      </h2>
      {course.modules.map((module) => (
        <ProgramModule key={module.id} courseId={course.id} module={module} />
      ))}
    </section>
  );
}

export function programModuleHeadingId(moduleId: string): string {
  return `program-module-${moduleId}`;
}

function ProgramModule({
  courseId,
  module,
}: {
  courseId: string;
  module: CourseModuleView;
}): ReactElement {
  const headingId = programModuleHeadingId(module.id);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <h3 id={headingId} className="text-base font-semibold">
          {moduleHeading(module)}
        </h3>
        {module.line === null ? null : <ModuleLine line={module.line} className="max-w-80" />}
      </div>
      {module.lessons.length === 0 ? (
        <p className="text-sm text-muted-foreground">{noModuleLessonsMessage}</p>
      ) : (
        <ItemGroup aria-labelledby={headingId}>
          {module.lessons.map((lesson) => (
            <LessonLine
              key={lesson.id}
              courseId={courseId}
              lesson={{ ...lesson, prerequisites: [] }}
              showsDuration={false}
            />
          ))}
        </ItemGroup>
      )}
    </section>
  );
}
