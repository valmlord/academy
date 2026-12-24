"use client";

import { cn } from "cn";
import { Popover as PopoverPrimitive } from "radix-ui";
import type * as React from "react";

// shadcn Popover for design/system/proto.css `.popover`: 20rem wide, a 1px border and the prototype's --shadow-md,
// no open or close animation. Departure from the registry: no Portal, so the panel follows its trigger in DOM and Tab
// order and stays inside the region it belongs to.

function Popover(props: React.ComponentProps<typeof PopoverPrimitive.Root>): React.JSX.Element {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger(
  props: React.ComponentProps<typeof PopoverPrimitive.Trigger>,
): React.JSX.Element {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
  className,
  align = "start",
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>): React.JSX.Element {
  return (
    <PopoverPrimitive.Content
      data-slot="popover-content"
      align={align}
      sideOffset={sideOffset}
      className={cn(
        "z-50 w-80 max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-4 text-sm text-popover-foreground shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--foreground)_14%,transparent)] dark:shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--background)_80%,transparent)]",
        className,
      )}
      {...props}
    />
  );
}

export { Popover, PopoverContent, PopoverTrigger };
