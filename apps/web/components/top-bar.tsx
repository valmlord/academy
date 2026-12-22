import Link from "next/link";
import type { ReactElement } from "react";
import { brandName } from "@/lib/copy";
import { ThemeToggle } from "./frame/theme-toggle";
import { TopBarNav } from "./top-bar-nav";
import { UserMenu } from "./user-menu";

export interface TopBarProps {
  email: string;
  signOut: () => Promise<never>;
}

// The top bar of every signed-in page (the banner, first F6 stop), A218-3 in ia.md: brand, home link, user
// menu, and the theme toggle of A525-8 (frame-and-steps.md). One row down to 375px; below that the toggle and the
// user menu wrap to a second row, right-aligned.
export function TopBar({ email, signOut }: TopBarProps): ReactElement {
  return (
    <header
      data-region
      className="flex min-h-14 flex-wrap items-center gap-4 border-b bg-background px-4 py-2 max-[30rem]:gap-2"
    >
      <Link href="/" className="font-semibold text-foreground no-underline">
        {brandName}
      </Link>
      <TopBarNav />
      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        <UserMenu email={email} signOut={signOut} />
      </div>
    </header>
  );
}
