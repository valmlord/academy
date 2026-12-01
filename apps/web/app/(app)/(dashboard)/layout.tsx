import type { ReactElement } from "react";
import { requireSession } from "@/lib/session";

// It runs above loading.tsx's boundary. For a document request with a stale or forged cookie, Next 16.4.3
// answered requireSession's redirect here with 307 and inside the boundary with 200 and a client redirect
// (measured for #270). The page keeps its own call (ADR-0008 item 8, U-guard).
export default async function DashboardLayout({
  children,
}: LayoutProps<"/">): Promise<ReactElement> {
  await requireSession("/");
  return <>{children}</>;
}
