import { accounts, type Database, sessions, users, verifications } from "@academy/db";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { z } from "zod";
import type { PublicOrigin } from "../../server/public-origin.ts";
import type { AccountDeletion, DeleteRefusal } from "../account/deletion";
import type { MailSender } from "../mail/sender";
import type { AuthLog } from "./logger";
import { isSignUpClosed } from "./sign-up-gate";

/**
 * The loopback hosts the dynamic base URL always accepts, on any port: pnpm dev (3000), compose (3080) and
 * isolated runs. The compose stacks publish web on 127.0.0.1 only; pnpm dev (next dev) listens on every
 * interface, so a LAN client that sends a loopback Host reaches it (ADR-0008 residuals as amended by #574).
 * Given a public origin (getAuth reads ACADEMY_PUBLIC_ORIGIN; the seed passes none), createAuthOptions adds that
 * origin's host and no other. Every other Host is still refused, which blocks DNS rebinding because Better Auth
 * throws before its router runs (ADR-0008 item 6); it is not access control.
 */
export const LOOPBACK_HOST_PATTERNS: readonly string[] = ["localhost:*", "127.0.0.1:*", "[::1]:*"];

export interface AuthOptionsInput {
  db: Database;
  /** Already validated by `readAuthSecret`. */
  secret: string;
  log: AuthLog;
  publicOrigin: PublicOrigin | null;
  mail: MailSender;
  accountDeletion: AccountDeletion;
}

// The built-in sign-in rule's numbers: /delete-user checks a password, and Better Auth gives it only the default 100
// per 10 s (#223).
const DELETE_USER_RATE_LIMIT = { window: 10, max: 3 };

const DeleteBodySchema = z.object({ password: z.string().min(1) });

// Better Auth lets a session younger than its fresh age delete without a password; ADR-0008 item 12 as amended by
// #223 asks for the password on every delete, so the server refuses a body without one.
const refuseDeleteWithoutPassword = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== "/delete-user") return;
  if (DeleteBodySchema.safeParse(ctx.body).success) return;
  throw new APIError("BAD_REQUEST", {
    code: "PASSWORD_REQUIRED",
    message: "password is required to delete the account",
  });
});

// Thrown by beforeDelete, which Better Auth runs before it deletes any row; every code answers 503 and the account
// page shows its server error for each (lib/auth-outcome.ts rule 5).
const DELETE_REFUSALS: Readonly<Record<DeleteRefusal, { code: string; message: string }>> = {
  "not-recorded": {
    code: "DELETION_NOT_RECORDED",
    message: "the account deletion could not be recorded; nothing was deleted",
  },
  "files-kept": {
    code: "USER_FILES_NOT_REMOVED",
    message:
      "the account's working folders or transcripts could not be removed; nothing was deleted",
  },
};

/** The one Better Auth configuration of the app, shared by the server, the seed and the tests. */
export function createAuthOptions({
  db,
  secret,
  log,
  publicOrigin,
  mail,
  accountDeletion,
}: AuthOptionsInput): BetterAuthOptions {
  return {
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { users, sessions, accounts, verifications },
      usePlural: true,
    }),
    secret,
    baseURL:
      publicOrigin === null
        ? { allowedHosts: [...LOOPBACK_HOST_PATTERNS], protocol: "http" }
        : { allowedHosts: [...LOOPBACK_HOST_PATTERNS, publicOrigin.host], protocol: "https" },
    emailAndPassword: {
      enabled: true,
      disableSignUp: isSignUpClosed(publicOrigin),
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => mail.send("reset-password", user.email, url),
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => mail.send("confirm-email", user.email, url),
    },
    user: {
      changeEmail: { enabled: true },
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          const refusal = await accountDeletion.beforeDelete(user.id);
          if (refusal !== null) throw new APIError("SERVICE_UNAVAILABLE", DELETE_REFUSALS[refusal]);
        },
        afterDelete: async (user) => accountDeletion.afterDelete(user.id),
      },
    },
    hooks: { before: refuseDeleteWithoutPassword },
    // Defaults (7 d, extended after 1 d of use), written out; no cookie cache: every read is a DB read.
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    // Better Auth enables the limiter only in production by default; AC7 must hold in every mode.
    rateLimit: { enabled: true, customRules: { "/delete-user": DELETE_USER_RATE_LIMIT } },
    advanced: {
      // Secure cookies only when given a public origin, which is always https: over plain-http loopback a
      // Secure or __Secure- cookie may not round-trip.
      useSecureCookies: publicOrigin !== null,
      // Explicit, because Better Auth skips the origin check under NODE_ENV=test by default.
      disableOriginCheck: false,
    },
    logger: { level: "warn", log },
    telemetry: { enabled: false },
    // Must stay the last plugin (Better Auth warns otherwise).
    plugins: [nextCookies()],
  };
}

// Taken from the plugin itself, so a renamed id cannot leave withoutNextCookies filtering nothing.
export const NEXT_COOKIES_PLUGIN_ID: string = nextCookies().id;

/**
 * The same configuration without the plugin that writes cookies through next/headers, for the session read of the
 * data access layer (lib/session.ts, #649). Every other plugin is kept, because a plugin may change what getSession
 * returns.
 */
export function withoutNextCookies(options: BetterAuthOptions): BetterAuthOptions {
  return {
    ...options,
    plugins: options.plugins?.filter((plugin) => plugin.id !== NEXT_COOKIES_PLUGIN_ID),
  };
}
