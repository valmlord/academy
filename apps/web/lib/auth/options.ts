import { accounts, type Database, sessions, users, verifications } from "@academy/db";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import type { PublicOrigin } from "../../server/public-origin.ts";
import type { AuthLog } from "./logger";

/**
 * The loopback hosts the dynamic base URL always accepts, on any port: pnpm dev (3000), compose (3080) and
 * isolated runs; the stack publishes its ports on 127.0.0.1 only. Given a public origin (getAuth reads
 * ACADEMY_PUBLIC_ORIGIN; the seed passes none), createAuthOptions adds that origin's host and no other.
 * Every other Host is still refused, which blocks DNS rebinding because Better Auth throws before its
 * router runs (ADR-0008 item 6).
 */
export const LOOPBACK_HOST_PATTERNS: readonly string[] = ["localhost:*", "127.0.0.1:*", "[::1]:*"];

export interface AuthOptionsInput {
  db: Database;
  /** Already validated by `readAuthSecret`. */
  secret: string;
  log: AuthLog;
  publicOrigin: PublicOrigin | null;
}

/** The one Better Auth configuration of the app, shared by the server, the seed and the tests. */
export function createAuthOptions({
  db,
  secret,
  log,
  publicOrigin,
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
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    // Defaults (7 d, extended after 1 d of use), written out; no cookie cache: every read is a DB read.
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    // Better Auth enables the limiter only in production by default; AC7 must hold in every mode.
    rateLimit: { enabled: true },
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
