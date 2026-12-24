"use client";

import { cn } from "cn";
import { CheckIcon, HouseIcon, LibraryIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { type ReactElement, type ReactNode, useId } from "react";
import { PageLink } from "@/components/page-link";
import { Separator } from "@/components/ui/separator";
import { allCoursesLabel, homeTitle, learningTitle, myCoursesTitle } from "@/lib/copy";
import { catalogPath, isCoursePath, MY_COURSES_PATH } from "@/lib/routes";
import { useFrameCourses } from "./frame-courses";

// design/system/proto.css `.nav-list` and `.nav-link`: the two places of the frame, one list for the sidebar and
// the menu Sheet. The Sheet stands in for the header's links too, so there the list comes after the link to the
// dashboard and the courses (A764-16). The page shown is marked three ways (weight 600, the accent surface, a 2px
// bar at its start edge), because the surface alone measures 1.090:1.

export type FrameNavTone = "sidebar" | "sheet";

export interface FrameNavProps {
  tone: FrameNavTone;
  /**
   * Passed as each link's onClick, so it also runs on a press PageLink cancels (ia.md NV5): the Sheet closes at the
   * press.
   */
  onNavigate?: () => void;
}

const LIST_CLASS_NAME = "m-0 flex list-none flex-col gap-0.5 p-0";

const LINK_CLASS_NAME =
  "flex items-start rounded-md px-3 text-sm text-foreground no-underline [overflow-wrap:anywhere] hover:bg-accent hover:text-accent-foreground aria-[current=page]:bg-accent aria-[current=page]:font-semibold aria-[current=page]:text-accent-foreground aria-[current=page]:shadow-[inset_2px_0_0_var(--foreground)] aria-[current=true]:font-semibold [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0";

const TONE_CLASS_NAME: Record<FrameNavTone, string> = {
  sidebar: "min-h-10 gap-3 py-2.5",
  sheet: "min-h-9 gap-2 py-2",
};

interface NavLinkProps {
  href: string;
  /** "page" on the page shown, "true" on the course that holds the page shown. */
  current: "page" | "true" | undefined;
  tone: FrameNavTone;
  onNavigate: (() => void) | undefined;
  /**
   * false on the links to "/" only (#646); left out, Next's default prefetch applies (next/link reads undefined as
   * null, app-dir/link.js:98).
   */
  prefetch?: false;
  children: ReactNode;
}

function NavLink({
  href,
  current,
  tone,
  onNavigate,
  prefetch,
  children,
}: NavLinkProps): ReactElement {
  return (
    <PageLink
      href={href}
      prefetch={prefetch}
      aria-current={current}
      className={cn(LINK_CLASS_NAME, TONE_CLASS_NAME[tone])}
      onClick={onNavigate}
    >
      {children}
    </PageLink>
  );
}

export function FrameNav({ tone, onNavigate }: FrameNavProps): ReactElement {
  const pathname = usePathname();
  // Exact match only: a course page, a lesson, the account page and a not-found URL are neither place (A525-8). The
  // same match decides which press PageLink cancels (ia.md NV5).
  const currentPlace = (href: string): "page" | undefined =>
    pathname === href ? "page" : undefined;
  return (
    <>
      {tone === "sheet" ? <SheetGroups onNavigate={onNavigate} /> : null}
      <ul role="list" className={LIST_CLASS_NAME}>
        <li>
          {/* No page prefetch of /, like the header's links to it (top-bar.tsx, #646); the other rows keep Next's
          default. */}
          <NavLink
            href="/"
            prefetch={false}
            current={currentPlace("/")}
            tone={tone}
            onNavigate={onNavigate}
          >
            <HouseIcon />
            {homeTitle}
          </NavLink>
        </li>
        <li>
          <NavLink
            href={MY_COURSES_PATH}
            current={currentPlace(MY_COURSES_PATH)}
            tone={tone}
            onNavigate={onNavigate}
          >
            <LibraryIcon />
            {myCoursesTitle}
          </NavLink>
        </li>
      </ul>
    </>
  );
}

/** What the header shows from 64rem, for the Sheet below it: the link to the dashboard, then the courses if any. */
function SheetGroups({ onNavigate }: Pick<FrameNavProps, "onNavigate">): ReactElement {
  const courses = useFrameCourses() ?? [];
  const pathname = usePathname();
  const coursesLabelId = useId();
  return (
    <>
      <ul role="list" className={LIST_CLASS_NAME}>
        <li>
          <NavLink
            href="/"
            prefetch={false}
            current={undefined}
            tone="sheet"
            onNavigate={onNavigate}
          >
            {learningTitle}
          </NavLink>
        </li>
      </ul>
      {courses.length === 0 ? null : (
        <>
          <p id={coursesLabelId} className="px-3 pt-2 text-sm text-muted-foreground">
            {allCoursesLabel}
          </p>
          <ul role="list" aria-labelledby={coursesLabelId} className={LIST_CLASS_NAME}>
            {courses.map((course) => {
              const isCurrent = isCoursePath(pathname, course.id);
              return (
                <li key={course.id}>
                  <NavLink
                    href={catalogPath(course.id)}
                    current={isCurrent ? "true" : undefined}
                    tone="sheet"
                    onNavigate={onNavigate}
                  >
                    <span>{course.name}</span>
                    {isCurrent ? <CheckIcon className="ml-auto" /> : null}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Separator decorative={false} />
    </>
  );
}
