import type { ReactElement, ReactNode } from "react";
import { DeleteAccount } from "@/components/account/delete-account";
import { type EmailArrival, EmailForm } from "@/components/account/email-form";
import { MyCourses } from "@/components/account/my-courses";
import { NameForm } from "@/components/account/name-form";
import { PasswordForm } from "@/components/account/password-form";
import { FRAME_MAIN_CLASS_NAME } from "@/components/frame/frame-page";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  accountTitle,
  exitSectionHeading,
  passwordSectionHeading,
  profileHeading,
} from "@/lib/copy";
import { ACCOUNT_PATH } from "@/lib/routes";
import { requireSession } from "@/lib/session";
import { signOutAction } from "../../actions";

// design/pages/account (accounts.md F26-F29): h1 and four sections in order, one column at every width. Each form
// is its own client component with its own message place. Query values are untrusted and only compared with fixed
// strings: Better Auth's `error` wins over `email=changed` (#223 design 5.1).
export default async function AccountPage({
  searchParams,
}: PageProps<"/account">): Promise<ReactElement> {
  const session = await requireSession(ACCOUNT_PATH);
  const params = await searchParams;
  return (
    <main id="main" tabIndex={-1} data-region className={FRAME_MAIN_CLASS_NAME}>
      <title>{accountTitle}</title>
      <div className="flex max-w-3xl flex-col gap-8">
        <h1 className="text-2xl font-semibold">{accountTitle}</h1>
        <Section id="profile-title" heading={profileHeading}>
          <NameForm initialName={session.user.name} />
          <div className="border-t pt-6">
            <EmailForm currentEmail={session.user.email} arrival={emailArrivalOf(params)} />
          </div>
        </Section>
        <MyCourses userId={session.user.id} />
        <Section id="password-title" heading={passwordSectionHeading}>
          <PasswordForm />
        </Section>
        <Section id="exit-title" heading={exitSectionHeading}>
          <DeleteAccount signOut={signOutAction} />
        </Section>
      </div>
    </main>
  );
}

function Section({
  id,
  heading,
  children,
}: {
  id: string;
  heading: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Card role="region" aria-labelledby={id}>
      <CardHeader>
        <h2 id={id} className="text-lg font-semibold">
          {heading}
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">{children}</CardContent>
    </Card>
  );
}

type SearchParams = Awaited<PageProps<"/account">["searchParams"]>;

function emailArrivalOf(params: SearchParams): EmailArrival | null {
  if (params.error !== undefined && params.error !== "") return "link-error";
  return params.email === "changed" ? "changed" : null;
}
