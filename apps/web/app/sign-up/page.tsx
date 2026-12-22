import type { ReactElement } from "react";
import { SignUpForm } from "@/components/sign-up-form";
import { signUpTitle } from "@/lib/copy";

// Public (design/pages/sign-up, ADR-0008 item 8 as amended by #223): the sign-in page's layout.
export default function SignUpPage(): ReactElement {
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
