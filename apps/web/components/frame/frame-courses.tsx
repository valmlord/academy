"use client";

import { createContext, type ReactElement, type ReactNode, useContext } from "react";
import type { FrameCourse } from "@/lib/course/view";

// The course list the (app) layout reads once per request, handed to the header's courses menu and to
// its Sheet so both show the same courses (A764-16). The default is null, as when the root cannot be read: a consumer
// rendered outside the provider shows no course.
const FrameCoursesContext = createContext<FrameCourse[] | null>(null);

export interface FrameCoursesProviderProps {
  courses: FrameCourse[] | null;
  children: ReactNode;
}

export function FrameCoursesProvider({
  courses,
  children,
}: FrameCoursesProviderProps): ReactElement {
  return <FrameCoursesContext value={courses}>{children}</FrameCoursesContext>;
}

export function useFrameCourses(): FrameCourse[] | null {
  return useContext(FrameCoursesContext);
}
