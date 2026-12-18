"use client";

import { cn } from "cn";
import { Tabs as TabsPrimitive } from "radix-ui";
import type * as React from "react";

// Mirrors design/system/proto.css `.tabs`, `.tabs-list`, `.tabs-trigger`, `.tabs-content`. Unselected
// triggers use muted-foreground, never a translucent foreground (README: no opacity on text). The selected
// trigger has the background, a 1px muted-foreground border and the prototype's --shadow-sm, written per
// theme as card.tsx does; the README rejects dark border-input (2.757:1). Focus is the global ring: the
// registry's focus and outline utilities are removed, including outline-none on the panel, whose
// tabindex=0 makes it a Tab stop that must show the ring (WCAG 2.4.7). The line variant (proto.css
// `.tabs-list[data-variant="line"]`, #517) is opt-in, so the one-pane switch keeps the pill: no track, a 1px
// border rule, the selected trigger in foreground with a 2px foreground bar on the rule, triggers space-6
// apart and space-6 above the panel. It adds no outline or ring utility, so the global ring stays. No icons
// or vertical layout: no state uses them.

// Exported for the one-pane switch (#106), a hand-built tablist that must look exactly like these tabs.
export const tabsListClassName =
  "inline-flex w-fit flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground";
export const tabsTriggerClassName =
  "inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-transparent px-3 py-1 text-sm font-medium text-muted-foreground aria-selected:border-muted-foreground aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-[0_1px_2px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)] dark:aria-selected:shadow-[0_1px_2px_0_color-mix(in_oklab,var(--background)_60%,transparent)]";
const lineListClassName =
  "flex w-full flex-wrap items-center gap-x-6 gap-y-1 border-b border-border text-muted-foreground";
const lineTriggerClassName =
  "relative inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-muted-foreground transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 hover:text-foreground aria-selected:text-foreground aria-selected:after:bg-foreground";

export type TabsVariant = "default" | "line";

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>): React.JSX.Element {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex min-w-0 flex-col gap-2 has-[>[data-variant=line]]:gap-6", className)}
      {...props}
    />
  );
}

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: TabsVariant }): React.JSX.Element {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(variant === "line" ? lineListClassName : tabsListClassName, className)}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & {
  variant?: TabsVariant;
}): React.JSX.Element {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-variant={variant}
      className={cn(variant === "line" ? lineTriggerClassName : tabsTriggerClassName, className)}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>): React.JSX.Element {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("min-w-0", className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
