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
// apart and space-6 above the panel. It adds no outline or ring utility, so the global ring stays. The strip
// variant (proto.css `.tabs-list[data-variant="strip"]`, #764) is flush on its panel: 1px between tabs, the
// selected one on the panel's surface with a 2px primary line at its top; a strip too long for its region scrolls
// sideways, so its ring is inset, where the strip cannot cut it. No icons or vertical layout: no state uses them.

// Exported for the one-pane switch (#106), a hand-built tablist that must look exactly like these tabs.
export const tabsListClassName =
  "inline-flex w-fit flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground";
export const tabsTriggerClassName =
  "inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-transparent px-3 py-1 text-sm font-medium text-muted-foreground aria-selected:border-muted-foreground aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-[0_1px_2px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)] dark:aria-selected:shadow-[0_1px_2px_0_color-mix(in_oklab,var(--background)_60%,transparent)]";
const lineListClassName =
  "flex w-full flex-wrap items-center gap-x-6 gap-y-1 border-b border-border text-muted-foreground";
const lineTriggerClassName =
  "relative inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-muted-foreground transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 hover:text-foreground aria-selected:text-foreground aria-selected:after:bg-foreground";

const stripListClassName =
  "flex w-full flex-none flex-nowrap overflow-x-auto overflow-y-hidden border-b border-border bg-muted text-muted-foreground";
const stripTriggerClassName =
  "inline-flex min-h-8 flex-none cursor-pointer items-center gap-2 border-r border-border px-3 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:-outline-offset-2 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-[inset_0_2px_0_var(--primary)]";

export type TabsVariant = "default" | "line" | "strip";

const LIST_CLASS_NAME: Record<TabsVariant, string> = {
  default: tabsListClassName,
  line: lineListClassName,
  strip: stripListClassName,
};
const TRIGGER_CLASS_NAME: Record<TabsVariant, string> = {
  default: tabsTriggerClassName,
  line: lineTriggerClassName,
  strip: stripTriggerClassName,
};

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>): React.JSX.Element {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn(
        "flex min-w-0 flex-col gap-2 has-[>[data-variant=line]]:gap-6 has-[>[data-variant=strip]]:gap-0",
        className,
      )}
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
      className={cn(LIST_CLASS_NAME[variant], className)}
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
      className={cn(TRIGGER_CLASS_NAME[variant], className)}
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
