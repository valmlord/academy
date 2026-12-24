"use client";

import { BookOpenIcon, CheckIcon, ListOrderedIcon } from "lucide-react";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useId,
  useState,
} from "react";
import { ModuleDialog } from "@/components/course/module-dialog";
import { isRendered } from "@/components/region-cycle";
import { Progress } from "@/components/ui/progress";
import {
  lessonPassedMark,
  moduleNavigationLabel,
  progressValueText,
  railProgressLabel,
  stepLinkLabels,
  theoryRowNote,
} from "@/lib/copy";
import type { ModuleView } from "@/lib/course/view";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { LessonStep } from "@/lib/lesson-steps/steps";
import { railRowClassName, srOnlyInlineClassName } from "./nav-list-styles";
import { NextLink } from "./next-link";
import { TheoryDialog } from "./theory-dialog";

type RailDialog = "module" | "theory";

class RailRowOutsideProviderError extends Error {
  constructor() {
    super("a rail row opens a dialog of StepRailProvider and is rendered outside it");
    this.name = "RailRowOutsideProviderError";
  }
}

const OpenDialogContext = createContext<((dialog: RailDialog) => void) | null>(null);

function useOpenDialog(): (dialog: RailDialog) => void {
  const openDialog = useContext(OpenDialogContext);
  if (openDialog === null) throw new RailRowOutsideProviderError();
  return openDialog;
}

// The rail's controls stand in the page twice, and the window may have crossed the rail breakpoint since the press, so
// the row drawn now gets focus. The one-pane practice layout can hide both.
function focusTrigger(dialog: RailDialog): void {
  const triggers = document.querySelectorAll<HTMLElement>(`[data-rail-trigger="${dialog}"]`);
  const target = Array.from(triggers).find(isRendered) ?? document.getElementById("main");
  target?.focus();
}

export interface TheoryDialogContent {
  lessonTitle: string;
  /** The lesson's theory step. */
  pageHref: string;
  /** The server-rendered text, or its load error. */
  text: ReactNode;
}

export interface StepRailProviderProps {
  courseId: string;
  module: ModuleView;
  /** Null on the theory step, whose page is the text. */
  theory: TheoryDialogContent | null;
  children: ReactNode;
}

/**
 * Owns which dialog of the rail is open, for both copies of its rows. The page comes in as `children`, so a dialog
 * that opens or closes renders nothing of it again and the terminal stays attached.
 */
export function StepRailProvider({
  courseId,
  module,
  theory,
  children,
}: StepRailProviderProps): ReactElement {
  const [openDialog, setOpenDialog] = useState<RailDialog | null>(null);
  const close = (): void => setOpenDialog(null);
  return (
    <OpenDialogContext value={setOpenDialog}>
      {children}
      <ModuleDialog
        courseId={courseId}
        module={module}
        isOpen={openDialog === "module"}
        onClose={close}
        returnFocus={() => focusTrigger("module")}
      />
      {theory === null ? null : (
        <TheoryDialog
          {...theory}
          isOpen={openDialog === "theory"}
          onClose={close}
          returnFocus={() => focusTrigger("theory")}
        />
      )}
    </OpenDialogContext>
  );
}

export interface RailControlsProps {
  next: NextStepTarget;
  step: LessonStep;
  /** Null draws no "Завершено": progress was not read, or the module has no counted lesson. */
  progress: { passed: number; total: number } | null;
  isLessonPassed: boolean;
  /** The step's own rows. */
  children?: ReactNode;
}

/**
 * The rail's controls in their order (reference-structure.md A764-2), proto.css `.rail-body`. The page mounts them in
 * the rail and at the top of `main`, and CSS draws one copy, so every id here is generated.
 */
export function RailControls({
  next,
  step,
  progress,
  isLessonPassed,
  children,
}: RailControlsProps): ReactElement {
  const openDialog = useOpenDialog();
  return (
    <div className="flex flex-row flex-wrap items-center gap-x-5 gap-y-2 xl:flex-col xl:flex-nowrap xl:items-stretch xl:gap-4">
      <NextLink target={next} size="sm" className="xl:w-full" />
      <button
        type="button"
        data-rail-trigger="module"
        aria-haspopup="dialog"
        className={railRowClassName}
        onClick={() => openDialog("module")}
      >
        <ListOrderedIcon className="size-4" />
        <RowText title={moduleNavigationLabel}>
          {stepLinkLabels[step]}
          {isLessonPassed ? (
            <span className={srOnlyInlineClassName}>{lessonPassedMark}</span>
          ) : null}
        </RowText>
        {isLessonPassed ? <CheckIcon className="size-4 text-success" /> : null}
      </button>
      <div role="separator" className="hidden h-px bg-border xl:block" />
      {progress === null ? null : <RailProgress {...progress} />}
      <div className="flex flex-row flex-wrap items-center gap-x-5 gap-y-2 empty:hidden xl:flex-col xl:items-stretch xl:gap-4">
        {children}
      </div>
    </div>
  );
}

/** The row that opens the lesson's theory in a dialog, on the quiz and practice steps. */
export function TheoryRow(): ReactElement {
  const openDialog = useOpenDialog();
  return (
    <button
      type="button"
      data-rail-trigger="theory"
      aria-haspopup="dialog"
      className={railRowClassName}
      onClick={() => openDialog("theory")}
    >
      <BookOpenIcon className="size-4" />
      <RowText title={stepLinkLabels.theory}>{theoryRowNote}</RowText>
    </button>
  );
}

function RowText({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="underline-offset-[0.2em] group-hover:underline">{title}</span>{" "}
      <span className="text-xs text-muted-foreground">{children}</span>
    </span>
  );
}

function RailProgress({ passed, total }: { passed: number; total: number }): ReactElement {
  const textId = useId();
  return (
    <div className="flex min-w-0 max-w-64 flex-[1_1_9rem] flex-col gap-1.5 xl:max-w-none xl:flex-none">
      <p
        id={textId}
        className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums"
      >
        <span>{railProgressLabel}</span> <span>{`${passed} / ${total}`}</span>
      </p>
      <Progress
        value={passed}
        max={total}
        valueText={progressValueText(passed, total)}
        aria-labelledby={textId}
        className="h-1.5"
      />
    </div>
  );
}
