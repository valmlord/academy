import { CircleXIcon } from "lucide-react";
import type { ReactElement } from "react";
import { FocusOnMount } from "@/components/focus-on-mount";
import { LessonMarkdown } from "@/components/markdown/lesson-markdown";
import { RetryButton } from "@/components/retry-button";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { lessonTextErrorTitle } from "@/lib/copy";
import { LessonTextReadError } from "@/lib/course/errors";
import { getLessonText } from "@/lib/course/server";
import type { LessonTextKind } from "@/lib/course/text";
import type { SourceView } from "@/lib/course/view";
import { THEORY_TEXT_ID } from "./lesson-panels";
import { Sources } from "./sources";

export interface LessonTextProps {
  /** The lesson directory relative to the course root; server-side only, never a client prop. */
  lessonDir: string;
  /** The tab panel that shows this copy of the text. */
  panelId: string;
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
  /** Starts the ids of the error; for a text shown twice on a page, the kind alone would give both one id. */
  idPrefix?: string;
  /** What the retry focuses once the text loads. */
  successTargetId: string;
  /** The retry's block for the retry focus guard; the error's own Alert when omitted. */
  guardBlockSelector?: string;
}

export function LessonTextError({
  kind,
  idPrefix = kind,
  successTargetId,
  guardBlockSelector,
}: LessonTextErrorProps): ReactElement {
  const retryId = `${idPrefix}-text-retry`;
  const titleId = `${idPrefix}-text-error-title`;
  return (
    <Alert variant="destructive" role={undefined}>
      <CircleXIcon aria-hidden />
      <AlertTitle>
        {/* A retry that fails again focuses this heading (AC73, FU14) when the retry focus guard allows the move.
            The target is the heading, not the button: a press usually leaves focus on the button, focusing the
            element that already has focus announces nothing, and a focused heading reads its text. The id names
            the text or its panel (FU14), so two headings on a page never share one. */}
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

// The task in a tab panel of the practice step (design 6.2). Only a LessonTextReadError becomes `#state-text-error`, so a
// session or programming error is never shown as a text that failed to load (Arch A4).
export async function LessonText({ lessonDir, panelId }: LessonTextProps): Promise<ReactElement> {
  const markdown = await readLessonTextOrNull(lessonDir, "task");
  if (markdown === null) {
    // The text load error's block is its tab panel: Radix TabsContent renders role="tabpanel" with tabIndex 0, so
    // a Shift+Tab from the retry button lands on the panel, inside the block.
    return (
      <LessonTextError
        kind="task"
        idPrefix={panelId}
        successTargetId={panelId}
        guardBlockSelector='[role="tabpanel"]'
      />
    );
  }
  return (
    <>
      <FocusOnMount id={panelId} />
      <LessonMarkdown markdown={markdown} kind="task" />
    </>
  );
}

// The theory step's text (proto.css `.theory-text`): the text, then its sources, both as wide as the column. The
// container takes the retry's focus with its ring drawn outside, as the prototype's `--focus-offset`.
export function TheoryStepText({
  markdown,
  sources,
}: {
  markdown: string;
  sources: SourceView[];
}): ReactElement {
  return (
    <div
      id={THEORY_TEXT_ID}
      tabIndex={-1}
      className="focus-visible:outline-offset-2 [&_.prose]:max-w-none"
    >
      <FocusOnMount id={THEORY_TEXT_ID} />
      <LessonMarkdown markdown={markdown} kind="theory" />
      <Sources sources={sources} />
    </div>
  );
}

/** The text in the theory dialog of the quiz and practice steps; null shows its load error. */
export function TheoryDialogText({ markdown }: { markdown: string | null }): ReactElement {
  if (markdown === null) {
    // The dialog itself is the block: a learner who moved to its link or its text during the retry is still waiting for
    // this text, so the answer takes focus. The error's own Alert as the block would keep focus where they moved.
    return (
      <LessonTextError
        kind="theory"
        successTargetId={THEORY_TEXT_ID}
        guardBlockSelector='[role="dialog"]'
      />
    );
  }
  return (
    <>
      <FocusOnMount id={THEORY_TEXT_ID} />
      <LessonMarkdown markdown={markdown} kind="theory" isNested />
    </>
  );
}
