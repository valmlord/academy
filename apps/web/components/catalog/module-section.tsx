import type { ReactElement } from "react";
import { LessonLine } from "@/components/course/lesson-line";
import { OutcomesDisclosure } from "@/components/course/outcomes-disclosure";
import { ItemGroup } from "@/components/ui/item";
import { noModuleLessonsMessage } from "@/lib/copy";
import type { CourseModuleView } from "@/lib/course/view";

// Exported so code that needs the heading id calls this template instead of copying it. FragmentFocus
// builds the same id on its own to focus the heading on a `#<moduleId>` arrival, so both must change together.
export function moduleHeadingId(moduleId: string): string {
  return `${moduleId}-heading`;
}

export function moduleHeading(module: Pick<CourseModuleView, "number" | "title">): string {
  return `${module.number}. ${module.title}`;
}

function outcomesListId(moduleId: string): string {
  return `outcomes-${moduleId}`;
}

export interface ModuleSectionProps {
  courseId: string;
  module: CourseModuleView;
}

// design/pages/catalog F33.2 (catalog AC3, AC4, AC7), proto.css `.module-section`: one section per module, labelled
// by its h2, which takes focus from a `#<moduleId>` arrival (tabindex -1). The outcomes are a closed disclosure
// only when the module has outcomes (planned modules have none); the lesson lines, or the line for a module with no
// visible lesson.
export function ModuleSection({ courseId, module }: ModuleSectionProps): ReactElement {
  const headingId = moduleHeadingId(module.id);
  return (
    <section id={module.id} aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} tabIndex={-1} className="text-xl font-semibold">
        {moduleHeading(module)}
      </h2>
      {module.outcomes.length === 0 ? null : (
        <OutcomesDisclosure
          id={outcomesListId(module.id)}
          headingLevel={3}
          outcomes={module.outcomes}
        />
      )}
      {module.lessons.length === 0 ? (
        <p className="text-sm text-muted-foreground">{noModuleLessonsMessage}</p>
      ) : (
        <ItemGroup aria-labelledby={headingId}>
          {module.lessons.map((lesson) => (
            <LessonLine key={lesson.id} courseId={courseId} lesson={lesson} showsDuration />
          ))}
        </ItemGroup>
      )}
    </section>
  );
}
