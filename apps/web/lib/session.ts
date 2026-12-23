import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getSessionReadAuth } from "./auth";
import { signInPath } from "./next-path";
import { createSessionReader, type SessionData } from "./session-reader";

// The data access layer (ADR-0008 item 8): every protected page calls requireSession, every route
// handler getSession plus its own 401, every server action one of them. Wiring only; the logic is in
// session-reader.ts.

// Read through the instance without nextCookies() (#649). Its after hook writes the Set-Cookie headers of a
// server-side call through cookies().set (better-auth 1.7.14 dist/integrations/next-js.mjs:76-99), and getSession
// expires the cookie when the session row is gone or expired (dist/api/routes/session.mjs:155-156). Inside a server
// action Next then re-renders the page into the action's answer, where requireSession redirects to sign-in. A dead
// cookie is cleared by the next GET /api/auth/get-session, which goes through Better Auth's router.
const readSession = createSessionReader({
  getSession: (input) => getSessionReadAuth().api.getSession(input),
});

// One database read per render. Outside a render (server actions, route handlers) cache() calls straight
// through.
const cachedSession = cache(async (): Promise<SessionData | null> => readSession(await headers()));

/** The signed-in user's session, or null; throws SessionReadError when the read fails. */
export async function getSession(): Promise<SessionData | null> {
  return cachedSession();
}

/** The session, or a redirect to the sign-in page that returns to `returnPath` afterwards. */
export async function requireSession(returnPath: string): Promise<SessionData> {
  const session = await getSession();
  if (session === null) redirect(signInPath(returnPath));
  return session;
}
