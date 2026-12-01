import type { ReactElement } from "react";
import { DashboardFrame, DashboardStatus } from "@/components/dashboard/frame";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

// AC68: shapes after design/pages/dashboard/prototype.html `#state-loading`; the status container is AC73's (#270
// D7). It sits in `(dashboard)`, because a loading boundary in `(app)` turned a `notFound()` page's 404 into 200
// (measured for #270; not-found.spec.ts).
export default function DashboardLoading(): ReactElement {
  return (
    <DashboardFrame>
      <DashboardStatus />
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
    </DashboardFrame>
  );
}
