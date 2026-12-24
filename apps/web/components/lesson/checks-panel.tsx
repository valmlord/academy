import type { ReactElement } from "react";
import { CheckRows } from "@/components/check-bar/check-rows";
import type { CheckRowsState } from "@/components/check-bar/check-rows-state";
import { CheckRunLine } from "@/components/check-bar/check-run-line";
import type { CheckBarView } from "@/lib/check-bar/machine";
import { checksHeading } from "@/lib/copy";
import { AttemptHistory } from "./attempt-history";
import { CheckStateError, KeepFocusInChecksPanel } from "./check-state-error";
import { CHECKS_HEADING_ID } from "./lesson-panels";
import type { AttemptHistoryState } from "./use-attempt-history";

// The output tab's panel (prototype `.checks-panel`): its hidden heading, which a state read again focuses, the line
// of the check run, then the check rows, or the check-state error in their place (B28), and the attempt history.

export interface ChecksPanelProps {
  /** Null outside a lesson layout. */
  view: CheckBarView | null;
  rows: CheckRowsState;
  /** Null on a page with no history to show. */
  history: AttemptHistoryState | null;
}

export function ChecksPanel({ view, rows, history }: ChecksPanelProps): ReactElement {
  // Both terms: a session that expired on load read no state and is not unreadable, so the tab
  // shows only its heading (#425); a read that fails after a good one can leave it unreadable
  // with the state and its rows kept (B30, B34).
  const isStateErrorShown = view !== null && view.state === null && view.isStateUnreadable;
  return (
    <div className="checks-panel">
      <h3 id={CHECKS_HEADING_ID} tabIndex={-1} className="sr-only">
        {checksHeading}
      </h3>
      <CheckRunLine />
      <KeepFocusInChecksPanel>
        {isStateErrorShown ? (
          <CheckStateError isSessionExpired={view.phase === "session-expired"} />
        ) : null}
        {view === null ? null : <CheckRows view={view} rows={rows} />}
      </KeepFocusInChecksPanel>
      {/* AC64 last clause: no section without a check state, and none for an unread history. */}
      {view?.state != null && history !== null && history.status.kind !== "unread" ? (
        <AttemptHistory
          view={view}
          status={history.status}
          openAttemptIds={history.openAttemptIds}
          onToggle={history.toggle}
          onRetry={history.retry}
          sectionRef={history.sectionRef}
          statusText={history.statusText}
          attachStatusContainer={history.attachStatusContainer}
        />
      ) : null}
    </div>
  );
}
