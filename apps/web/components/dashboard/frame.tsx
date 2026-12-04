import type { ReactElement, ReactNode, Ref } from "react";
import { homeTitle } from "@/lib/copy";

// The dashboard's main, which (dashboard)/layout.tsx renders above loading.tsx's boundary, so the swap from the
// fallback to the page keeps main and focus on it (#309); and the column, h1 and ES6 container that loading.tsx
// and page.tsx render inside it (#270 D5).

const MAIN_ID = "main";
const STATUS_ID = "dashboard-status";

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

// Its text is never React's (no children); on the page DashboardRetryFocus writes it through `ref` (AN1).
export function DashboardStatus({ ref }: { ref?: Ref<HTMLDivElement> }): ReactElement {
  return <div ref={ref} id={STATUS_ID} role="status" aria-live="polite" className="sr-only" />;
}
