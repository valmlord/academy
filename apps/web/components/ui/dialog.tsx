"use client";

import { cn } from "cn";
import { Dialog as DialogPrimitive } from "radix-ui";
import type * as React from "react";

// shadcn Dialog for design/system/proto.css `dialog.dialog` (#764): a panel 2.5rem from the top, as high as its
// content up to 5rem less than the window; in a window of 30rem or less the whole panel scrolls, elsewhere the body.
// Root, header, title and close button are ui/sheet.tsx's, which is a Radix Dialog too. The overlay is not: the
// Sheet's fades out, and Radix returns focus only once the content is unmounted, so nothing here animates. The caller
// renders the close button right after the header, where the prototype has it (the Sheet's own comes last).

function DialogContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>): React.JSX.Element {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className="fixed inset-0 z-70 bg-[color-mix(in_oklab,var(--foreground)_50%,transparent)] dark:bg-[color-mix(in_oklab,var(--background)_70%,transparent)]"
      />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        // The dialog has a title and no description.
        aria-describedby={undefined}
        className={cn(
          "fixed inset-x-0 top-10 z-70 mx-auto flex max-h-[calc(100dvh-5rem)] w-[min(42rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-md border bg-background text-foreground shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--foreground)_14%,transparent)] dark:shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--background)_80%,transparent)] [@media(height<=30rem)]:top-2 [@media(height<=30rem)]:block [@media(height<=30rem)]:max-h-[calc(100dvh-1rem)] [@media(height<=30rem)]:overflow-y-auto",
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">): React.JSX.Element {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "min-h-0 overflow-y-auto px-4 pb-4 max-[30rem]:px-2 [@media(height<=30rem)]:overflow-visible",
        className,
      )}
      {...props}
    />
  );
}

/**
 * For `onCloseAutoFocus`, which Radix calls from a timer after the content is gone. When a link closed the dialog, the
 * page it opened may have focused its heading before the timer, so focus moves only while no element has it.
 */
function returnFocusUnlessTaken(event: Event, returnFocus: () => void): void {
  event.preventDefault();
  if (document.activeElement === document.body) returnFocus();
}

export { DialogBody, DialogContent, returnFocusUnlessTaken };
