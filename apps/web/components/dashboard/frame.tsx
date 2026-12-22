import type { ReactElement, ReactNode } from "react";
import { homeTitle } from "@/lib/copy";

// The dashboard's main, which (frame)/(dashboard)/layout.tsx renders above the page's Suspense boundary, so the
// swap from the loading state to the content keeps main and focus on it (#309); and the column, h1 and ES6
// container that page.tsx renders in it, the container before the boundary so one element serves the loading state
// and the content.

const MAIN_ID = "main";
export const DASHBOARD_STATUS_ID = "dashboard-status";

export function DashboardMain({ children }: { children: ReactNode }): ReactElement {
  return (
    <main id={MAIN_ID} tabIndex={-1} data-region className="mx-auto w-full max-w-6xl px-4 py-6">
      {children}
    </main>
  );
}

export function DashboardFrame({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <h1 className="text-2xl font-semibold">{homeTitle}</h1>
      {children}
    </div>
  );
}

// Its text is never React's (no children); DashboardRetryFocus writes it by id (AN1).
export function DashboardStatus(): ReactElement {
  return <div id={DASHBOARD_STATUS_ID} role="status" aria-live="polite" className="sr-only" />;
}
