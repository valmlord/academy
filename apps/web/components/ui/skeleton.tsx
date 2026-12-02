import { cn } from "cn";
import type * as React from "react";

// Mirrors design/system/proto.css `.skeleton`. The 1.6s period is a prototype value (--skeleton-period in
// proto.css), not a token, so it is an arbitrary value here, and the pulse stops under reduced motion (README,
// "Motion and reduced motion"). Not the registry's `animate-pulse`: that is 2s on another curve.
function Skeleton({ className, ...props }: React.ComponentProps<"div">): React.JSX.Element {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "h-4 rounded-md bg-accent animate-[pulse_1.6s_ease-in-out_infinite] motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
