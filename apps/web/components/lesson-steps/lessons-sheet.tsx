"use client";

import { type MouseEvent, type ReactElement, type ReactNode, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { moduleLessonsHeading } from "@/lib/copy";

// The module's lessons button of the step header below the rail breakpoint and its Sheet (frame-and-steps.md "The two
// Sheets", side right where the rail is): the rail's module line and list. Focus opens on the first link; a link
// press closes the Sheet before its navigation starts, and Radix returns focus to the button, where the arriving
// step page takes it to its h1. Esc, the close button and the scrim close it onto the button too.
export function LessonsSheet({ children }: { children: ReactNode }): ReactElement {
  const [isOpen, setOpen] = useState(false);
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);

  // Radix's own open focus skips links (FocusScope removeLinks) and would land on the close button.
  function focusFirstLink(event: Event): void {
    const firstLink = bodyRef.current?.querySelector("a");
    if (firstLink === null || firstLink === undefined) return;
    event.preventDefault();
    firstLink.focus();
  }

  // The list is server-rendered and handed in as children, so the press is caught on its way down to the link.
  function closeOnLinkPress(event: MouseEvent<HTMLDivElement>): void {
    if (event.target instanceof Element && event.target.closest("a") !== null) setOpen(false);
  }

  return (
    <Sheet open={isOpen} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline">{moduleLessonsHeading}</Button>
      </SheetTrigger>
      {/* Radix would name the dialog by its own generated id; the title carries this one instead. The Sheet has a
          title and no description. */}
      <SheetContent
        side="right"
        aria-labelledby={titleId}
        aria-describedby={undefined}
        onOpenAutoFocus={focusFirstLink}
      >
        <SheetHeader>
          <SheetTitle id={titleId}>{moduleLessonsHeading}</SheetTitle>
        </SheetHeader>
        <div
          ref={bodyRef}
          className="flex flex-col gap-6 px-3 pt-2 pb-8"
          onClickCapture={closeOnLinkPress}
        >
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
