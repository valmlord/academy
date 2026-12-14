import type { ReactElement, Ref } from "react";
import { CheckRows } from "@/components/check-bar/check-rows";
import type { CheckRowsState } from "@/components/check-bar/check-rows-state";
import type { CheckBarView } from "@/lib/check-bar/machine";
import { checksHeading } from "@/lib/copy";
import { CHECKS_HEADING_ID } from "./lesson-panels";

// The checks tab's panel (prototype `.checks-panel`): its heading, the target of the check bar's
// results button (B25), and the check rows. The check-state error is not drawn yet (#425).

export interface ChecksPanelProps {
  /** Receives the heading, so the tabs can focus it once it mounts. */
  headingRef: Ref<HTMLHeadingElement>;
  /** Null outside a lesson layout. */
  view: CheckBarView | null;
  rows: CheckRowsState;
}

export function ChecksPanel({ headingRef, view, rows }: ChecksPanelProps): ReactElement {
  return (
    // proto.css: the panel's blocks `space-4` apart within the 70ch measure, h2 at `text-xl`.
    <div className="flex max-w-[70ch] flex-col gap-4">
      <h2 ref={headingRef} id={CHECKS_HEADING_ID} tabIndex={-1} className="text-xl font-semibold">
        {checksHeading}
      </h2>
      {view === null ? null : <CheckRows view={view} rows={rows} />}
    </div>
  );
}
