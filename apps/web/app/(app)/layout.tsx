import type { ReactElement } from "react";
import { FrameCoursesProvider } from "@/components/frame/frame-courses";
import { Notifications } from "@/components/notifications";
import { RegionCycle } from "@/components/region-cycle";
import { TopBar } from "@/components/top-bar";
import { getCourseList } from "@/lib/course/server";
import { toFrameCourses } from "@/lib/course/view";
import { getSession } from "@/lib/session";
import { signOutAction } from "./actions";

// The signed-in shell: top bar, notifications, then the page's root, in F6 order (ia.md R3). Every
// page under it calls requireSession itself (ADR-0008 item 8); this read is the same cached one.
// `data-app-shell` lets the lesson layout's CSS give the shell the viewport height (globals.css).
// The course list is read once here, after the session check, and provided to all four children: the header's
// Sheet, the frame's sidebar (under {children}) and the not-found page show the same list. The provider renders
// no element, so `main.lesson-layout` stays a direct child of the shell.
export default async function AppLayout({ children }: LayoutProps<"/">): Promise<ReactElement> {
  const session = await getSession();
  // Without a session the page redirects to sign-in; the shell would only show an empty email.
  if (session === null) return <>{children}</>;
  const courses = toFrameCourses(await getCourseList());
  return (
    <div data-app-shell className="flex min-h-screen flex-col">
      <FrameCoursesProvider courses={courses}>
        <TopBar email={session.user.email} signOut={signOutAction} />
        <Notifications />
        {children}
        <RegionCycle />
      </FrameCoursesProvider>
    </div>
  );
}
