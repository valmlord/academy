"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Toggle as TogglePrimitive } from "radix-ui";
import type * as React from "react";

// shadcn Toggle (design/system/proto.css `.toggle`, README "Exam screen"). Departures from the registry style:
// its pressed look (bg-muted alone) measures 1.090:1 on background, so pressed adds a 2px primary edge (border
// plus an inset shadow) over the muted fill; the ring/50 halo is replaced by the global ring; no shadow-xs
// (shadows only on cards, menus and dialogs); aria-disabled shows the not-allowed cursor.
// The header theme toggle (variant `theme`) is the outline look, but it is pressed on every dark page, so a primary
// edge there would put the accent in every dark header: it keeps the input edge (README inventory row Toggle).
const PRESSED_EDGE =
  "aria-pressed:border-primary aria-pressed:shadow-[inset_0_0_0_1px_var(--primary)]";

const toggleVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-md border border-transparent bg-transparent text-sm font-medium whitespace-nowrap text-foreground transition-[background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--background))] motion-reduce:transition-none aria-disabled:cursor-not-allowed aria-pressed:bg-muted aria-pressed:hover:bg-muted [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: PRESSED_EDGE,
        outline: `border-input bg-background ${PRESSED_EDGE}`,
        theme: "border-input bg-background",
      },
      size: {
        default: "min-h-9 min-w-9 px-3",
        "icon-sm": "min-h-8 min-w-8 p-0",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> &
  VariantProps<typeof toggleVariants>): React.JSX.Element {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      data-variant={variant}
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Toggle, toggleVariants };
