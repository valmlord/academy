import "server-only";
import { createDb, type Database } from "@academy/db";
import { type Auth, betterAuth } from "better-auth";
import { readPublicOrigin } from "../../server/public-origin.ts";
import { createAccountDeletion } from "../account/deletion";
import { createAccountFiles } from "../account/files";
import { readEveryCourse } from "../course/courses";
import { nodeCourseFs } from "../course/node-fs";
import { courseRoot } from "../course/root";
import { describeDbError } from "../db-error";
import { readSmtpConfig } from "../mail/env";
import { createMailSender } from "../mail/sender";
import { workspaceClient } from "../workspace/client";
import { readAuthSecret } from "./env";
import { createAuthLog } from "./logger";
import { createAuthOptions, withoutNextCookies } from "./options";

// Wiring only (design 4.16): every test and the seed build their own instance from the marker-free
// modules, because this file's server-only import throws outside Next's server layers.

// Created on first use, never at import: next build evaluates route modules without DATABASE_URL or
// the secret. Kept on globalThis, because next dev re-evaluates an edited module and a module-scope
// memo would orphan the old pg.Pool on every edit.
const DB_SLOT = Symbol.for("academy.web.db");
const AUTH_SLOT = Symbol.for("academy.web.auth");
const SESSION_READ_AUTH_SLOT = Symbol.for("academy.web.auth.session-read");

// globalThis declares no slot for these three symbols; the assertion adds exactly those three, optional.
const slots = globalThis as typeof globalThis & {
  [DB_SLOT]?: Database;
  [AUTH_SLOT]?: Auth;
  [SESSION_READ_AUTH_SLOT]?: Auth;
};

/** The app's one Drizzle instance over one pg pool. */
export function getDb(): Database {
  slots[DB_SLOT] ??= createDb(process.env.DATABASE_URL ?? "", {
    onPoolError: (error) => {
      console.error(`web: idle database connection failed (${describeDbError(error)})`);
    },
  }).db;
  return slots[DB_SLOT];
}

interface AuthInstances {
  auth: Auth;
  sessionReadAuth: Auth;
}

// Reads the environment once and builds both instances from one options object, so they cannot disagree on the
// secret or the cookie options. Both slots are assigned only after both instances exist, so a throw leaves both
// empty and the next call retries.
function buildAuthInstances(): AuthInstances {
  const secret = readAuthSecret({
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_SECRETS: process.env.BETTER_AUTH_SECRETS,
  });
  const log = createAuthLog((line) => console.error(line));
  const publicOrigin = readPublicOrigin({
    ACADEMY_PUBLIC_ORIGIN: process.env.ACADEMY_PUBLIC_ORIGIN,
  });
  const smtp = readSmtpConfig({
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASSWORD: process.env.SMTP_PASSWORD,
    SMTP_FROM: process.env.SMTP_FROM,
  });
  const mail = createMailSender({ smtp, log: (line) => console.log(line) });
  const accountFiles = createAccountFiles({
    // Not lib/course/server: its reads are per-request cache() of React, and both instances outlive requests.
    readCourses: () =>
      readEveryCourse({ fs: nodeCourseFs, root: () => courseRoot(process.env, process.cwd()) }),
    workspace: workspaceClient,
    log: (line) => console.error(line),
  });
  const accountDeletion = createAccountDeletion({
    db: getDb(),
    files: accountFiles,
    log: (line) => console.error(line),
  });
  const options = createAuthOptions({
    db: getDb(),
    secret,
    log,
    publicOrigin,
    mail,
    accountDeletion,
  });
  const auth = betterAuth(options);
  const sessionReadAuth = betterAuth(withoutNextCookies(options));
  slots[AUTH_SLOT] = auth;
  slots[SESSION_READ_AUTH_SLOT] = sessionReadAuth;
  return { auth, sessionReadAuth };
}

function authInstances(): AuthInstances {
  const auth = slots[AUTH_SLOT];
  const sessionReadAuth = slots[SESSION_READ_AUTH_SLOT];
  if (auth === undefined || sessionReadAuth === undefined) return buildAuthInstances();
  return { auth, sessionReadAuth };
}

/**
 * The Better Auth instance of the route handler and of sign-out, whose nextCookies() writes the cookies Better Auth
 * sets; throws `InvalidAuthSecretError` for a refused secret, `InvalidPublicOriginError` for a refused
 * ACADEMY_PUBLIC_ORIGIN and `InvalidSmtpConfigError` for a refused SMTP configuration.
 */
export function getAuth(): Auth {
  return authInstances().auth;
}

/**
 * The same options without nextCookies(), for lib/session.ts; built together with getAuth's instance, so both share
 * the secret, the cookie names and the one pg pool. Only lib/session.ts reads through it; never call a writing
 * endpoint (signOut) on it, because the cookies such a call sets would not reach the browser. Throws as getAuth does.
 */
export function getSessionReadAuth(): Auth {
  return authInstances().sessionReadAuth;
}
