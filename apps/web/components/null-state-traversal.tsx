"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { runAsTraversal } from "@/lib/router-transition-log";

// Next ignores a popstate whose history state is null, which in v1 only an entry the skip link added has (ia.md
// NV3). When that entry's path is not the path the router renders, this asks the router for the entry's URL with
// a replace (no new entry; Next writes its state onto the entry at the commit), recorded as a traversal so no
// step-change focus follows. The default scroll is kept: Next scrolls the entry's fragment into view.
export function NullStateTraversal(): null {
  const router = useRouter();
  // Null outside a router (the unit tests), though Next types it as non-null.
  const pathname: string | null = usePathname();
  const renderedPathRef = useRef<string | null>(null);

  // A layout effect: a popstate can run between the commit that changed the rendered path and a passive
  // effect flush, and must compare against the path committed.
  useLayoutEffect(() => {
    renderedPathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    function onPopState(event: PopStateEvent): void {
      if (event.state !== null) return;
      const renderedPath = renderedPathRef.current;
      if (renderedPath === null || renderedPath === window.location.pathname) return;
      runAsTraversal(() => router.replace(window.location.href));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [router]);

  return null;
}
