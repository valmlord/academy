import type { ReactElement } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

// AC68: shapes after design/pages/dashboard/prototype.html `#state-loading`. The page's Suspense fallback; the h1
// and the ES6 status container come from the page shell, so they are the same elements in the loading state and the
// content (AC73, #334).
export function DashboardLoadingBody(): ReactElement {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      <Card className="px-(--card-spacing)">
        <Skeleton className="w-3/10" />
        <Skeleton className="w-4/5" />
        <Skeleton className="w-1/2" />
      </Card>
      <Skeleton className="w-1/2" />
      <Skeleton className="w-3/10" />
      <Skeleton className="w-full" />
      <Skeleton className="w-full" />
    </div>
  );
}
