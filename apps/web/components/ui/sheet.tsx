"use client";

import { cn } from "cn";
import { XIcon } from "lucide-react";
import { Dialog as SheetPrimitive } from "radix-ui";
import type * as React from "react";
import { Button } from "@/components/ui/button";
import { closeLabel } from "@/lib/copy";

// shadcn Sheet (new-york-v4) for design/system/proto.css `dialog.sheet`, README inventory row Sheet. Kept from the
// registry: the side panel w-3/4 up to sm:max-w-sm, bg-background, the side border, the overlay, the header and a
// font-semibold title. Departures: the shadow is the prototype's --shadow-md and the overlay its --scrim, as
// ui/alert-dialog.tsx draws them; the close button is a ghost icon Button named by closeLabel with the global
// ring, instead of the registry's opacity-70 X with an sr-only "Close"; it stays last in DOM, so Tab reaches it
// after the content. Radix's open auto-focus skips links (FocusScope removeLinks) and lands on the first non-link
// tabbable: in a Sheet whose content holds only links, that is this close button wherever it sits. A caller that
// wants a link focused handles onOpenAutoFocus, as frame/menu-sheet.tsx does. The slide and the fade play only
// without reduced motion (README "Motion and reduced motion"); the header pads the title clear of the close button
// (proto.css `.sheet-header`). z-70 as the alert dialog: above the tooltip (z-60) and the menus (z-50).

function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>): React.JSX.Element {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger(
  props: React.ComponentProps<typeof SheetPrimitive.Trigger>,
): React.JSX.Element {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

const SIDE_CLASS_NAME = {
  left: "inset-y-0 left-0 border-r motion-safe:data-[state=closed]:slide-out-to-left motion-safe:data-[state=open]:slide-in-from-left",
  right:
    "inset-y-0 right-0 border-l motion-safe:data-[state=closed]:slide-out-to-right motion-safe:data-[state=open]:slide-in-from-right",
} as const;

/** The close button of a Sheet and of a Dialog (ui/dialog.tsx), in the top right corner. */
function SheetCloseButton({ size }: { size: "icon" | "icon-sm" }): React.JSX.Element {
  return (
    <SheetPrimitive.Close asChild>
      <Button
        variant="ghost"
        size={size}
        aria-label={closeLabel}
        className="absolute top-3 right-3"
      >
        <XIcon />
      </Button>
    </SheetPrimitive.Close>
  );
}

function SheetContent({
  className,
  children,
  side = "right",
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: keyof typeof SIDE_CLASS_NAME;
}): React.JSX.Element {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-70 bg-[color-mix(in_oklab,var(--foreground)_50%,transparent)] motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 dark:bg-[color-mix(in_oklab,var(--background)_70%,transparent)]"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        // The Sheet has a title and no description.
        aria-describedby={undefined}
        className={cn(
          "fixed z-70 flex h-full w-3/4 flex-col overflow-y-auto bg-background text-foreground shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--foreground)_14%,transparent)] motion-safe:transition motion-safe:ease-in-out motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:duration-300 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:duration-500 sm:max-w-sm dark:shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--background)_80%,transparent)]",
          SIDE_CLASS_NAME[side],
          className,
        )}
        {...props}
      >
        {children}
        <SheetCloseButton size="icon" />
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">): React.JSX.Element {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 pt-4 pr-16 pb-2 pl-4", className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>): React.JSX.Element {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("text-lg font-semibold", className)}
      {...props}
    />
  );
}

export { Sheet, SheetCloseButton, SheetContent, SheetHeader, SheetTitle, SheetTrigger };
