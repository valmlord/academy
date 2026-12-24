import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { type SignInArrival, SignInForm, type SignInLinkError } from "@/components/sign-in-form";
import { isSignUpClosed } from "@/lib/auth/sign-up-gate";
import { signInTitle } from "@/lib/copy";
import { safeNextPath } from "@/lib/next-path";
import { getSession } from "@/lib/session";
import { readPublicOrigin } from "@/server/public-origin";

// Public (design/pages/sign-in). `next` is validated here, so the client only ever gets a same-origin
// path; the signed-out note and the arrival notices show only for the exact value 1 (ADR-0008 item 5).
// Query values are untrusted and only compared with fixed strings (#223 design 5.1).
export default async function SignInPage({
  searchParams,
}: PageProps<"/sign-in">): Promise<ReactElement> {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  // A second sign-in would create a second session: a signed-in visitor goes straight on.
  if ((await getSession()) !== null) redirect(next);
  // Read per request: searchParams above makes the page dynamic, so next build, which runs without the origin, cannot
  // bake the link in.
  const origin = readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: process.env.ACADEMY_PUBLIC_ORIGIN });
  const linkError = linkErrorOf(params.error);
  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex flex-1 items-start justify-center px-4 py-12 max-[30rem]:pt-6"
    >
      <title>{signInTitle}</title>
      <SignInForm
        next={next}
        signedOut={params["signed-out"] === "1"}
        // `error` wins over `verified`, so no value lets the notice claim a confirmation that failed.
        arrival={linkError === null ? arrivalOf(params) : null}
        linkError={linkError}
        isSignUpOpen={!isSignUpClosed(origin)}
      />
    </main>
  );
}

type SearchParams = Awaited<PageProps<"/sign-in">["searchParams"]>;

const ARRIVALS: readonly SignInArrival[] = ["verified", "reset", "deleted"];

function arrivalOf(params: SearchParams): SignInArrival | null {
  return ARRIVALS.find((arrival) => params[arrival] === "1") ?? null;
}

// Better Auth's verify-email redirect: TOKEN_EXPIRED is the expired link, any other non-empty value invalid.
function linkErrorOf(error: string | string[] | undefined): SignInLinkError | null {
  if (error === undefined || error === "") return null;
  return error === "TOKEN_EXPIRED" ? "expired" : "invalid";
}
