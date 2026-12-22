"use client";

import { MenuIcon } from "lucide-react";
import { type ReactElement, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { menuLabel } from "@/lib/copy";
import { FrameNav } from "./frame-nav";

// The header's menu button and its Sheet (frame-and-steps.md "The two Sheets", side left where the sidebar is):
// the same list as the sidebar, read from the same provider. A link press closes the Sheet at once; Esc, the
// close button and the scrim close it too, and Radix returns focus to the button. `data-frame-menu` is what the
// globals.css rule hides from 64rem on a frame page, where the sidebar shows the list.
export function MenuSheet(): ReactElement {
  const [isOpen, setOpen] = useState(false);
  const titleId = useId();
  const navRef = useRef<HTMLElement>(null);
  // Radix's own open focus skips links (FocusScope removeLinks) and would land on the close button; the Sheet
  // opens on its first place instead (README inventory row Sheet).
  function focusFirstLink(event: Event): void {
    const firstLink = navRef.current?.querySelector("a");
    if (firstLink === null || firstLink === undefined) return;
    event.preventDefault();
    firstLink.focus();
  }

  return (
    <Sheet open={isOpen} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm" data-frame-menu className="-ml-2">
          <MenuIcon />
          {menuLabel}
        </Button>
      </SheetTrigger>
      {/* The title carries its own id for the nav's name, so the dialog is named by the same id (Radix would point
          aria-labelledby at its generated one). */}
      <SheetContent side="left" aria-labelledby={titleId} onOpenAutoFocus={focusFirstLink}>
        <SheetHeader>
          <SheetTitle id={titleId}>{menuLabel}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-6 px-3 pt-2 pb-8">
          <nav ref={navRef} aria-labelledby={titleId}>
            <FrameNav tone="sheet" onNavigate={() => setOpen(false)} />
          </nav>
        </div>
      </SheetContent>
    </Sheet>
  );
}
