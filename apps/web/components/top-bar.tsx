import type { ReactElement } from "react";
import { brandName } from "@/lib/copy";
import { MenuSheet } from "./frame/menu-sheet";
import { ThemeToggle } from "./frame/theme-toggle";
import { PageLink } from "./page-link";
import { UserMenu } from "./user-menu";

export interface TopBarProps {
  email: string;
  signOut: () => Promise<never>;
}

// The header of every signed-in page (the banner, first F6 stop), A525-8 in frame-and-steps.md and design/system
// README "Header rules": brand, the menu button, then the theme toggle and the user menu. No nav and no
// aria-current: the places are in the sidebar and the Sheet. Not sticky. One row down to 375px; at 320px or 400 %
// zoom the toggle and the user menu wrap to a second row, right-aligned.
export function TopBar({ email, signOut }: TopBarProps): ReactElement {
  return (
    <header
      data-region
      className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background px-4 py-2 max-[30rem]:gap-2 max-[30rem]:px-3"
    >
      {/* prefetch={false}: no page prefetch of / from the brand link, nor from the homeTitle row of the sidebar and
      the Sheet (frame-nav.tsx): ia.md FU30 "Decided by #495", #646. A page prefetch of / still in flight at a press
      holds the dashboard's first frame until it ends, which #334 and #449 measured past LD3's 1 s. */}
      <PageLink href="/" prefetch={false} className="font-semibold text-foreground no-underline">
        {brandName}
      </PageLink>
      <MenuSheet />
      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        <UserMenu email={email} signOut={signOut} />
      </div>
    </header>
  );
}
