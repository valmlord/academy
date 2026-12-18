import { cn } from "cn";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleXIcon,
  ClockIcon,
  InfoIcon,
  Loader2Icon,
  LockIcon,
  type LucideIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type * as React from "react";

// design/system/proto.css `.status-icon`: one icon per status, each a different shape, because
// colour is never the only signal; README "Custom pieces": the app draws them with lucide icons of
// the same meaning. Always `aria-hidden`: the word next to it carries the status. 1.25rem, the line
// height of the text-sm it sits by.
// Two deviations from the design. `queued` is a clock, not the dashed ring: CircleDashed is already
// `muted` ("Не запускалась"), and two statuses must not share a shape. Under reduced motion
// `running` stops and keeps its open ring, as `ui/spinner.tsx` does, instead of turning into a
// dotted ring.
// `chosen` is not a status but the quiz review mark "Ваш ответ" (#36): proto.css draws a foreground
// ring with a solid dot of `space-2`, 0.4 of the ring. Lucide CircleDot has that shape, but its dot
// (r 1, stroke 2) spans 4 of the ring's 22 units; a stroke of 7 on that circle makes it 9.
// Not mirrored: `running-still` (a run in a snapshot that is not updated, F18.3) and proto.css's
// forced-colours rule, which repaints CSS-drawn rings; a lucide SVG is stroked in currentColor, which
// forced colours already map to the system text colour.

export type StatusIconKind =
  | "success"
  | "destructive"
  | "warning"
  | "muted"
  | "info"
  | "queued"
  | "running"
  | "closed"
  | "chosen";

const ICONS: Record<StatusIconKind, { icon: LucideIcon; className: string }> = {
  success: { icon: CircleCheckIcon, className: "text-success" },
  destructive: { icon: CircleXIcon, className: "text-destructive" },
  warning: { icon: TriangleAlertIcon, className: "text-warning" },
  muted: { icon: CircleDashedIcon, className: "text-muted-foreground" },
  info: { icon: InfoIcon, className: "text-info" },
  queued: { icon: ClockIcon, className: "text-info" },
  running: {
    icon: Loader2Icon,
    className: "text-info animate-[spin_800ms_linear_infinite] motion-reduce:animate-none",
  },
  closed: { icon: LockIcon, className: "text-destructive" },
  // CircleDot draws the dot first, then the ring.
  chosen: {
    icon: CircleDotIcon,
    className: "text-foreground [&>circle:first-child]:[stroke-width:7]",
  },
};

export function StatusIcon({
  kind,
  className,
}: {
  kind: StatusIconKind;
  className?: string;
}): React.JSX.Element {
  const { icon: Icon, className: kindClassName } = ICONS[kind];
  return (
    <Icon
      aria-hidden
      data-status={kind}
      className={cn("size-5 shrink-0", kindClassName, className)}
    />
  );
}
