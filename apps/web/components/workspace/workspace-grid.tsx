"use client";

import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
import type { SplitRange } from "@/components/lesson/split";
import { ResizableHandle } from "@/components/ui/resizable";
import { bottomSplitterLabel, filesSplitterLabel } from "@/lib/copy";
import { FilesRegion } from "./files-region";
import { ToolStrip } from "./tool-strip";

// The practice workspace (design/system/proto.css `.workspace`): the files, the lesson above the environment, and the
// tool strip. Unlayered rules of globals.css place them by the two data attributes and the width. Every region keeps
// its place in the tree at every width, so the terminal's session outlives a window that crosses 64rem; only the
// strip, which holds no session, stands first below 64rem and last from there, because focus order follows the DOM.

export interface WorkspaceGridProps {
  lesson: ReactNode;
  /** Null on a step without a workspace: the lesson takes the whole centre. */
  environment: ReactNode | null;
}

// SIDEBAR_BREAKPOINT (proto.css): the regions stand side by side from 64rem; globals.css switches at the same width.
const NARROW_QUERY = "(width < 64rem)";

// lesson-environment.md F9.3 as A764-10 applies it: the shares in percent, in memory only.
const FILES_RANGE: SplitRange = { min: 15, max: 40 };
const FILES_PRESETS: readonly number[] = [19, 28, 15];
const FILES_START_PERCENT = 19;
const BOTTOM_RANGE: SplitRange = { min: 15, max: 75 };
const BOTTOM_PRESETS: readonly number[] = [35, 50, 20];
const BOTTOM_START_PERCENT = 35;

type CustomProperties = Record<`--${string}`, string>;

function subscribeToWidth(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function readIsNarrow(): boolean {
  return window.matchMedia(NARROW_QUERY).matches;
}

export function WorkspaceGrid({ lesson, environment }: WorkspaceGridProps): ReactElement {
  const layout = useLessonLayout();
  // The server cannot know the width; until hydration globals.css puts the strip on top below 64rem.
  const isNarrow = useSyncExternalStore(subscribeToWidth, readIsNarrow, () => false);
  const [filesPercent, setFilesPercent] = useState(FILES_START_PERCENT);
  const [bottomPercent, setBottomPercent] = useState(BOTTOM_START_PERCENT);
  const rootRef = useRef<HTMLDivElement>(null);
  const leftToolRef = useRef<string | null>(null);
  const readWidth = useCallback(() => rootRef.current?.getBoundingClientRect().width ?? 0, []);
  const readHeight = useCallback(() => rootRef.current?.getBoundingClientRect().height ?? 0, []);

  const hasEnvironment = environment !== null;
  const isFilesShown = hasEnvironment && (layout?.isFilesShown ?? true);
  const isBottomPanelShown = hasEnvironment && (layout?.isBottomPanelShown ?? true);
  const style: CSSProperties & CustomProperties = {
    "--tree-share": `${filesPercent}%`,
    "--env-share": `${bottomPercent}%`,
  };
  const strip = (
    <ToolStrip isNarrow={isNarrow} hasEnvironment={hasEnvironment} leftToolRef={leftToolRef} />
  );
  return (
    <div
      ref={rootRef}
      className="workspace"
      data-files={isFilesShown ? "shown" : "hidden"}
      data-env={isBottomPanelShown ? "shown" : "hidden"}
      style={style}
    >
      {isNarrow ? strip : null}
      {hasEnvironment ? (
        <>
          <FilesRegion />
          <ResizableHandle
            axis="x"
            value={filesPercent}
            range={FILES_RANGE}
            presets={FILES_PRESETS}
            onValueChange={setFilesPercent}
            label={filesSplitterLabel}
            layoutLength={readWidth}
          />
        </>
      ) : null}
      {lesson}
      {hasEnvironment ? (
        <ResizableHandle
          axis="y"
          value={bottomPercent}
          range={BOTTOM_RANGE}
          presets={BOTTOM_PRESETS}
          onValueChange={setBottomPercent}
          label={bottomSplitterLabel}
          layoutLength={readHeight}
        />
      ) : null}
      {environment}
      {isNarrow ? null : strip}
    </div>
  );
}
