import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { forwardedRequestHeaders, isPublicPath, signInPath } from "./lib/next-path";
import { readPublicOrigin } from "./server/public-origin.ts";

// Default deny, optimistic only (ADR-0008 item 8): a request without a session cookie, other than a
// server action call, goes to sign-in with its path and query as `next`. A forged cookie passes here;
// the data access layer in every page, action and route handler is the real check.
// 307 keeps the method, so a redirected POST is never replayed as a GET.
const TEMPORARY_REDIRECT = 307;
// The request header Next's client sets on a server action call
// (next/dist/client/components/app-router-headers.js).
const SERVER_ACTION_HEADER = "next-action";

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname) || isServerActionCall(request) || getSessionCookie(request) !== null) {
    return NextResponse.next({ request: { headers: forwardedRequestHeaders(request) } });
  }
  return NextResponse.redirect(
    signInUrl(request, signInPath(pathname + search)),
    TEMPORARY_REDIRECT,
  );
}

// A server action checks the session itself: every one but sign-out reads it through the data access
// layer and answers a missing one in its own result, which the page can show as a lost session. A
// redirect never reaches the action: the browser repeats the POST at /sign-in, Next forwards it to the
// action's own page, this proxy redirects that too, and the client gets `{}`, which it can only report
// as an unexpected response (#457). Next takes the header for an action call on a POST only, so a page
// load that carries it still goes to sign-in.
function isServerActionCall(request: NextRequest): boolean {
  return request.method === "POST" && request.headers.has(SERVER_ACTION_HEADER);
}

// Next's middleware adapter parses the Location with `new URL`, so it must be absolute. NextRequest
// rewrites 127.0.0.1 to localhost in `nextUrl`; the cookie the browser holds belongs to the host it
// actually used, so the target keeps the request's own Host. That Host came from this same client,
// so honouring it redirects nobody else. A Host that is not a plain host[:port] keeps nextUrl's.
// A Host equal, ignoring case, to the public origin's host (ACADEMY_PUBLIC_ORIGIN) gets that origin instead
// of the scheme the request arrived with: the origin is the https name a TLS proxy serves, and web itself is
// reached over plain http.
function signInUrl(request: NextRequest, path: string): URL {
  const publicOrigin = readPublicOrigin({
    ACADEMY_PUBLIC_ORIGIN: process.env.ACADEMY_PUBLIC_ORIGIN,
  });
  if (publicOrigin !== null && request.headers.get("host")?.toLowerCase() === publicOrigin.host) {
    return new URL(path, publicOrigin.origin);
  }
  const target = new URL(path, request.nextUrl.origin);
  const host = request.headers.get("host");
  if (host === null) return target;
  const candidate = `${target.protocol}//${host}`;
  if (!URL.canParse(candidate)) return target;
  const own = new URL(candidate);
  if (own.host === host.toLowerCase()) target.host = own.host;
  return target;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
