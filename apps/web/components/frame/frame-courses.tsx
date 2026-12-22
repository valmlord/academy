"use client";

import { createContext, type ReactElement, type ReactNode, useContext } from "react";
import type { FrameCourse } from "@/lib/course/view";

// The course list the (app) layout reads once per request, handed to the sidebar and to the header's Sheet so
// both show the same items (A525-8). The default is null, the root-error list of two fixed links: a consumer
// rendered outside the provider never shows a list of unknown origin.
const FrameCoursesContext = createContext<FrameCourse[] | null>(null);

export interface FrameCoursesProviderProps {
  courses: FrameCourse[] | null;
  children: ReactNode;
}

// Renders no element, so the shell's DOM children stay the header, the notifications, the page root and the
// region cycle (the lesson layout's CSS needs `main.lesson-layout` directly under `[data-app-shell]`).
export function FrameCoursesProvider({
  courses,
  children,
}: FrameCoursesProviderProps): ReactElement {
  return <FrameCoursesContext value={courses}>{children}</FrameCoursesContext>;
}

export function useFrameCourses(): FrameCourse[] | null {
  return useContext(FrameCoursesContext);
}
