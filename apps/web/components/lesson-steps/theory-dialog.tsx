"use client";

import Link from "next/link";
import { type ReactElement, type ReactNode, useId, useRef } from "react";
import { THEORY_TEXT_ID } from "@/components/lesson/lesson-panels";
import { DialogContent, returnFocusUnlessTaken } from "@/components/ui/dialog";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { Sheet, SheetCloseButton, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { stepTitle, theoryPageLinkLabel } from "@/lib/copy";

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

/** The lesson text over the quiz or practice step (reference-structure.md A764-5), proto.css `.dialog-text`. */
export function TheoryDialog({
  lessonTitle,
  pageHref,
  text,
  isOpen,
  onClose,
  returnFocus,
}: TheoryDialogProps): ReactElement {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleTextId = useId();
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
