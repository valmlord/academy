import { cn } from "cn";
import type { ReactElement } from "react";
import { moduleProgressLabel, moduleUncountedLessonsNote } from "@/lib/copy";
import type { ModuleLineView } from "@/lib/course/view";
import { ModuleBar } from "./module-bar";

// design/flows/frame-and-steps.md "Module and course lines", proto.css `.module-line`: the passed-of-total text
// over the aria-hidden bar, then the caption for the lessons the platform does not check yet (#351); or the caption
// alone when the module has visible lessons and none counted.
export function ModuleLine({
  line,
  className,
}: {
  line: ModuleLineView;
  className?: string;
}): ReactElement {
  return (
    <div className={cn("flex flex-col gap-1.5 text-sm text-muted-foreground", className)}>
      {line.kind === "count" ? (
        <>
          <p>{moduleProgressLabel(line.passed, line.total)}</p>
          <ModuleBar passed={line.passed} total={line.total} />
        </>
      ) : null}
      {line.uncounted >= 1 ? <p>{moduleUncountedLessonsNote(line.uncounted)}</p> : null}
    </div>
  );
}
