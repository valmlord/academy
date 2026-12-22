"use client";

import { useLayoutEffect } from "react";
import { applyDark, readStoredDark } from "@/lib/theme";

/**
 * The theme script's rule for a document the client renders from scratch. When a page's notFound() escapes
 * every Suspense boundary, the server's HTML render fails and Next sends `<html id="__next_error__">`, whose
 * head lacks the root layout's script; the client then mounts the root layout with createRoot. The <script>
 * React inserts there never runs, and mounting <html> removes every attribute it had, so a stored dark choice
 * would be lost. A layout effect runs after that mount and before the browser paints it.
 */
export function StoredTheme(): null {
  useLayoutEffect(() => {
    applyDark(readStoredDark(() => window.localStorage));
  }, []);
  return null;
}
