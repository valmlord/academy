import type { ReactElement } from "react";
import { RetryButton } from "@/components/retry-button";
import { progressUnavailableTitle } from "@/lib/copy";
import { IconNote } from "./icon-note";
import { NEXT_LESSON_HEADING_ID } from "./next-lesson-card";

export const PROGRESS_ERROR_TITLE_ID = "progress-unavailable-heading";
export const PROGRESS_ERROR_BLOCK_SELECTOR = "[data-progress-error]";

// design/pages/dashboard ES3: the progress error between the Card and the blocks, its h2 and the retry. Static,
// with no live role (AC73). The retry's success target is the Card heading (RO6), its error target this h2
// (RO7), and its guard block this div, the h2 and the button (RG2).
export function ProgressError(): ReactElement {
  return (
    <div data-progress-error className="flex flex-col gap-2">
      <IconNote text={progressUnavailableTitle} heading={{ id: PROGRESS_ERROR_TITLE_ID }} />
      <div>
        <RetryButton
          successTargetId={NEXT_LESSON_HEADING_ID}
          errorTargetId={PROGRESS_ERROR_TITLE_ID}
          guardBlockSelector={PROGRESS_ERROR_BLOCK_SELECTOR}
        />
      </div>
    </div>
  );
}
