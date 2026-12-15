import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

// Mirrors design/system/proto.css `.badge`: no fixed height (22px from padding and the text-xs line), the
// radius-md corner, a 1px transparent border. Never interactive in #30, so no hover, focus or invalid
// styles; the registry's focus utilities would also override the global focus ring. Only the variants a
// page state uses are kept: secondary (module available, lesson in progress), outline (lesson
// type), outline with the muted tone (module being prepared, lesson not started; proto
// `[data-tone="muted"]`), success (lesson passed) and outline with the destructive tone (lesson
// not passed).
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1 rounded-md border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        secondary: "bg-secondary text-secondary-foreground",
        outline: "border-border bg-transparent text-foreground",
        success: "bg-success text-success-foreground",
      },
      tone: {
        default: "",
        muted: "text-muted-foreground",
        // cva puts tone classes after the variant's, so cn lets these win over outline's colour and
        // border.
        destructive: "text-destructive border-destructive",
      },
    },
    defaultVariants: {
      variant: "secondary",
      tone: "default",
    },
  },
);

// proto.css `.badge .status-icon` and design/system/README.md: an icon in a Badge is one text-xs
// line (1rem) in the Badge's own colour, with a 1px stroke (1.5 of lucide's 24-unit viewBox at
// 16px). Passed to StatusIcon's className, whose cn merge overrides its own size and kind colour.
export const BADGE_STATUS_ICON_CLASS_NAME = "size-4 text-current [stroke-width:1.5]";

function Badge({
  className,
  variant = "secondary",
  tone = "default",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>): React.JSX.Element {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      data-tone={tone === "muted" || tone === "destructive" ? tone : undefined}
      className={cn(badgeVariants({ variant, tone }), className)}
      {...props}
    />
  );
}

export { Badge };
