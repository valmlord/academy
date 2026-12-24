import type { ReactElement } from "react";
import { brandName, learningTitle } from "@/lib/copy";
import { CoursesMenu } from "./frame/courses-menu";
import { MenuSheet } from "./frame/menu-sheet";
import { ThemeToggle } from "./frame/theme-toggle";
import { PageLink } from "./page-link";
import { Button } from "./ui/button";
import { UserMenu } from "./user-menu";

export interface TopBarProps {
  email: string;
  signOut: () => Promise<never>;
}

// The header of every signed-in page (the banner, first F6 stop), A764-16 in reference-structure.md and design/system
// README "Header rules": brand, the menu button, from 64rem the link to the dashboard and the courses menu, then the
// user menu and the theme toggle. No nav. Not sticky. --topbar-height is its minimum height, since the header can wrap;
// globals.css also subtracts it from the practice box.
export function TopBar({ email, signOut }: TopBarProps): ReactElement {
  return (
    <header
      data-region
      className="flex min-h-(--topbar-height) flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background px-4 py-1.5 max-[30rem]:gap-2 max-[30rem]:px-3"
    >
      {/* prefetch={false}: no page prefetch of / from the header's two links to it, nor from the sidebar's and
      the Sheet's (frame-nav.tsx): ia.md FU30 "Decided by #495", #646. A page prefetch of / still in flight at a press
      holds the dashboard's first frame until it ends, which #334 and #449 measured past LD3's 1 s. */}
      <PageLink href="/" prefetch={false} className="font-semibold text-foreground no-underline">
        {brandName}
      </PageLink>
      <MenuSheet />
      <div className="hidden items-center gap-2 lg:flex">
        <Button asChild variant="ghost" size="sm" className="font-normal">
          <PageLink href="/" prefetch={false}>
            {learningTitle}
          </PageLink>
        </Button>
        <CoursesMenu />
      </div>
      <div className="ml-auto flex items-center gap-2">
        <UserMenu email={email} signOut={signOut} />
        <ThemeToggle />
      </div>
    </header>
  );
}
