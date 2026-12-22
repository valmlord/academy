import type { ReactElement } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

// design/pages/dashboard/acceptance.md, the notes-only "Loading:" state and the Skeleton row: seven aria-hidden
// Skeletons, a Card of three lines and four lines below it. The page's Suspense fallback; the h1 and the status
// container come from the page shell, so they are the same elements in the loading state and the content (#334).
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
