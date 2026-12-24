"use client";

import { InfoIcon } from "lucide-react";
import Link from "next/link";
import {
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { THEORY_TEXT_ID } from "@/components/lesson/lesson-panels";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogContent, returnFocusUnlessTaken } from "@/components/ui/dialog";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { Sheet, SheetCloseButton, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  continueWorkLabel,
  idleStopMessage,
  idleWarningMessage,
  stepTitle,
  theoryPageLinkLabel,
} from "@/lib/copy";
import {
  IDLE_CLEARED_EVENT,
  IDLE_CONTINUE_EVENT,
  IDLE_STEP_LEFT_EVENT,
  IDLE_STOPPED_EVENT,
  IDLE_WARNING_EVENT,
  parseIdleStoppedDetail,
  parseIdleWarningDetail,
} from "@/lib/environment/idle";

type IdleNotice = { kind: "warning"; minutes: number } | { kind: "stopped" };

function detailOf(event: Event): unknown {
  return event instanceof CustomEvent ? event.detail : null;
}

export interface TheoryDialogProps {
  lessonTitle: string;
  /** The lesson's theory step. */
  pageHref: string;
  /** The server-rendered text, or its load error. */
  text: ReactNode;
  isOpen: boolean;
  onClose: () => void;
  /** Focuses the control that opened the dialog. */
  returnFocus: () => void;
}

/**
 * The lesson text over the quiz or practice step (reference-structure.md A764-5), proto.css `.dialog-text`. Mounted
 * also while closed: an idle warning is sent once, and it may come before the dialog opens.
 */
export function TheoryDialog({
  lessonTitle,
  pageHref,
  text,
  isOpen,
  onClose,
  returnFocus,
}: TheoryDialogProps): ReactElement {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const titleTextId = useId();
  const notice = useIdleNotice(noticeRef, titleRef);
  return (
    <Sheet
      open={isOpen}
      onOpenChange={(isNowOpen) => {
        if (!isNowOpen) onClose();
      }}
    >
      <DialogContent
        className="h-[calc(100dvh-5rem)] w-[min(56rem,calc(100vw-2rem))] [@media(height<=30rem)]:h-auto"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => returnFocusUnlessTaken(event, returnFocus)}
      >
        <SheetHeader className="flex-row items-start gap-2.5 pb-4 pl-5">
          <SheetTitle ref={titleRef} tabIndex={-1} className="text-xl [overflow-wrap:anywhere]">
            {/* Radix names the dialog by an id of its own on the title, so the text's group needs another one. */}
            <span id={titleTextId}>{stepTitle("theory", lessonTitle)}</span>
          </SheetTitle>
        </SheetHeader>
        <p className="px-5 pb-3 text-sm">
          <Link
            href={pageHref}
            className={`inline-flex min-h-6 items-center ${inlineLinkClassName}`}
            onNavigate={onClose}
          >
            {theoryPageLinkLabel}
          </Link>
        </p>
        {notice === null ? null : (
          <div ref={noticeRef} className="px-5 pb-3">
            <IdleNoticeAlert notice={notice} />
          </div>
        )}
        <div
          id={THEORY_TEXT_ID}
          // Focusable, so the keyboard can scroll it.
          tabIndex={0}
          role="group"
          aria-labelledby={titleTextId}
          className="min-h-0 flex-1 overflow-y-auto border-t px-5 pt-4 pb-8 focus-visible:-outline-offset-2 [@media(height<=30rem)]:overflow-visible [&>.prose]:max-w-none"
        >
          {text}
        </div>
        <SheetCloseButton size="icon-sm" />
      </DialogContent>
    </Sheet>
  );
}

/** The page's idle warning or stop, which the dialog covers. The events are the notifications region's. */
function useIdleNotice(
  noticeRef: RefObject<HTMLElement | null>,
  titleRef: RefObject<HTMLElement | null>,
): IdleNotice | null {
  const [notice, setNotice] = useState<IdleNotice | null>(null);
  useEffect(() => {
    // Focus moves before the notice goes: once the focused button is gone, Radix moves focus to the dialog itself.
    function replaceNotice(next: IdleNotice | null): void {
      if (noticeRef.current?.contains(document.activeElement) === true) titleRef.current?.focus();
      setNotice(next);
    }
    function onWarning(event: Event): void {
      const minutes = parseIdleWarningDetail(detailOf(event));
      if (minutes !== null) setNotice({ kind: "warning", minutes });
    }
    // A detail with no practice step path is a plain clear, as in the notifications region.
    function onStopped(event: Event): void {
      const isStopped = parseIdleStoppedDetail(detailOf(event)) !== null;
      replaceNotice(isStopped ? { kind: "stopped" } : null);
    }
    const onGone = (): void => replaceNotice(null);
    window.addEventListener(IDLE_WARNING_EVENT, onWarning);
    window.addEventListener(IDLE_STOPPED_EVENT, onStopped);
    window.addEventListener(IDLE_CLEARED_EVENT, onGone);
    window.addEventListener(IDLE_STEP_LEFT_EVENT, onGone);
    return () => {
      window.removeEventListener(IDLE_WARNING_EVENT, onWarning);
      window.removeEventListener(IDLE_STOPPED_EVENT, onStopped);
      window.removeEventListener(IDLE_CLEARED_EVENT, onGone);
      window.removeEventListener(IDLE_STEP_LEFT_EVENT, onGone);
    };
  }, [noticeRef, titleRef]);
  return notice;
}

// No live role: the notifications region speaks the same text also while a dialog is open.
function IdleNoticeAlert({ notice }: { notice: IdleNotice }): ReactElement {
  return (
    <Alert role={undefined}>
      <InfoIcon aria-hidden className="text-info" />
      <AlertTitle>
        {notice.kind === "warning" ? idleWarningMessage(notice.minutes) : idleStopMessage}
      </AlertTitle>
      {notice.kind === "warning" ? (
        <div className="col-start-2 mt-2">
          <Button
            type="button"
            size="sm"
            onClick={() => window.dispatchEvent(new Event(IDLE_CONTINUE_EVENT))}
          >
            {continueWorkLabel}
          </Button>
        </div>
      ) : null}
    </Alert>
  );
}
