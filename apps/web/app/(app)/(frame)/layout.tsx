import type { ReactElement } from "react";
import { Frame } from "@/components/frame/frame";
import { getSession } from "@/lib/session";

// The frame pages (dashboard, my courses, catalog, account): the sidebar beside the page's main. A layout is not
// rendered again on a client navigation between its pages, so the sidebar and the link focus stays on survive
// (A525-8). Lesson pages sit outside this group and get no frame. Without a session the page redirects to
// sign-in, as the (app) layout draws no shell then.
export default async function FrameLayout({ children }: LayoutProps<"/">): Promise<ReactElement> {
  const session = await getSession();
  if (session === null) return <>{children}</>;
  return <Frame>{children}</Frame>;
}
