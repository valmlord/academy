import { ChevronRightIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import { progressValueText } from "@/lib/copy";
import type { ProgressCount } from "@/lib/course/view";

// design/system/proto.css `.lead-cards`, `.lead` and `.lead-card`: the dashboard's cards. A card's one link
// covers the whole box, so the box draws the link's focus ring.

export const LEAD_CLASS_NAME = "flex min-w-0 flex-col gap-4";
export const LEAD_CARD_CLASS_NAME =
  "group/lead relative flex min-h-38 flex-1 items-center justify-between gap-4 rounded-md border bg-card p-4 text-card-foreground has-[a]:hover:border-input has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring";
export const LEAD_LINK_CLASS_NAME =
  "after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none";
export const LEAD_HEADING_CLASS_NAME = "text-lg font-semibold [overflow-wrap:anywhere]";
export const LEAD_HEADING_LINK_CLASS_NAME = `${LEAD_LINK_CLASS_NAME} underline-offset-[0.2em] group-hover/lead:underline`;

export interface LeadCardsProps {
  /** Whether the second card stands beside the first one from 48rem; one card takes the whole row. */
  isPair: boolean;
  children: ReactNode;
}

export function LeadCards({ isPair, children }: LeadCardsProps): ReactElement {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-6 ${isPair ? "md:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)]" : ""}`}
    >
      {children}
    </div>
  );
}

export interface LeadCardProps {
  /** The bar under the box; null draws none. */
  bar: { label: string; count: ProgressCount } | null;
  children: ReactNode;
}

/** The box and its bar, as the children of a `LEAD_CLASS_NAME` element. */
export function LeadCard({ bar, children }: LeadCardProps): ReactElement {
  return (
    <>
      <div data-slot="lead-card" className={LEAD_CARD_CLASS_NAME}>
        <div className="flex min-w-0 flex-col gap-0.5 self-start text-sm">{children}</div>
        <ChevronRightIcon className="size-6 shrink-0" />
      </div>
      {bar === null ? null : (
        <Progress
          aria-label={bar.label}
          value={bar.count.passed}
          max={bar.count.total}
          valueText={progressValueText(bar.count.passed, bar.count.total)}
        />
      )}
    </>
  );
}
