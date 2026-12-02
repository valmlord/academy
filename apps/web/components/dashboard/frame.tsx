import type { ReactElement, ReactNode, Ref } from "react";
import { homeTitle } from "@/lib/copy";

// The dashboard's main, column, h1 and ES6 container (#270 D5).

const MAIN_ID = "main";
const STATUS_ID = "dashboard-status";

export function DashboardFrame({ children }: { children: ReactNode }): ReactElement {
  return (
    <main id={MAIN_ID} tabIndex={-1} data-region className="mx-auto w-full max-w-6xl px-4 py-6">
      <div className="flex max-w-3xl flex-col gap-8">
        <h1 className="text-2xl font-semibold">{homeTitle}</h1>
        {children}
      </div>
    </main>
  );
}

// Its text is never React's (no children); on the page DashboardRetryFocus writes it through `ref` (AN1).
export function DashboardStatus({ ref }: { ref?: Ref<HTMLDivElement> }): ReactElement {
  return <div ref={ref} id={STATUS_ID} role="status" aria-live="polite" className="sr-only" />;
}
