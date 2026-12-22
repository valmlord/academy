import type { ReactElement } from "react";
import { DashboardMain } from "@/components/dashboard/frame";
import { requireSession } from "@/lib/session";

// It runs above every Suspense boundary of the dashboard. For a document request with a stale or forged cookie,
// Next 16.4.3 answered requireSession's redirect above a boundary with 307 and inside one with 200 and a client
// redirect (measured for #270). The page keeps its own call (ADR-0008 item 8, U-guard).
// It also renders the dashboard's main (#309), after requireSession: for a document request the redirect still
// answers 307 before any of it streams.
export default async function DashboardLayout({
  children,
}: LayoutProps<"/">): Promise<ReactElement> {
  await requireSession("/");
  return <DashboardMain>{children}</DashboardMain>;
}
