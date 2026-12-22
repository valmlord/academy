import type { ReactElement, ReactNode } from "react";
import {
  FRAME_MAIN_CLASS_NAME,
  FRAME_WIDE_GAP_COLUMN_CLASS_NAME,
} from "@/components/frame/frame-page";
import { homeTitle } from "@/lib/copy";

// The dashboard's main, which (frame)/(dashboard)/layout.tsx renders above the page's Suspense boundary, so the
// swap from the loading state to the content keeps main and focus on it (#309); and the column, h1 and ES6
// container that page.tsx renders in it, the container before the boundary so one element serves the loading state
// and the content.

export const DASHBOARD_MAIN_ID = "main";
export const DASHBOARD_STATUS_ID = "dashboard-status";

export function DashboardMain({ children }: { children: ReactNode }): ReactElement {
  return (
    <main id={DASHBOARD_MAIN_ID} tabIndex={-1} data-region className={FRAME_MAIN_CLASS_NAME}>
      {children}
    </main>
  );
}

export function DashboardFrame({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className={FRAME_WIDE_GAP_COLUMN_CLASS_NAME}>
      <h1 className="text-2xl font-semibold">{homeTitle}</h1>
      {children}
    </div>
  );
}

// The empty status container of the dashboard's loading state and content (ES6): the handover checks (LD4) and
// e2e/dashboard-status.ts read it. With one course on the page nothing announces into it any more (the #220
// coordinator and its AN1 texts went with the course blocks, #525), so it has no children and no writer.
export function DashboardStatus(): ReactElement {
  return <div id={DASHBOARD_STATUS_ID} role="status" aria-live="polite" className="sr-only" />;
}
