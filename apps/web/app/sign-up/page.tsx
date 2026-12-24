import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { SignUpForm } from "@/components/sign-up-form";
import { isSignUpClosed } from "@/lib/auth/sign-up-gate";
import { signUpTitle } from "@/lib/copy";
import { SIGN_IN_PATH } from "@/lib/next-path";
import { readPublicOrigin } from "@/server/public-origin";

// Public (design/pages/sign-up, ADR-0008 item 8 as amended by #223): the sign-in page's layout. On a deploy with a
// public origin it redirects to sign-in (ADR-0008 as amended by #574).
export default async function SignUpPage(): Promise<ReactElement> {
  // On every path, so next build, which runs without the origin, cannot bake the open form into a static page.
  await connection();
  const origin = readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: process.env.ACADEMY_PUBLIC_ORIGIN });
  if (isSignUpClosed(origin)) redirect(SIGN_IN_PATH);
  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex flex-1 items-start justify-center px-4 py-12 max-[30rem]:pt-6"
    >
      <title>{signUpTitle}</title>
      <SignUpForm />
    </main>
  );
}
