"use client";

import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";
import { PageLink } from "@/components/page-link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { allCoursesLabel, myCoursesTitle } from "@/lib/copy";
import { catalogPath, isCoursePath, MY_COURSES_PATH } from "@/lib/routes";
import { useFrameCourses } from "./frame-courses";

// The header's courses menu (reference-structure.md A764-16): every course by name, then my courses. The current
// course is read from the pathname here, because the (app) layout is not rendered again on a client navigation.
// Without a readable course root the menu holds my courses only.
export function CoursesMenu(): ReactElement {
  const courses = useFrameCourses() ?? [];
  const pathname = usePathname();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="font-normal">
          {allCoursesLabel}
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {courses.map((course) => {
          const isCurrent = isCoursePath(pathname, course.id);
          return (
            <DropdownMenuItem key={course.id} asChild className="aria-[current=true]:font-semibold">
              <PageLink href={catalogPath(course.id)} aria-current={isCurrent ? "true" : undefined}>
                <span>{course.name}</span>
                {isCurrent ? <CheckIcon className="mt-0.5 ml-auto" /> : null}
              </PageLink>
            </DropdownMenuItem>
          );
        })}
        {courses.length === 0 ? null : <DropdownMenuSeparator />}
        <DropdownMenuItem asChild>
          <PageLink href={MY_COURSES_PATH}>{myCoursesTitle}</PageLink>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
