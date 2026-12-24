import { GraduationCapIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { learningTitle } from "@/lib/copy";
import { FrameNav } from "./frame-nav";

const SIDEBAR_TITLE_ID = "sidebar-title";

// design/system/proto.css `.frame` and `.sidebar` (A764-16): the sidebar nav before the page's main, a 17rem column
// from 64rem (SIDEBAR_BREAKPOINT), with its title over a rule and the list; below it the sidebar is not rendered, so
// it is no Tab or F6 stop, and the header's menu button opens the Sheet with the same places. The list stays in view
// while the page scrolls.
export function Frame({ children }: { children: ReactNode }): ReactElement {
  return (
    <div
      data-frame
      className="flex min-w-0 flex-1 flex-col lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]"
    >
      <nav aria-labelledby={SIDEBAR_TITLE_ID} data-region className="hidden min-w-0 lg:block">
        <div className="sticky top-0 max-h-screen overflow-y-auto pt-10 pb-6 pl-4">
          <p
            id={SIDEBAR_TITLE_ID}
            className="mb-3 flex items-center gap-3 border-b px-3 pt-1 pb-3 text-lg"
          >
            <GraduationCapIcon className="size-5 text-primary" />
            {learningTitle}
          </p>
          <FrameNav tone="sidebar" />
        </div>
      </nav>
      {children}
    </div>
  );
}
