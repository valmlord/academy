"use client";

import { cn } from "cn";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import type * as React from "react";

// shadcn ToggleGroup, single, spacing 0 (design/system/proto.css `.toggle-group`, README "Exam screen"): a muted
// track whose selected item is the Tabs pill (background, 1px muted-foreground border, the card's shadow-sm),
// measured 4.816:1 / 5.857:1 on muted. Radix renders a single group's items as role="radio" with aria-checked;
// the root's role is the caller's (README draws role="group"). Focus is the global ring.

function ToggleGroup({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root>): React.JSX.Element {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      className={cn(
        "inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg bg-muted p-1",
        className,
      )}
      {...props}
    />
  );
}

function ToggleGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item>): React.JSX.Element {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(
        "inline-flex min-h-8 cursor-pointer items-center justify-center gap-2 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap text-muted-foreground tabular-nums hover:text-foreground aria-checked:border-muted-foreground aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-[0_1px_2px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)] dark:aria-checked:shadow-[0_1px_2px_0_color-mix(in_oklab,var(--background)_60%,transparent)]",
        className,
      )}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
