import type { ReactElement, ReactNode } from "react";
import { menuLabel } from "@/lib/copy";
import { FrameNav } from "./frame-nav";

// design/system/proto.css `.frame` and `.sidebar` (A525-8): the sidebar nav before the page's main, a 16rem
// column from 64rem (SIDEBAR_BREAKPOINT); below it the sidebar is not rendered, so it is no Tab or F6 stop, and
// the header's menu button opens the Sheet with the same list. The list stays in view while the page scrolls.
export function Frame({ children }: { children: ReactNode }): ReactElement {
  return (
    <div
      data-frame
      className="flex min-w-0 flex-1 flex-col lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]"
    >
      <nav
        aria-label={menuLabel}
        data-region
        className="hidden min-w-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:block"
      >
        <div className="sticky top-0 max-h-screen overflow-y-auto px-3 py-6">
          <FrameNav tone="sidebar" />
        </div>
      </nav>
      {children}
    </div>
  );
}
