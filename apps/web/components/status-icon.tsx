import { cn } from "cn";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  ClockIcon,
  ContrastIcon,
  InfoIcon,
  Loader2Icon,
  LockIcon,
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
// `chosen` is not a status but the quiz review mark "Ваш ответ" (#36), and the one icon drawn here:
// lucide's CircleDot has too small a dot for proto.css's ring with a dot of `space-2`.
// Forced colours do not repaint an svg's own colour, so `chosen` asks for CanvasText itself: in
// foreground it would vanish when the app theme and the system palette are opposite (dark on dark).
// `partial` is the lesson status "В процессе" (#525): lucide's contrast, a ring with its right half filled, as
// proto.css draws it with a gradient.
// Not mirrored: `running-still` (a run in a snapshot that is not updated, F18.3) and, for the status
// kinds, proto.css's forced-colours rule: they keep their status colours there.

export type StatusIconKind =
  | "success"
  | "destructive"
  | "warning"
  | "muted"
  | "info"
  | "queued"
  | "running"
  | "closed"
  | "chosen"
  | "partial";

type SvgIcon = React.ComponentType<React.SVGAttributes<SVGSVGElement>>;

// One unit is 1px at size-5. The dot is a fill: Chromium and WebKit leave a hole in the middle of a
// small circle whose stroke is wider than the circle.
function ChosenIcon(props: React.SVGAttributes<SVGSVGElement>): React.JSX.Element {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} {...props}>
      <circle cx={10} cy={10} r={9} />
      <circle cx={10} cy={10} r={4} fill="currentColor" stroke="none" />
    </svg>
  );
}

const ICONS: Record<StatusIconKind, { icon: SvgIcon; className: string }> = {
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
  chosen: { icon: ChosenIcon, className: "text-foreground forced-colors:text-[CanvasText]" },
  partial: { icon: ContrastIcon, className: "text-primary" },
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
