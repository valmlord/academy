import { APIError } from "better-auth/api";
import { DrizzleQueryError } from "drizzle-orm";
import { createSessionReader, type SessionData } from "@/lib/session-reader";

/**
 * What Better Auth 1.7.14's getSession rejects with when the database cannot be reached (measured for
 * #386 with the Drizzle adapter): its APIError, whose body.code is Better Auth's own
 * FAILED_TO_GET_SESSION, over Drizzle's DrizzleQueryError over the Node error, the only link with a
 * `code` property. The canary sits where the real chain carries the session token.
 */
export function failedSessionRead(code: string, canary: string): APIError {
  const nodeError = Object.assign(new Error(`${code} ${canary}`), { code });
  const queryError = new DrizzleQueryError(
    `select "id", "token" from "sessions" where "sessions"."token" = ${canary}`,
    [canary],
    nodeError,
  );
  return APIError.from(
    "INTERNAL_SERVER_ERROR",
    { code: "FAILED_TO_GET_SESSION", message: "Failed to get session" },
    { cause: queryError },
  );
}

export function sessionReadRejecting(rejection: unknown): () => Promise<SessionData | null> {
  const read = createSessionReader({ getSession: () => Promise.reject(rejection) });
  return () => read(new Headers());
}
