"use client";

import { UserIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent, ReactElement } from "react";
import { clearAllQuizDrafts } from "@/components/quiz/quiz-draft";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { accountTitle, signOutLabel } from "@/lib/copy";
import { SIGNED_OUT_PATH } from "@/lib/next-path";
import { ACCOUNT_PATH } from "@/lib/routes";

export interface UserMenuProps {
  email: string;
  /** The sign-out server action, passed in so this client module never imports the server wiring. */
  signOut: () => Promise<never>;
}

const LABEL_ID = "user-menu-label";

// design/pages/dashboard, user menu: an icon button named by the email, a group named by the email label,
// the account link item (#223, aria-current on the account page itself) and the sign-out link item to the
// signed-out sign-in state. The link never navigates by itself: a GET must not sign out, so the click (Radix
// clicks the item for Enter and Space too) runs the server action, which signs out and then redirects to the
// same URL.
export function UserMenu({ email, signOut }: UserMenuProps): ReactElement {
  const isAccountPage = usePathname() === ACCOUNT_PATH;

  function onSignOut(event: MouseEvent<HTMLAnchorElement>): void {
    event.preventDefault();
    // Only an explicit sign-out: after a session expiry the same learner signs in again and resumes
    // the quiz.
    clearAllQuizDrafts();
    void signOut();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-sm">
          <UserIcon />
          <span className="sr-only">{email}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuGroup aria-labelledby={LABEL_ID}>
          <DropdownMenuLabel id={LABEL_ID} role="presentation">
            {email}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={ACCOUNT_PATH} aria-current={isAccountPage ? "page" : undefined}>
              {accountTitle}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a
              href={SIGNED_OUT_PATH}
              onClick={onSignOut}
              onAuxClick={(event) => event.preventDefault()}
            >
              {signOutLabel}
            </a>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
