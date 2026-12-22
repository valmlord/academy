import { cn } from "cn";
import type { ReactElement } from "react";
import {
  progressIndicatorClassName,
  progressTrackClassName,
} from "@/components/ui/progress-styles";

export interface ModuleBarProps {
  passed: number;
  total: number;
}

// design/system/proto.css `.module-line > .progress`: a decorative bar, thinner than the course bar because the
// module is a part of the course; the module line's passed-of-total text carries the value, so the bar is
// aria-hidden. A server component, so it uses the class strings, not the client Progress.
export function ModuleBar({ passed, total }: ModuleBarProps): ReactElement {
  const share = total === 0 ? 0 : passed / total;
  return (
    <span aria-hidden className={cn(progressTrackClassName, "h-1.5")}>
      <span className={progressIndicatorClassName} style={{ width: `${share * 100}%` }} />
    </span>
  );
}
