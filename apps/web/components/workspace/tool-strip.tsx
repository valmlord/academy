"use client";

import { PanelBottomIcon, PanelLeftIcon, PlayIcon } from "lucide-react";
import { Toolbar } from "radix-ui";
import { type ReactElement, type RefObject, useCallback, useId } from "react";
import { useCheckRun } from "@/components/check-bar/check-run-context";
import { ActionsMenu } from "@/components/environment/actions-menu";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  bottomPanelToggleLabel,
  filesHeading,
  filesToggleLabel,
  runChecksLabel,
  toolStripLabel,
} from "@/lib/copy";
import { FilesBody } from "./files-region";
import { RegionKeys } from "./region-keys";
import { ToolButton } from "./tool-button";

// The tool strip "Инструменты" (design/pages/lesson-practice/prototype.html): a column beside the workspace from
// 64rem, a row above it below that.

export interface ToolStripProps {
  isNarrow: boolean;
  /** False on a step without a workspace: no files, no environment, so no tools for them. */
  hasEnvironment: boolean;
  /** The name of the tool that held focus when a strip left the page, for the strip that takes its place. */
  leftToolRef: RefObject<string | null>;
}

export function ToolStrip({ isNarrow, hasEnvironment, leftToolRef }: ToolStripProps): ReactElement {
  // The window crossing 64rem mounts the strip anew at the other end of the page, and focus must not fall to body.
  // React runs the cleanup of the leaving strip while its node is still in the page, then the ref of the new one.
  const handFocusOver = useCallback(
    (strip: HTMLDivElement | null) => {
      if (strip === null) return;
      const leftTool = leftToolRef.current;
      leftToolRef.current = null;
      if (leftTool !== null) {
        Array.from(strip.querySelectorAll("button"))
          .find((button) => button.getAttribute("aria-label") === leftTool)
          ?.focus();
      }
      return () => {
        const focused = document.activeElement;
        if (focused === null || !strip.contains(focused)) return;
        leftToolRef.current = focused.closest("[aria-label]")?.getAttribute("aria-label") ?? null;
      };
    },
    [leftToolRef],
  );
  return (
    <Toolbar.Root
      ref={handFocusOver}
      orientation={isNarrow ? "horizontal" : "vertical"}
      loop={false}
      aria-label={toolStripLabel}
      data-region
      className="workspace-tools"
      // Radix sets `outline: none` here, and after a mouse press Tab can stop on the toolbar itself.
      style={{ outline: undefined }}
    >
      <RunChecksTool />
      {hasEnvironment ? (
        <>
          {isNarrow ? <FilesSheetTool /> : <FilesToggleTool />}
          <BottomPanelTool />
        </>
      ) : null}
      <RegionKeys side={isNarrow ? "bottom" : "left"} />
      {hasEnvironment ? (
        <div data-foot>
          <ActionsMenu side={isNarrow ? "bottom" : "left"} />
        </div>
      ) : null}
    </Toolbar.Root>
  );
}

function RunChecksTool(): ReactElement | null {
  const run = useCheckRun();
  if (run === null) return null;
  const reason = run.display.runChecksReason;
  return (
    <ToolButton
      data-run-checks
      label={runChecksLabel}
      icon={PlayIcon}
      side="left"
      isPrimary
      isDisabled={reason !== null}
      note={reason}
      onClick={run.runChecks}
    />
  );
}

function FilesToggleTool(): ReactElement {
  const layout = useLessonLayout();
  const isShown = layout?.isFilesShown ?? true;
  return (
    <ToolButton
      label={filesToggleLabel}
      icon={PanelLeftIcon}
      side="left"
      aria-pressed={isShown}
      onClick={() => layout?.chooseFilesShown(!isShown)}
    />
  );
}

/** Below 64rem the files have no place beside the lesson, so the same tool opens them in a Sheet. */
function FilesSheetTool(): ReactElement {
  const titleId = useId();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <ToolButton label={filesToggleLabel} icon={PanelLeftIcon} side="left" />
      </SheetTrigger>
      {/* Radix would name the dialog by its own generated id; the title carries this one instead. */}
      <SheetContent side="left" aria-labelledby={titleId}>
        <SheetHeader>
          <SheetTitle id={titleId}>{filesHeading}</SheetTitle>
        </SheetHeader>
        <FilesBody />
      </SheetContent>
    </Sheet>
  );
}

function BottomPanelTool(): ReactElement {
  const layout = useLessonLayout();
  const isShown = layout?.isBottomPanelShown ?? true;
  return (
    <ToolButton
      label={bottomPanelToggleLabel}
      icon={PanelBottomIcon}
      side="left"
      aria-pressed={isShown}
      onClick={() => layout?.chooseBottomPanelShown(!isShown)}
    />
  );
}
