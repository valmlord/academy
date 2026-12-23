"use client";

import {
  type MouseEvent,
  type ReactElement,
  type RefObject,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { resultWordAndIcon } from "@/components/check-bar/check-row-view";
import { hasNoRunYet, RawError } from "@/components/check-bar/check-rows";
import { ICON_NOTE_CLASS_NAME } from "@/components/dashboard/icon-note";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";
import { StatusIcon } from "@/components/status-icon";
import { Button } from "@/components/ui/button";
import { ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import type { CheckBarView } from "@/lib/check-bar/machine";
import {
  attemptNumberLabel,
  checksEmptyText,
  historyEmptyText,
  historyErrorHeading,
  historyHeading,
  historyRemovedCheckNote,
  quizScoreCorrectPart,
  retryLabel,
} from "@/lib/copy";
import type { HistoryAttemptView, HistoryResultView } from "@/lib/progress/attempt-history";
import {
  attemptSummary,
  formatAttemptDate,
  HISTORY_HEADING_ID,
  type HistoryStatus,
  historyAttemptElementId,
} from "./attempt-history-view";

// The attempt history of the checks tab (design/pages/lesson/acceptance.md "Attempt history",
// README "Attempt row" and "Attempt panel"): attempt-history-view.ts decides what it says, this
// file draws it.

export interface AttemptHistoryProps {
  view: CheckBarView;
  status: Exclude<HistoryStatus, { kind: "unread" }>;
  openAttemptIds: ReadonlySet<string>;
  onToggle(attemptId: string): void;
  onRetry(event: MouseEvent<HTMLButtonElement>): void;
  sectionRef: RefObject<HTMLElement | null>;
  /** The status container's text, written by use-history-status-text.ts. */
  statusText: string;
  attachStatusContainer(node: HTMLDivElement | null): void;
}

// The ". " between the fields of a row, read but not shown (A72-19).
const FIELD_JOINT = ". ";

// The check rows' list and trigger, so both lists of the panel line up (proto.css `.check-list`,
// `.check-row-trigger, .history-plain`).
const LIST_CLASS_NAME = "flex flex-col rounded-lg border [&>li+li]:border-t";
const ROW_GRID_CLASS_NAME =
  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 text-left";

function subscribeToNothing(): () => void {
  return () => undefined;
}

/**
 * False in the server render and in hydration, true after, so a date in the browser's zone never
 * differs from the server's HTML.
 */
function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

export function AttemptHistory({
  view,
  status,
  openAttemptIds,
  onToggle,
  onRetry,
  sectionRef,
  statusText,
  attachStatusContainer,
}: AttemptHistoryProps): ReactElement {
  const isError = status.kind === "error";
  return (
    <section ref={sectionRef} className="flex flex-col gap-2">
      {/* One element in every state, so focus on it stays when the state changes. */}
      <h3 id={HISTORY_HEADING_ID} tabIndex={-1} className="text-lg font-semibold">
        {isError ? (
          <span className={ICON_NOTE_CLASS_NAME}>
            <StatusIcon kind="info" />
            <span>{historyErrorHeading}</span>
          </span>
        ) : (
          historyHeading
        )}
      </h3>
      {/* One case writes it, once per page view (use-history-status-text.ts). Outside the status
          branch below, so the error to loaded change keeps the same element. */}
      <div
        ref={attachStatusContainer}
        id="history-status"
        className="sr-only"
        role="status"
        aria-live="polite"
      >
        {statusText}
      </div>
      {status.kind === "error" ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={onRetry}
        >
          {retryLabel}
        </Button>
      ) : status.history.attempts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {hasNoRunYet(view) ? checksEmptyText : historyEmptyText}
        </p>
      ) : (
        <ul aria-labelledby={HISTORY_HEADING_ID} className={LIST_CLASS_NAME}>
          {status.history.attempts.map((attempt) => (
            <AttemptRow
              key={attempt.attemptId}
              attempt={attempt}
              isOpen={openAttemptIds.has(attempt.attemptId)}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface AttemptRowProps {
  attempt: HistoryAttemptView;
  isOpen: boolean;
  onToggle(attemptId: string): void;
}

function AttemptRow({ attempt, isOpen, onToggle }: AttemptRowProps): ReactElement {
  const panelId = useId();
  const elementId = historyAttemptElementId(attempt.attemptId);
  if (attempt.results.length === 0) {
    // A72-14: nothing to open, so no button and no Tab stop; a deep link can still focus it.
    return (
      <li id={elementId} tabIndex={-1} className={ROW_GRID_CLASS_NAME}>
        <AttemptFields attempt={attempt} />
      </li>
    );
  }
  return (
    <li>
      {/* No data-check-row, so no selector of the check rows matches an attempt. */}
      <button
        id={elementId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        className={`group w-full cursor-pointer hover:bg-accent hover:text-accent-foreground ${ROW_GRID_CLASS_NAME}`}
        onClick={() => onToggle(attempt.attemptId)}
      >
        <AttemptFields attempt={attempt} />
      </button>
      <div id={panelId} hidden={!isOpen} className="pr-4 pb-4 pl-12">
        <ul className="flex flex-col gap-4">
          {attempt.results.map((result) => (
            <AttemptResult key={result.checkId} result={result} />
          ))}
        </ul>
      </div>
    </li>
  );
}

/** The status icon, then the Item content: number, date and summary, joined by hidden ". ". */
function AttemptFields({ attempt }: { attempt: HistoryAttemptView }): ReactElement {
  const isHydrated = useIsHydrated();
  const summary = attemptSummary(attempt.results);
  return (
    <>
      <StatusIcon kind={summary.icon} />
      <ItemContent>
        <ItemTitle>
          {attemptNumberLabel(attempt.number)}
          <span className={srOnlyInlineClassName}>{FIELD_JOINT}</span>
        </ItemTitle>
        <ItemDescription>
          <time dateTime={attempt.startedAt.toISOString()}>
            {isHydrated ? formatAttemptDate(attempt.startedAt, new Date()) : null}
          </time>
          {isHydrated ? <span className={srOnlyInlineClassName}>{FIELD_JOINT}</span> : null}
        </ItemDescription>
        <ItemDescription>{summary.text}</ItemDescription>
      </ItemContent>
    </>
  );
}

function AttemptResult({ result }: { result: HistoryResultView }): ReactElement {
  const [isRawErrorExpanded, setRawErrorExpanded] = useState(false);
  const { word, icon } = resultWordAndIcon(result);
  const scoreLine =
    result.quizCounts === null
      ? null
      : quizScoreCorrectPart(result.quizCounts.correctCount, result.quizCounts.questionCount);
  return (
    <li className="flex flex-col gap-2">
      {result.title === null ? (
        <>
          <p className="font-medium wrap-anywhere">
            <code>{result.checkId}</code>
          </p>
          <p className="text-sm text-muted-foreground">{historyRemovedCheckNote}</p>
        </>
      ) : (
        <p className="font-medium wrap-anywhere">{result.title}</p>
      )}
      <p>
        <span className="inline-flex items-center gap-1.5 text-sm">
          <StatusIcon kind={icon} />
          {word}
        </span>
      </p>
      {/* A quiz send stores no grader message (lib/quiz/record.ts); its line is the send's score. */}
      {scoreLine !== null ? <p className="text-sm">{scoreLine}</p> : null}
      {/* As in a check row: a blank message would draw an empty box. */}
      {scoreLine === null && result.message !== null && result.message.trim() !== "" ? (
        <pre className="rounded-md bg-muted px-3 py-2 font-mono text-sm whitespace-pre-wrap text-foreground wrap-anywhere">
          {result.message}
        </pre>
      ) : null}
      {result.status === "error" && result.rawError !== null ? (
        <RawError
          text={result.rawError}
          isExpanded={isRawErrorExpanded}
          onToggle={() => setRawErrorExpanded((held) => !held)}
          buttonRef={null}
        />
      ) : null}
    </li>
  );
}
