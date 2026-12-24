import { randomBytes } from "node:crypto";
import { type Auth, betterAuth } from "better-auth";
import { sql } from "drizzle-orm";
import { vi } from "vitest";
import { createAccountDeletion } from "@/lib/account/deletion";
import { createAuthLog } from "@/lib/auth/logger";
import { createAuthOptions, withoutNextCookies } from "@/lib/auth/options";
import type { MailKind } from "@/lib/mail/texts";
import type { PublicOrigin } from "@/server/public-origin";
import type { TestDatabase } from "./db";

// Built from the marker-free modules, like the app's getAuth() and getSessionReadAuth(); never
// lib/auth/index.ts (server-only).

export const SESSION_COOKIE = "better-auth.session_token";
export const APP_HOST = "127.0.0.1:3080";
export const APP_ORIGIN = `http://${APP_HOST}`;

export interface SentMail {
  kind: MailKind;
  to: string;
  url: string;
}

/** The account files port with an answer the test switches and a log of every call, in order. */
export interface FakeAccountFiles {
  /** What `removeAll` answers once `queued` is empty; true unless the test sets it. */
  answer: boolean;
  /** Answers of the next `removeAll` calls, taken in call order before `answer` applies. */
  queued: (() => Promise<boolean>)[];
  calls: {
    method: "removeAll" | "removeTranscriptsAfterDelete";
    userId: string;
    /** Whether the user's row was still in `users` when the call came. */
    userRowExisted: boolean;
    /** Whether the user's `account_deletions` row existed when the call came. */
    deletionRecorded: boolean;
  }[];
}

export interface TestAuth {
  auth: Auth;
  /** Built from the same options as `auth` through withoutNextCookies, as getSessionReadAuth() is. */
  readAuth: Auth;
  /** Every line the redacting logger wrote. */
  sink: ReturnType<typeof vi.fn<(line: string) => void>>;
  /** Every mail the auth instance asked to send, in order. */
  mails: SentMail[];
  files: FakeAccountFiles;
  /** Every line the account deletion logged. */
  deletionLines: string[];
}

export function testAuth(
  database: TestDatabase,
  publicOrigin: PublicOrigin | null = null,
): TestAuth {
  const sink = vi.fn<(line: string) => void>();
  const mails: SentMail[] = [];
  const files: FakeAccountFiles = { answer: true, queued: [], calls: [] };
  const deletionLines: string[] = [];
  const userRowExisted = async (userId: string): Promise<boolean> =>
    (await database.db.execute(sql`SELECT 1 FROM users WHERE id = ${userId}`)).rows.length > 0;
  const deletionRecorded = async (userId: string): Promise<boolean> =>
    (await database.db.execute(sql`SELECT 1 FROM account_deletions WHERE user_id = ${userId}`)).rows
      .length > 0;
  const accountDeletion = createAccountDeletion({
    db: database.db,
    files: {
      removeAll: async (userId) => {
        files.calls.push({
          method: "removeAll",
          userId,
          userRowExisted: await userRowExisted(userId),
          deletionRecorded: await deletionRecorded(userId),
        });
        const next = files.queued.shift();
        return next === undefined ? files.answer : next();
      },
      removeTranscriptsAfterDelete: async (userId) => {
        files.calls.push({
          method: "removeTranscriptsAfterDelete",
          userId,
          userRowExisted: await userRowExisted(userId),
          deletionRecorded: await deletionRecorded(userId),
        });
      },
    },
    log: (line) => deletionLines.push(line),
  });
  const options = createAuthOptions({
    db: database.db,
    secret: randomBytes(32).toString("hex"),
    log: createAuthLog(sink),
    publicOrigin,
    mail: {
      send: async (kind, to, url) => {
        mails.push({ kind, to, url });
      },
    },
    accountDeletion,
  });
  const auth = betterAuth(options);
  const readAuth = betterAuth(withoutNextCookies(options));
  return { auth, readAuth, sink, mails, files, deletionLines };
}

/**
 * A user with a credential account, written the way the seed writes it (Better Auth's adapter). Confirmed by
 * default, because sign-in refuses an unconfirmed address.
 */
export async function createCredentialUser(
  auth: Auth,
  email: string,
  password: string,
  emailVerified = true,
): Promise<string> {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser(
    { email, name: "Learner", emailVerified },
    { method: "email-password" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(password),
  });
  return user.id;
}

let forwardedFor = 0;

export interface AuthRequestInit {
  method?: "GET" | "POST";
  body?: unknown;
  cookie?: string;
  host?: string;
  origin?: string;
  /** Defaults to a fresh address per request, so no two requests share a rate-limit bucket. */
  xff?: string;
}

/** A request to Better Auth's handler as the browser on the compose stack sends it. */
export function authRequest(path: string, init: AuthRequestInit = {}): Request {
  forwardedFor += 1;
  const host = init.host ?? APP_HOST;
  const headers = new Headers({
    host,
    origin: init.origin ?? APP_ORIGIN,
    "x-forwarded-for":
      init.xff ?? `10.29.${Math.floor(forwardedFor / 250) + 100}.${forwardedFor % 250}`,
  });
  if (init.cookie !== undefined) headers.set("cookie", init.cookie);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`http://${host}/api/auth${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

/** `name=value` of the session cookie a response sets; throws when it sets none. */
export function sessionCookieOf(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${SESSION_COOKIE}=`));
  if (cookie === undefined) throw new Error(`the response sets no ${SESSION_COOKIE} cookie`);
  return cookie.split(";", 1)[0] ?? "";
}

export async function signIn(
  auth: Auth,
  email: string,
  password: string,
  init: AuthRequestInit = {},
): Promise<Response> {
  return auth.handler(authRequest("/sign-in/email", { ...init, body: { email, password } }));
}
