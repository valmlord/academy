"use client";

import Link from "next/link";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { Spinner } from "@/components/ui/spinner";
import { openQuizLabel, reconnectLabel } from "@/lib/copy";
import { focusRunButton, RUN_CHECKS_SELECTOR, useCheckRun } from "./check-run-context";

// The top of the output tab (design/pages/lesson-practice/prototype.html): why no run can start, then what the last
// one did. Not a live region: check-run-provider.tsx speaks the same text from one that is always in the page.

export function CheckRunLine(): ReactElement | null {
  const run = useCheckRun();
  // ia.md R2 item 3: a control removed while it holds focus sends focus to the run button,
  // never to body. React runs a ref's cleanup before it removes the node
  // (commitDeletionEffectsOnFiber, case 5, in react-dom 19.3.1 and in Next's vendored
  // 19.3.0-canary-278794d7, which the app runs; CB25 pins the first only), so the cleanup still
  // sees the focus and needs no blur event. Stable: a new callback would run the cleanup on every
  // render, moving focus to the run button and back, since React refocuses an element still in
  // the page after a commit (CB27).
  const keepFocusOnRun = useCallback((node: HTMLElement | null) => {
    if (node === null) return;
    return () => {
      if (document.activeElement === node) focusRunButton();
    };
  }, []);
  if (run === null) return null;
  const { display, text, quizLinkHref, runStartedAt } = run;
  const isLineShown = text !== "" || display.isSpinnerShown || display.isReconnectShown;
  if (display.runChecksReason === null && !isLineShown) return null;
  return (
    // The notifications read the fallback to find the run button when a focused control of the line is gone.
    <div data-focus-fallback={RUN_CHECKS_SELECTOR} className="flex flex-col gap-4">
      {display.runChecksReason === null ? null : (
        <p className="text-sm text-muted-foreground">{display.runChecksReason}</p>
      )}
      {isLineShown ? (
        <div className="flex flex-wrap items-center gap-2">
          {display.isSpinnerShown ? (
            // Not a `status`: ui/spinner.tsx defaults to role="status".
            <Spinner role={undefined} aria-label={undefined} aria-hidden />
          ) : null}
          <p>
            {text}
            {/* Only here, with its full stop, so the line is announced without the link. */}
            {quizLinkHref === null ? null : (
              <>
                {". "}
                <Link ref={keepFocusOnRun} href={quizLinkHref} className={inlineLinkClassName}>
                  {openQuizLabel}
                </Link>
              </>
            )}
          </p>
          {display.isTimerShown && runStartedAt !== null ? (
            <RunTimer startedAt={runStartedAt.getTime()} />
          ) : null}
          {display.isReconnectShown ? (
            <Button
              ref={keepFocusOnRun}
              type="button"
              variant="outline"
              size="sm"
              onClick={run.reconnect}
            >
              {reconnectLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The timer ticks once a second and shows whole seconds as M:SS. */
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/**
 * M:SS since the run's start on the server (checks.md "Containers and order"), against this
 * browser's clock; a clock behind the server's shows 0:00, not a negative time.
 */
function RunTimer({ startedAt }: { startedAt: number }): ReactElement {
  const [seconds, setSeconds] = useState(() => elapsedSeconds(startedAt));
  useEffect(() => {
    setSeconds(elapsedSeconds(startedAt));
    const id = setInterval(() => setSeconds(elapsedSeconds(startedAt)), MS_PER_SECOND);
    return () => clearInterval(id);
  }, [startedAt]);
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = String(seconds % SECONDS_PER_MINUTE).padStart(2, "0");
  return (
    <span role="timer" className="text-muted-foreground tabular-nums">
      {`${minutes}:${rest}`}
    </span>
  );
}

function elapsedSeconds(startedAt: number): number {
  return Math.max(0, Math.floor((Date.now() - startedAt) / MS_PER_SECOND));
}
