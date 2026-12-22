import { CircleXIcon } from "lucide-react";
import type { ReactElement } from "react";
import { FocusOnMount } from "@/components/focus-on-mount";
import { sectionsOf } from "@/components/markdown/headings";
import { LessonMarkdown } from "@/components/markdown/lesson-markdown";
import { RetryButton } from "@/components/retry-button";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { lessonTextErrorTitle } from "@/lib/copy";
import { LessonTextReadError } from "@/lib/course/errors";
import { getLessonText } from "@/lib/course/server";
import type { LessonTextKind } from "@/lib/course/text";
import type { SourceView } from "@/lib/course/view";
import { LESSON_PANEL_IDS } from "./lesson-panels";
import { Sources } from "./sources";
import { TableOfContents } from "./toc";

export interface LessonTextProps {
  /** The lesson directory relative to the course root; server-side only, never a client prop. */
  lessonDir: string;
  kind: LessonTextKind;
  sources: SourceView[];
}

// One tab panel's content (design 6.2). Only a LessonTextReadError becomes `#state-text-error`, so a
// session or programming error is never shown as a text that failed to load (Arch A4). The theory tab
// carries the table of contents and the sources, which stay in the error state; the task tab neither.
export async function LessonText({
  lessonDir,
  kind,
  sources,
}: LessonTextProps): Promise<ReactElement> {
  const panelId = LESSON_PANEL_IDS[kind];
  const footer = kind === "theory" ? <Sources sources={sources} /> : null;
  let markdown: string;
  try {
    markdown = await getLessonText(lessonDir, kind);
  } catch (error) {
    if (!(error instanceof LessonTextReadError)) throw error;
    const retryId = `${kind}-text-retry`;
    const titleId = `${kind}-text-error-title`;
    return (
      <>
        <Alert variant="destructive" role={undefined}>
          <CircleXIcon aria-hidden />
          <AlertTitle>
            {/* A retry that fails again focuses this heading (AC73, FU14) when the retry focus guard allows the move.
                The target is the heading, not the button: a press usually leaves focus on the button, focusing the
                element that already has focus announces nothing, and a focused heading reads its text. The id names
                the tab (FU14), so the theory and task headings never share one. */}
            <h2 id={titleId} tabIndex={-1} className="text-sm font-semibold">
              {lessonTextErrorTitle}
            </h2>
          </AlertTitle>
          <div className="col-start-2 mt-2">
            {/* The text load error's block is its tab panel: Radix TabsContent renders role="tabpanel" with
                tabIndex 0, so a Shift+Tab from the retry button lands on the panel, inside the block. */}
            <RetryButton
              id={retryId}
              successTargetId={panelId}
              errorTargetId={titleId}
              guardBlockSelector='[role="tabpanel"]'
            />
          </div>
        </Alert>
        {footer}
      </>
    );
  }
  return (
    <>
      <FocusOnMount id={panelId} />
      {kind === "theory" ? <TableOfContents sections={sectionsOf(markdown)} /> : null}
      <LessonMarkdown markdown={markdown} kind={kind} />
      {footer}
    </>
  );
}
