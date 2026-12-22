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

/** The text, or null when its file could not be read; any other error is thrown on. */
export async function readLessonTextOrNull(
  lessonDir: string,
  kind: LessonTextKind,
): Promise<string | null> {
  try {
    return await getLessonText(lessonDir, kind);
  } catch (error) {
    if (!(error instanceof LessonTextReadError)) throw error;
    return null;
  }
}

export interface LessonTextErrorProps {
  kind: LessonTextKind;
  /** What the retry focuses once the text loads. */
  successTargetId: string;
  /** The retry's block for the retry focus guard; the error's own Alert when omitted. */
  guardBlockSelector?: string;
}

export function LessonTextError({
  kind,
  successTargetId,
  guardBlockSelector,
}: LessonTextErrorProps): ReactElement {
  const retryId = `${kind}-text-retry`;
  const titleId = `${kind}-text-error-title`;
  return (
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
        <RetryButton
          id={retryId}
          successTargetId={successTargetId}
          errorTargetId={titleId}
          guardBlockSelector={guardBlockSelector}
        />
      </div>
    </Alert>
  );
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
  const markdown = await readLessonTextOrNull(lessonDir, kind);
  if (markdown === null) {
    return (
      <>
        {/* The text load error's block is its tab panel: Radix TabsContent renders role="tabpanel" with
            tabIndex 0, so a Shift+Tab from the retry button lands on the panel, inside the block. */}
        <LessonTextError
          kind={kind}
          successTargetId={panelId}
          guardBlockSelector='[role="tabpanel"]'
        />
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

/** The theory step's text container: the focus target of its load error's retry. */
export const THEORY_TEXT_ID = "theory-text";

// The theory step's text (proto.css `.theory-text`): the table of contents at the top below the rail breakpoint,
// where the rail does not show it, then the text and its sources. The container takes the retry's focus with its
// ring drawn outside, as the prototype's `--focus-offset`.
export function TheoryStepText({
  markdown,
  sources,
}: {
  markdown: string;
  sources: SourceView[];
}): ReactElement {
  return (
    <div id={THEORY_TEXT_ID} tabIndex={-1} className="focus-visible:outline-offset-2">
      <FocusOnMount id={THEORY_TEXT_ID} />
      <TableOfContents
        sections={sectionsOf(markdown)}
        className="mb-10 rounded-lg border border-border px-5 py-4 xl:hidden"
      />
      <LessonMarkdown markdown={markdown} kind="theory" />
      <Sources sources={sources} layout="step" />
    </div>
  );
}
