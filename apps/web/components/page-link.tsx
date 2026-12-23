"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps, ReactElement } from "react";

// ia.md NV5: a press of a link to the page shown keeps that page as it is: no request, no history entry, and the
// tab's URL, its fragment included, left alone. Next would otherwise refresh the page, and from `/#main` also push
// `/` (Next 16.4.5 app-router-state.js and app-router.js, read). "Shown" is usePathname(), the page React has
// committed: during a link navigation that has not arrived it is still the page left, so a press there cancels
// nothing; `location` is never read, because a held Back has already moved it to the target (NV9). The press is
// cancelled in onNavigate, which Next calls only for a press it would handle itself: a modified click, a middle
// click or a download is left to the browser, and the caller's onClick still runs.

export type PageLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: string;
};

function keepPageShown(event: { preventDefault(): void }): void {
  event.preventDefault();
}

export function PageLink({ href, ...linkProps }: PageLinkProps): ReactElement {
  const pathname = usePathname();
  return (
    <Link {...linkProps} href={href} onNavigate={pathname === href ? keepPageShown : undefined} />
  );
}
