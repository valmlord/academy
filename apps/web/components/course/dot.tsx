import { cn } from "cn";
import type { ReactElement } from "react";

export type DotFill = "empty" | "half" | "full" | "crossed";

// design/system/proto.css `.dot`. Every shape is drawn in the text colour, so one class switches it to CanvasText in
// forced colours, where the browser would otherwise drop the backgrounds that tell the shapes apart.
const FILL_CLASS_NAME: Record<DotFill, string> = {
  empty: "size-2.5 text-primary",
  half: "size-2.5 bg-[linear-gradient(90deg,transparent_50%,currentColor_50%)] text-primary",
  full: "size-2.5 bg-current text-primary",
  crossed:
    "size-3 bg-[linear-gradient(45deg,transparent_44%,currentColor_44%_56%,transparent_56%),linear-gradient(-45deg,transparent_44%,currentColor_44%_56%,transparent_56%)] text-destructive",
};

/** The dot of a module or a step. Hidden from assistive technology: its words stand beside it as hidden text. */
export function Dot({ fill, className }: { fill: DotFill; className?: string }): ReactElement {
  return (
    <span
      aria-hidden="true"
      data-dot={fill}
      className={cn(
        "inline-block flex-none rounded-full border border-current forced-color-adjust-none forced-colors:text-[CanvasText]",
        FILL_CLASS_NAME[fill],
        className,
      )}
    />
  );
}
