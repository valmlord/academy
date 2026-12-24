"use client";

import { cn } from "cn";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";
import { DialogBody, DialogContent } from "@/components/ui/dialog";
import { Sheet, SheetCloseButton, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  lessonNumberColumn,
  lessonsCaption,
  lessonTitleColumn,
  modulePassedMark,
  nextLessonMark,
  practiceNotPassedMark,
  practicePassedMark,
  quizNotPassedMark,
  quizPassedMark,
  stepLinkLabels,
} from "@/lib/copy";
import type { ModuleLessonView, ModuleView } from "@/lib/course/view";
import type { StepDot, StepDots } from "@/lib/lesson-steps/step-dots";
import { lessonPath, lessonStepPath } from "@/lib/routes";
import { Dot, type DotFill } from "./dot";

const STEP_FILL: Record<StepDot, DotFill> = { open: "empty", passed: "full", closed: "crossed" };

const STEP_MARK: Record<keyof StepDots, Record<StepDot, string>> = {
  quiz: { open: "", passed: quizPassedMark, closed: quizNotPassedMark },
  practice: { open: "", passed: practicePassedMark, closed: practiceNotPassedMark },
};

const CELL_CLASS_NAME = "h-[2.875rem] px-2 py-1 max-[30rem]:px-1";
const NUMBER_CELL_CLASS_NAME = "w-14 tabular-nums max-[30rem]:w-9";
const DOT_CELL_CLASS_NAME = "w-22 text-center max-[30rem]:w-17";

export interface ModuleDialogProps {
  courseId: string;
  module: ModuleView;
  isOpen: boolean;
  onClose: () => void;
  /** Focuses the control that opened the dialog. */
  returnFocus: () => void;
}

// Radix's own open focus skips links and would land on the close button.
function focusMarkedLesson(event: Event): void {
  if (!(event.currentTarget instanceof HTMLElement)) return;
  const dialog = event.currentTarget;
  const link =
    dialog.querySelector<HTMLElement>("a[data-marked]") ?? dialog.querySelector<HTMLElement>("a");
  if (link === null) return;
  event.preventDefault();
  link.focus();
}

/** The module dialog (reference-structure.md A764-4), proto.css `dialog.dialog` with `.lesson-table`. */
export function ModuleDialog({
  courseId,
  module,
  isOpen,
  onClose,
  returnFocus,
}: ModuleDialogProps): ReactElement {
  // Radix calls this from a timer after the content is gone. When a link closed the dialog, the page it opened may
  // have focused its heading before the timer, so focus moves only while no element has it.
  function returnFocusUnlessTaken(event: Event): void {
    event.preventDefault();
    if (document.activeElement === document.body) returnFocus();
  }

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(isNowOpen) => {
        if (!isNowOpen) onClose();
      }}
    >
      <DialogContent onOpenAutoFocus={focusMarkedLesson} onCloseAutoFocus={returnFocusUnlessTaken}>
        <SheetHeader className="flex-row items-start gap-2.5 pb-4 pl-5">
          {module.dot === "full" ? (
            <CheckIcon className="mt-1 size-5 shrink-0 text-success" />
          ) : null}
          <SheetTitle className="text-xl [overflow-wrap:anywhere]">
            {module.title}
            {module.dot === "full" ? (
              <span className={srOnlyInlineClassName}>{modulePassedMark}</span>
            ) : null}
          </SheetTitle>
        </SheetHeader>
        <SheetCloseButton size="icon-sm" />
        <DialogBody>
          <Table>
            <caption className="caption-top border-b text-left">
              <span className="-mb-px inline-block border-b-2 border-primary px-3 pb-2">
                {lessonsCaption}
              </span>
            </caption>
            <TableHeader>
              <TableRow>
                <ColumnHead className={NUMBER_CELL_CLASS_NAME}>{lessonNumberColumn}</ColumnHead>
                <ColumnHead>{lessonTitleColumn}</ColumnHead>
                <ColumnHead className={DOT_CELL_CLASS_NAME}>{stepLinkLabels.quiz}</ColumnHead>
                <ColumnHead className={DOT_CELL_CLASS_NAME}>{stepLinkLabels.practice}</ColumnHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {module.lessons.map((lesson, index) => (
                <LessonRow
                  key={lesson.id}
                  courseId={courseId}
                  lesson={lesson}
                  position={index + 1}
                  marker={module.marker?.lessonId === lesson.id ? module.marker.kind : null}
                  onNavigate={onClose}
                />
              ))}
            </TableBody>
          </Table>
        </DialogBody>
      </DialogContent>
    </Sheet>
  );
}

function ColumnHead({ className, children }: { className?: string; children: string }) {
  return (
    <TableHead scope="col" className={cn(CELL_CLASS_NAME, "font-semibold", className)}>
      {children}
    </TableHead>
  );
}

interface LessonRowProps {
  courseId: string;
  lesson: ModuleLessonView;
  position: number;
  marker: "current" | "next" | null;
  onNavigate: () => void;
}

// The links are next/link's, not PageLink, which cancels a press to the page shown: a step link to the step shown
// must still move focus to its h1. `onNavigate` runs only for a press Next handles itself, so opening a lesson in a
// new tab leaves the dialog open.
function LessonRow({ courseId, lesson, position, marker, onNavigate }: LessonRowProps) {
  return (
    <TableRow>
      <TableCell className={cn(CELL_CLASS_NAME, NUMBER_CELL_CLASS_NAME)}>
        <span className="inline-flex items-center gap-1">
          {position}
          {marker === null ? null : <ArrowRightIcon className="size-4 shrink-0 text-primary" />}
        </span>
      </TableCell>
      <TableHead scope="row" className={cn(CELL_CLASS_NAME, "font-normal")}>
        <Link
          href={lessonPath(courseId, lesson.id)}
          data-marked={marker === null ? undefined : ""}
          aria-current={marker === "current" ? "true" : undefined}
          className="inline-flex min-h-6 items-center underline-offset-[0.2em] [overflow-wrap:anywhere] hover:underline aria-[current=true]:font-semibold"
          onNavigate={onNavigate}
        >
          {lesson.title}
          {marker === "next" ? (
            <span className={srOnlyInlineClassName}>{nextLessonMark}</span>
          ) : null}
        </Link>
      </TableHead>
      <StepCell courseId={courseId} lesson={lesson} step="quiz" onNavigate={onNavigate} />
      <StepCell courseId={courseId} lesson={lesson} step="practice" onNavigate={onNavigate} />
    </TableRow>
  );
}

interface StepCellProps extends Pick<LessonRowProps, "courseId" | "lesson" | "onNavigate"> {
  step: keyof StepDots;
}

function StepCell({ courseId, lesson, step, onNavigate }: StepCellProps) {
  const dot = lesson[step];
  return (
    <TableCell className={cn(CELL_CLASS_NAME, DOT_CELL_CLASS_NAME)}>
      {dot === null ? null : (
        <Link
          href={lessonStepPath(courseId, lesson.id, step)}
          className="inline-grid size-6 place-content-center rounded-full align-middle hover:bg-accent"
          onNavigate={onNavigate}
        >
          <Dot fill={STEP_FILL[dot]} />
          <span className="sr-only">{`${stepLinkLabels[step]}${STEP_MARK[step][dot]}`}</span>
        </Link>
      )}
    </TableCell>
  );
}
