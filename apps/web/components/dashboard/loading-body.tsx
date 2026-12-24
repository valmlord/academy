import type { ReactElement } from "react";
import { LEAD_CARD_CLASS_NAME, LeadCards } from "@/components/dashboard/lead-card";
import { Skeleton } from "@/components/ui/skeleton";

// The dashboard's loading state (design/flows/ia.md LD4): aria-hidden Skeletons in the shape of the content, two cards
// and two rows for the program. Always two cards, because whether the course has a project is known only once the read
// is in. The page's Suspense fallback; the h1 and the status container come from the page shell, so they are the same
// elements in the loading state and the content (#334).
export function DashboardLoadingBody(): ReactElement {
  return (
    <div aria-hidden="true" className="flex flex-col gap-8">
      <LeadCards isPair>
        <LoadingCard>
          <Skeleton className="w-3/10" />
          <Skeleton className="w-4/5" />
          <Skeleton className="w-1/2" />
        </LoadingCard>
        <LoadingCard>
          <Skeleton className="w-3/10" />
          <Skeleton className="w-4/5" />
        </LoadingCard>
      </LeadCards>
      <Skeleton className="w-full" />
      <Skeleton className="w-full" />
    </div>
  );
}

function LoadingCard({ children }: { children: ReactElement[] }): ReactElement {
  return (
    <div data-slot="lead-card" className={LEAD_CARD_CLASS_NAME}>
      <div className="flex min-w-0 flex-1 flex-col gap-4 self-start">{children}</div>
    </div>
  );
}
