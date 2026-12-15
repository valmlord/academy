// The return path after sign-in (design/flows/ia.md "Return after sign-in", sign-in AC8). Computed on
// the server; the client only ever receives the result, so a crafted `next` cannot redirect off-site.

/** The public sign-in page (design/pages/sign-in). */
export const SIGN_IN_PATH = "/sign-in";
/** The public sign-up page (accounts.md F23). */
export const SIGN_UP_PATH = "/sign-up";
/** The public password-reset page (accounts.md F25); Better Auth's mail link returns here. */
export const RESET_PASSWORD_PATH = "/reset-password";
// Public by ADR-0008 item 8 as amended by #223; exact paths, so "/sign-up-x" still needs a session.
const PUBLIC_PAGE_PATHS = new Set([SIGN_IN_PATH, SIGN_UP_PATH, RESET_PASSWORD_PATH]);
// Better Auth's handler and everything under it authenticate themselves.
const AUTH_API_PREFIX = "/api/auth/";
// Longer than any path of the app; a cap keeps a crafted URL from growing the redirect unbounded.
const MAX_NEXT_LENGTH = 2048;
// Browsers strip tab, CR and LF from URLs, so "/\t/evil.example" would become "//evil.example".
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** The signed-out sign-in state of design/pages/sign-in (F3.3). */
export const SIGNED_OUT_PATH = `${SIGN_IN_PATH}?signed-out=1`;

// The arrival notices of design/pages/sign-in (#223): where the verification mail's link, a saved reset and a
// deleted account land. Relative, as Better Auth's callback check requires (#223 design 2).
export const VERIFIED_CALLBACK_PATH = `${SIGN_IN_PATH}?verified=1`;
export const PASSWORD_RESET_DONE_PATH = `${SIGN_IN_PATH}?reset=1`;
export const ACCOUNT_DELETED_PATH = `${SIGN_IN_PATH}?deleted=1`;

/** `value` when it is a same-origin path, else `/`. */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_NEXT_LENGTH) return "/";
  if (!value.startsWith("/")) return "/";
  // "//host" and "/\host" are protocol-relative URLs to a browser.
  if (value[1] === "/" || value[1] === "\\") return "/";
  if (value.includes("\\") || CONTROL_CHARACTER.test(value)) return "/";
  return value;
}

/** The sign-in page that returns to `returnPath` (a path plus query) afterwards. */
export function signInPath(returnPath: string): string {
  return `${SIGN_IN_PATH}?next=${encodeURIComponent(returnPath)}`;
}

/** Paths the proxy lets through without a session cookie. */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PAGE_PATHS.has(pathname) || pathname.startsWith(AUTH_API_PREFIX);
}

/**
 * The request header that carries the pathname to the not-found page, which gets no route parameters. The
 * proxy sets it on every request it passes through, replacing any value the client sent.
 */
export const PATHNAME_HEADER = "x-academy-pathname";

/** The request's headers with PATHNAME_HEADER set to its own pathname, for `NextResponse.next`. */
export function forwardedRequestHeaders(request: {
  headers: Headers;
  nextUrl: { pathname: string };
}): Headers {
  const headers = new Headers(request.headers);
  headers.set(PATHNAME_HEADER, request.nextUrl.pathname);
  return headers;
}
