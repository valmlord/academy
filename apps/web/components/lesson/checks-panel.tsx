import type { ReactElement, Ref } from "react";
import { CheckRows } from "@/components/check-bar/check-rows";
import type { CheckRowsState } from "@/components/check-bar/check-rows-state";
import type { CheckBarView } from "@/lib/check-bar/machine";
import { checksHeading } from "@/lib/copy";
import { CheckStateError, KeepFocusInChecksPanel } from "./check-state-error";
import { CHECKS_HEADING_ID } from "./lesson-panels";

// The checks tab's panel (prototype `.checks-panel`): its heading, the target of the check bar's
// results button (B25), and the check rows, or the check-state error in their place (B28).

export interface ChecksPanelProps {
  /** Receives the heading, so the tabs can focus it once it mounts. */
  headingRef: Ref<HTMLHeadingElement>;
  /** Null outside a lesson layout. */
  view: CheckBarView | null;
  rows: CheckRowsState;
  /**
   * The quiz step, which "Пройти квиз" on the quiz row opens; undefined on a lesson without a quiz.
   */
  quizHref?: string;
}

export function ChecksPanel({ headingRef, view, rows, quizHref }: ChecksPanelProps): ReactElement {
  // Both terms: a session that expired on load read no state and is not unreadable, so the tab
  // shows only its heading (#425); a read that fails after a good one can leave it unreadable
  // with the state and its rows kept (B30, B34).
  const isStateErrorShown = view !== null && view.state === null && view.isStateUnreadable;
  return (
    // proto.css: the panel's blocks `space-4` apart within the 70ch measure, h2 at `text-xl`.
    <div className="flex max-w-[70ch] flex-col gap-4">
      <h2 ref={headingRef} id={CHECKS_HEADING_ID} tabIndex={-1} className="text-xl font-semibold">
        {checksHeading}
      </h2>
      <KeepFocusInChecksPanel>
        {isStateErrorShown ? (
          <CheckStateError isSessionExpired={view.phase === "session-expired"} />
        ) : null}
        {view === null ? null : <CheckRows view={view} rows={rows} quizHref={quizHref} />}
      </KeepFocusInChecksPanel>
    </div>
  );
}
