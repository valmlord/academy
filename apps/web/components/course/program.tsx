"use client";

import { ChevronDownIcon, FileTextIcon, SquareTerminalIcon } from "lucide-react";
import { type ReactElement, useId, useRef, useState } from "react";
import { moduleHeadingId } from "@/components/catalog/fragment-focus";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";
import {
  courseErrorTitle,
  moduleInProgressMark,
  moduleNotStartedMark,
  modulePassedMark,
  noModuleLessonsMessage,
  programHeading,
  projectPrefix,
} from "@/lib/copy";
import type { ModuleView, ProgramGroupView } from "@/lib/course/view";
import { Dot } from "./dot";
import { ModuleDialog } from "./module-dialog";

const HEADING_ID = "program-heading";
const BODY_ID = "program-body";

const DOT_MARK: Record<NonNullable<ModuleView["dot"]>, string> = {
  empty: moduleNotStartedMark,
  half: moduleInProgressMark,
  full: modulePassedMark,
};

const ROW_CLASS_NAME =
  "grid min-h-[2.6875rem] w-full grid-cols-[1.25rem_minmax(0,1fr)_1.5rem] items-center gap-x-2 rounded-sm px-1 py-2 text-left [overflow-wrap:anywhere]";

export interface ProgramProps {
  groups: readonly ProgramGroupView[];
  /**
   * The course page: its h1 names the course, so the group has no h3, and `#<moduleId>` leads to a module
   * (FragmentFocus). Never with several groups: the modules of two courses may share an id.
   */
  isOneCourse: boolean;
}

interface DialogKey {
  courseId: string;
  moduleId: string;
}

function moduleOf(groups: readonly ProgramGroupView[], key: DialogKey): ModuleView | undefined {
  const group = groups.find(({ courseId }) => courseId === key.courseId);
  if (group === undefined || "isUnreadable" in group) return undefined;
  return group.modules.find((module) => module.id === key.moduleId);
}

// "Программа обучения" (reference-structure.md A764-12, A764-13), proto.css `.program`: open on every load, one button
// per module that opens the module dialog. The collapsed body stays in the DOM as `hidden`, so `aria-controls` names it
// in both states.
export function Program({ groups, isOneCourse }: ProgramProps): ReactElement {
  const [isExpanded, setExpanded] = useState(true);
  const [isDialogOpen, setDialogOpen] = useState(false);
  // Kept after the close, so the dialog has a module to show until Radix has unmounted it.
  const [dialogKey, setDialogKey] = useState<DialogKey | null>(null);
  const pressedRef = useRef<HTMLButtonElement>(null);
  const dialogModule = dialogKey === null ? undefined : moduleOf(groups, dialogKey);

  function openDialog(key: DialogKey, button: HTMLButtonElement): void {
    pressedRef.current = button;
    setDialogKey(key);
    setDialogOpen(true);
  }

  return (
    <section
      aria-labelledby={HEADING_ID}
      className={`rounded-md border px-4 pt-3 ${isExpanded ? "pb-6" : "pb-3"}`}
    >
      <h2 id={HEADING_ID} className="text-base">
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls={BODY_ID}
          className="group flex min-h-8 w-full cursor-pointer items-center gap-3 rounded-sm text-left"
          onClick={() => setExpanded((value) => !value)}
        >
          <FileTextIcon className="size-4 shrink-0" />
          <span className="underline-offset-[0.2em] group-hover:underline">{programHeading}</span>
          <ChevronDownIcon className="ml-auto size-4 shrink-0 transition-transform duration-150 ease-[cubic-bezier(0.2,0,0,1)] group-aria-expanded:rotate-180 motion-reduce:transition-none" />
        </button>
      </h2>
      <div id={BODY_ID} hidden={!isExpanded} className="flex flex-col gap-8 pt-5">
        {groups.map((group) => (
          <ProgramGroup
            key={group.courseId}
            group={group}
            isOneCourse={isOneCourse}
            onOpen={(moduleId, button) =>
              openDialog({ courseId: group.courseId, moduleId }, button)
            }
          />
        ))}
      </div>
      {dialogKey === null || dialogModule === undefined ? null : (
        <ModuleDialog
          courseId={dialogKey.courseId}
          module={dialogModule}
          isOpen={isDialogOpen}
          onClose={() => setDialogOpen(false)}
          returnFocus={() => pressedRef.current?.focus()}
        />
      )}
    </section>
  );
}

interface ProgramGroupProps {
  group: ProgramGroupView;
  isOneCourse: boolean;
  onOpen: (moduleId: string, button: HTMLButtonElement) => void;
}

function ProgramGroup({ group, isOneCourse, onOpen }: ProgramGroupProps): ReactElement {
  const headingId = useId();
  return (
    <div className="flex flex-col gap-3">
      {isOneCourse ? null : (
        <h3 id={headingId} className="text-base font-semibold [overflow-wrap:anywhere]">
          {group.title}
        </h3>
      )}
      {"isUnreadable" in group ? (
        <p className="text-sm text-muted-foreground">{courseErrorTitle}</p>
      ) : (
        <ul
          role="list"
          aria-labelledby={isOneCourse ? HEADING_ID : headingId}
          className="m-0 list-none p-0 md:columns-2 md:gap-x-5"
        >
          {group.modules.map((module) => (
            <li key={module.id} className="break-inside-avoid">
              <ModuleRow
                module={module}
                id={isOneCourse ? moduleHeadingId(module.id) : undefined}
                onOpen={(button) => onOpen(module.id, button)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ModuleRowProps {
  module: ModuleView;
  id: string | undefined;
  onOpen: (button: HTMLButtonElement) => void;
}

function ModuleRow({ module, id, onOpen }: ModuleRowProps): ReactElement {
  if (module.lessons.length === 0) {
    return (
      <div className={ROW_CLASS_NAME}>
        <span className="col-start-2">
          <span id={id} tabIndex={id === undefined ? undefined : -1}>
            {module.title}
          </span>
          <span className="block text-sm text-muted-foreground">{noModuleLessonsMessage}</span>
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      id={id}
      aria-haspopup="dialog"
      className={`${ROW_CLASS_NAME} cursor-pointer hover:bg-accent hover:text-accent-foreground focus-visible:-outline-offset-2`}
      onClick={(event) => onOpen(event.currentTarget)}
    >
      {module.isProject ? <ProjectIcon /> : null}
      <span className="col-start-2">
        {module.title}
        {module.dot === null ? null : (
          <span className={srOnlyInlineClassName}>{DOT_MARK[module.dot]}</span>
        )}
      </span>
      {module.dot === null ? null : <Dot fill={module.dot} className="justify-self-center" />}
    </button>
  );
}

function ProjectIcon(): ReactElement {
  return (
    <>
      <SquareTerminalIcon className="row-start-1 size-4" />
      <span className="sr-only">{projectPrefix}</span>
    </>
  );
}
