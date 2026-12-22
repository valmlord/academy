import type { ReactElement } from "react";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { resetPasswordTitle } from "@/lib/copy";

// Public (design/pages/reset-password, ADR-0008 item 8 as amended by #223). Better Auth's mail link returns here
// with `?token=` or, for a bad token, `?error=`; any non-empty error shows the link Alert over the request form.
// Query values are untrusted: the token goes back to Better Auth as it came, the error is only tested for presence.
export default async function ResetPasswordPage({
  searchParams,
}: PageProps<"/reset-password">): Promise<ReactElement> {
  const params = await searchParams;
  const hasLinkError = params.error !== undefined && params.error !== "";
  const token = typeof params.token === "string" && params.token !== "" ? params.token : null;
  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex flex-1 items-start justify-center px-4 py-12 max-[30rem]:pt-6"
    >
      <title>{resetPasswordTitle}</title>
      <ResetPasswordForm token={hasLinkError ? null : token} hasLinkError={hasLinkError} />
    </main>
  );
}
