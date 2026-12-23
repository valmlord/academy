"use client";

import { cn } from "cn";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";
import { PageLink } from "@/components/page-link";
import { homeTitle, myCoursesTitle } from "@/lib/copy";
import { catalogPath, MY_COURSES_PATH } from "@/lib/routes";
import { useFrameCourses } from "./frame-courses";

// design/system/proto.css `.nav-list` and `.nav-link`: one row look for the sidebar and the menu Sheet. The
// current place is marked three ways (weight 600, the accent surface, a 2px bar at its start edge), because the
// surface alone measures 1.090:1. The sidebar tone takes the sidebar-* colours.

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

const NESTED_LIST_CLASS_NAME: Record<FrameNavTone, string> = {
  sidebar: "mt-0.5 ml-5 border-l border-sidebar-border pl-2",
  sheet: "mt-0.5 ml-5 border-l border-border pl-2",
};

const LINK_CLASS_NAME =
  "flex min-h-9 items-start gap-2 rounded-md px-3 py-2 text-sm no-underline [overflow-wrap:anywhere] aria-[current=page]:font-semibold";

const TONE_CLASS_NAME: Record<FrameNavTone, string> = {
  sidebar:
    "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:shadow-[inset_2px_0_0_var(--sidebar-foreground)]",
  sheet:
    "text-foreground hover:bg-accent hover:text-accent-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground aria-[current=page]:shadow-[inset_2px_0_0_var(--foreground)]",
};

interface NavLinkProps {
  href: string;
  pathname: string | null;
  tone: FrameNavTone;
  onNavigate: (() => void) | undefined;
  /**
   * false on the "/" row only (#646); left out, Next's default prefetch applies (next/link reads undefined as null,
   * app-dir/link.js:98).
   */
  prefetch?: false;
  children: string;
}

// Exact match only: a lesson URL, the account page and a not-found URL mark nothing (A525-8). The same match
// decides which press PageLink cancels (ia.md NV5), so the link marked current and the cancelled press never
// diverge.
function NavLink({
  href,
  pathname,
  tone,
  onNavigate,
  prefetch,
  children,
}: NavLinkProps): ReactElement {
  return (
    <PageLink
      href={href}
      prefetch={prefetch}
      aria-current={pathname === href ? "page" : undefined}
      className={cn(LINK_CLASS_NAME, TONE_CLASS_NAME[tone])}
      onClick={onNavigate}
    >
      {children}
    </PageLink>
  );
}

export function FrameNav({ tone, onNavigate }: FrameNavProps): ReactElement {
  const courses = useFrameCourses();
  const pathname = usePathname();
  const linkProps = { pathname, tone, onNavigate };
  return (
    <ul role="list" className={LIST_CLASS_NAME}>
      <li>
        {/* No page prefetch of /, like the header's brand link (top-bar.tsx, #646); the other rows keep Next's
        default. */}
        <NavLink href="/" prefetch={false} {...linkProps}>
          {homeTitle}
        </NavLink>
      </li>
      <li>
        <NavLink href={MY_COURSES_PATH} {...linkProps}>
          {myCoursesTitle}
        </NavLink>
        {courses === null || courses.length === 0 ? null : (
          <ul role="list" className={cn(LIST_CLASS_NAME, NESTED_LIST_CLASS_NAME[tone])}>
            {courses.map((course) => (
              <li key={course.id}>
                <NavLink href={catalogPath(course.id)} {...linkProps}>
                  {course.name}
                </NavLink>
              </li>
            ))}
          </ul>
        )}
      </li>
    </ul>
  );
}
