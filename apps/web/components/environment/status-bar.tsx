"use client";

import Link from "next/link";
import { type ReactElement, useEffect, useId, useState } from "react";
import { StatusIcon } from "@/components/status-icon";
import { Button } from "@/components/ui/button";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { detailsLabel } from "@/lib/copy";
import { isStatusLineShown, type StatusView } from "./status-view";

// The line at the top of the environment region (proto.css `.workspace-line`, prototype.html F8.1, F8.4): the status
// with its icon or spinner and the start timer, the status action, and the error code behind its disclosure.

export interface StatusBarProps {
  view: StatusView | null;
  /** The course page, where the rejected state's action leads. */
  courseHref: string;
  onAct(): void;
}

export function StatusBar({ view, courseHref, onAct }: StatusBarProps): ReactElement | null {
  const detailsId = useId();
  const code = view?.detailsCode ?? null;
  // Collapsed again whenever the code changes, so a new error never opens already expanded.
  const [details, setDetails] = useState<{ code: string | null; isExpanded: boolean }>({
    code,
    isExpanded: false,
  });
  if (details.code !== code) setDetails({ code, isExpanded: false });
  const isExpanded = details.code === code && details.isExpanded;

  if (view === null || !isStatusLineShown(view)) return null;
  return (
    <div className="workspace-line">
      {view.startedAt !== null ? (
        // Not a `status`: ui/spinner.tsx defaults to role="status".
        <Spinner role={undefined} aria-label={undefined} aria-hidden />
      ) : view.icon !== null ? (
        <StatusIcon kind={view.icon} />
      ) : null}
      {/* Not a live region: the panel speaks the same text from an element that is always in the page. */}
      <p>
        {view.text}
        {view.startedAt === null ? null : (
          <>
            {" "}
            <StartTimer startedAt={view.startedAt} />
          </>
        )}
        {view.note === null ? null : (
          <span className="block text-muted-foreground">{view.note}</span>
        )}
        {view.agentKeyNote === null ? null : (
          // prototype.html F8.3: a warning note, the icon before the text; the colour stays the line's.
          <span className="flex items-start gap-1.5">
            <StatusIcon kind="warning" />
            {view.agentKeyNote}
          </span>
        )}
      </p>
      {view.action === null ? null : view.action.kind === "act" ? (
        <Button type="button" size="sm" data-status-action onClick={onAct}>
          {view.action.label}
        </Button>
      ) : (
        <Button asChild size="sm" data-status-action>
          <Link href={courseHref}>{view.action.label}</Link>
        </Button>
      )}
      {code === null ? null : (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={isExpanded}
            aria-controls={detailsId}
            className={collapsibleTriggerClassName}
            onClick={() => setDetails({ code, isExpanded: !isExpanded })}
          >
            {detailsLabel}
          </Button>
          <pre
            id={detailsId}
            hidden={!isExpanded}
            className="basis-full rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-pre-wrap text-foreground wrap-anywhere"
          >
            {code}
          </pre>
        </>
      )}
    </div>
  );
}

/** M:SS since `startedAt` (`performance.now()` time), as the prototype's `.timer`. */
function StartTimer({ startedAt }: { startedAt: number }): ReactElement {
  const [seconds, setSeconds] = useState(() => elapsedSeconds(startedAt));
  useEffect(() => {
    setSeconds(elapsedSeconds(startedAt));
    const id = setInterval(() => setSeconds(elapsedSeconds(startedAt)), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  const minutes = Math.floor(seconds / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return (
    <span role="timer" className="text-muted-foreground tabular-nums">
      {`${minutes}:${rest}`}
    </span>
  );
}

function elapsedSeconds(startedAt: number): number {
  return Math.max(0, Math.floor((performance.now() - startedAt) / 1000));
}
