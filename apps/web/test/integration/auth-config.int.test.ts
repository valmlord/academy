import { mentorReviews } from "@academy/db";
import type { Auth } from "better-auth";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPublicOrigin } from "@/server/public-origin";
import {
  APP_ORIGIN,
  type AuthRequestInit,
  authRequest,
  createCredentialUser,
  SESSION_COOKIE,
  sessionCookieOf,
  signIn,
  testAuth,
} from "./auth";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, finishedAttempt, seedProgress } from "./progress-seed";

const EMAIL = "learner@example.com";
const PASSWORD = "correct horse battery";

let database: TestDatabase | undefined;

afterEach(async () => {
  await database?.drop();
  database = undefined;
});

async function userCount(db: TestDatabase): Promise<unknown> {
  return (await db.rows(`SELECT count(*)::int AS n FROM users`))[0]?.n;
}

describe("I-map: Better Auth's schema check accepts the Drizzle schema", () => {
  it("resolves the check and logs no schema mismatch", async () => {
    database = await testDatabase();
    const { auth, sink } = testAuth(database);

    const ctx = await auth.$context;

    expect(typeof ctx.checkSchema).toBe("function");
    await expect(ctx.checkSchema?.()).resolves.toBeUndefined();
    expect(sink.mock.calls.flat().join("\n")).not.toContain("SchemaMismatch");
  });
});

describe("I-signin: email and password sign-in over the handler", () => {
  it("sets an HttpOnly, SameSite=Lax, non-Secure session cookie for correct credentials", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, EMAIL, PASSWORD);

    const response = await signIn(auth, EMAIL, PASSWORD);

    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((line) => line.includes(SESSION_COOKIE));
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=`));
    expect(cookie).not.toContain("__Secure-");
    expect(cookie).not.toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
  });

  it("answers 401 to a wrong password and to an unknown email", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, EMAIL, PASSWORD);

    const wrong = await signIn(auth, EMAIL, "wrong password!");
    const unknown = await signIn(auth, "nobody@example.com", PASSWORD);

    expect([wrong.status, unknown.status]).toEqual([401, 401]);
  });
});

describe("I-rl: the sign-in rate limit is on in every mode", () => {
  it("answers 429 to the fourth attempt within 10 s from one address, and 401 to another address", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, EMAIL, PASSWORD);
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 3; attempt += 1) {
      statuses.push((await signIn(auth, EMAIL, "wrong password!", { xff: "10.29.0.1" })).status);
    }
    const fourth = await signIn(auth, EMAIL, "wrong password!", { xff: "10.29.0.1" });
    const otherAddress = await signIn(auth, EMAIL, "wrong password!", { xff: "10.29.0.2" });

    expect(statuses).toEqual([401, 401, 401]);
    expect(fourth.status).toBe(429);
    expect(fourth.headers.get("x-retry-after")).toMatch(/^\d+$/);
    expect(otherAddress.status).toBe(401);
  });
});

describe("I-origin: sign-out checks the Origin of a cookie-carrying POST", () => {
  async function sessionRows(db: TestDatabase): Promise<unknown> {
    return (await db.rows(`SELECT count(*)::int AS n FROM sessions`))[0]?.n;
  }

  it("refuses a foreign Origin with 403 and keeps the session", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, EMAIL, PASSWORD);
    const cookie = sessionCookieOf(await signIn(auth, EMAIL, PASSWORD));

    const response = await auth.handler(
      authRequest("/sign-out", { method: "POST", cookie, origin: "http://evil.example" }),
    );

    expect(response.status).toBe(403);
    expect(await sessionRows(database)).toBe(1);
  });

  it.each([
    { host: "127.0.0.1:3080", origin: "http://127.0.0.1:3080" },
    { host: "localhost:3000", origin: "http://localhost:3000" },
  ])(
    "signs out a same-origin request from $origin and deletes the session",
    async ({ host, origin }) => {
      database = await testDatabase();
      const { auth } = testAuth(database);
      await createCredentialUser(auth, EMAIL, PASSWORD);
      const cookie = sessionCookieOf(await signIn(auth, EMAIL, PASSWORD, { host, origin }));

      const response = await auth.handler(
        authRequest("/sign-out", { method: "POST", cookie, host, origin }),
      );

      expect(response.status).toBe(200);
      expect(await sessionRows(database)).toBe(0);
    },
  );
});

describe("I-host: a Host outside the loopback patterns is refused before any credential check", () => {
  it("rejects the handler call and creates no session for correct credentials", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, EMAIL, PASSWORD);

    const call = signIn(auth, EMAIL, PASSWORD, {
      host: "evil.example:3080",
      origin: "http://evil.example:3080",
    });

    await expect(call).rejects.toThrow(/is not in the allowed hosts list/);
    expect((await database.rows(`SELECT count(*)::int AS n FROM sessions`))[0]?.n).toBe(0);
  });
});

describe("I-auth-public: one https origin behind a TLS proxy", () => {
  const PUBLIC_ORIGIN = "https://academy.example";
  const PUBLIC_HOST = "academy.example";

  async function sessionCount(db: TestDatabase): Promise<unknown> {
    return (await db.rows(`SELECT count(*)::int AS n FROM sessions`))[0]?.n;
  }

  async function publicAuth(): Promise<{ auth: Auth; database: TestDatabase }> {
    const created = await testDatabase();
    database = created;
    const { auth } = testAuth(created, readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: PUBLIC_ORIGIN }));
    await createCredentialUser(auth, EMAIL, PASSWORD);
    return { auth, database: created };
  }

  it("signs in from the public host and sets a __Secure- session cookie with Secure, HttpOnly and SameSite=Lax", async () => {
    const { auth } = await publicAuth();

    const response = await signIn(auth, EMAIL, PASSWORD, {
      host: PUBLIC_HOST,
      origin: PUBLIC_ORIGIN,
    });

    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((line) => line.includes(SESSION_COOKIE));
    expect(cookie).toMatch(new RegExp(`^__Secure-${SESSION_COOKIE}=`));
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
  });

  it("refuses the public host's http origin with 403 and creates no session", async () => {
    const { auth, database: db } = await publicAuth();

    const response = await signIn(auth, EMAIL, PASSWORD, {
      host: PUBLIC_HOST,
      origin: `http://${PUBLIC_HOST}`,
    });

    expect(response.status).toBe(403);
    expect(await sessionCount(db)).toBe(0);
  });

  it("refuses a foreign https origin with 403 and creates no session", async () => {
    const { auth, database: db } = await publicAuth();

    const response = await signIn(auth, EMAIL, PASSWORD, {
      host: PUBLIC_HOST,
      origin: "https://evil.example",
    });

    expect(response.status).toBe(403);
    expect(await sessionCount(db)).toBe(0);
  });

  it("rejects a Host that is neither loopback nor the public host", async () => {
    const { auth, database: db } = await publicAuth();

    const call = signIn(auth, EMAIL, PASSWORD, {
      host: "other.example",
      origin: "https://other.example",
    });

    await expect(call).rejects.toThrow(/is not in the allowed hosts list/);
    expect(await sessionCount(db)).toBe(0);
  });

  it("still signs in from a loopback Host with its http origin", async () => {
    const { auth, database: db } = await publicAuth();

    const response = await signIn(auth, EMAIL, PASSWORD, {
      host: "127.0.0.1:3080",
      origin: "http://127.0.0.1:3080",
    });

    expect(response.status).toBe(200);
    expect(await sessionCount(db)).toBe(1);
  });
});

// #223: sign-up, confirmation, reset, account changes and deletion (design 8.1).

const ANNA = "anna@example.com";
const ANNA_PASSWORD = "anna-password-1";
const SIGN_UP_CALLBACK = "/sign-in?verified=1";
const RESET_REDIRECT = "/reset-password";
const CHANGE_EMAIL_CALLBACK = "/account?email=changed";
const AUTH_PREFIX = "/api/auth";
// Better Auth's default expiry of both links (emailVerification.expiresIn, resetPasswordTokenExpiresIn), the
// "1 час" of the copy and the mails.
const LINK_LIFETIME_MS = 3_600_000;
const EXPIRY_TOLERANCE_MS = 5_000;

async function signUp(
  auth: Auth,
  email: string,
  password: string = ANNA_PASSWORD,
  init: AuthRequestInit = {},
): Promise<Response> {
  return auth.handler(
    authRequest("/sign-up/email", {
      ...init,
      body: { name: "Анна", email, password, callbackURL: SIGN_UP_CALLBACK },
    }),
  );
}

/** The path under /api/auth of a link Better Auth mailed, so the test handler can open it. */
function handlerPathOf(mailedUrl: string): string {
  const url = new URL(mailedUrl);
  expect(url.origin).toBe(APP_ORIGIN);
  expect(url.pathname.startsWith(`${AUTH_PREFIX}/`)).toBe(true);
  return `${url.pathname.slice(AUTH_PREFIX.length)}${url.search}`;
}

/** Path and query of a redirect's Location, resolved against the app's origin. */
function redirectTarget(response: Response): string {
  const location = response.headers.get("location");
  if (location === null)
    throw new Error(`expected a redirect, got ${response.status} without Location`);
  const url = new URL(location, APP_ORIGIN);
  return `${url.pathname}${url.search}`;
}

function setsSessionCookie(response: Response): boolean {
  return response.headers.getSetCookie().some((line) => line.startsWith(`${SESSION_COOKIE}=`));
}

async function sessionEmail(auth: Auth, cookie: string): Promise<string | null> {
  const response = await auth.handler(authRequest("/get-session", { cookie }));
  const body: unknown = await response.json();
  if (body === null) return null;
  const email: unknown = Reflect.get(Reflect.get(Object(body), "user") ?? {}, "email");
  if (typeof email !== "string")
    throw new Error("get-session answered a session without a user email");
  return email;
}

async function codeOf(response: Response): Promise<unknown> {
  const body: unknown = await response.json();
  return Reflect.get(Object(body), "code");
}

async function emailVerified(db: TestDatabase, email: string): Promise<unknown> {
  const result = await db.db.execute(sql`SELECT email_verified FROM users WHERE email = ${email}`);
  return result.rows[0]?.email_verified;
}

function onlyMail(mails: { kind: string; to: string; url: string }[]): {
  kind: string;
  to: string;
  url: string;
} {
  expect(mails).toHaveLength(1);
  const [mail] = mails;
  if (mail === undefined) throw new Error("no mail was sent");
  return mail;
}

async function deleteUser(
  auth: Auth,
  cookie: string,
  body: unknown,
  xff?: string,
): Promise<Response> {
  return auth.handler(
    authRequest("/delete-user", { cookie, body, ...(xff === undefined ? {} : { xff }) }),
  );
}

describe("I-signup: sign-up is open and confirms the address by mail", () => {
  it("I-signup-1 creates an unconfirmed user without a session and mails one confirmation link to it", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);

    const response = await signUp(auth, ANNA);

    expect(response.status).toBe(200);
    expect(setsSessionCookie(response)).toBe(false);
    expect(await emailVerified(database, ANNA)).toBe(false);
    const mail = onlyMail(mails);
    expect(mail.kind).toBe("confirm-email");
    expect(mail.to).toBe(ANNA);
    const url = new URL(mail.url);
    expect(url.pathname).toBe(`${AUTH_PREFIX}/verify-email`);
    expect(url.searchParams.get("callbackURL")).toBe(SIGN_UP_CALLBACK);
  });

  it("I-signup-2 answers a taken address like a new one, creating and mailing nothing", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);
    await createCredentialUser(auth, ANNA, PASSWORD);

    const response = await signUp(auth, ANNA);

    expect(response.status).toBe(200);
    expect(await userCount(database)).toBe(1);
    expect(mails).toEqual([]);
  });
});

describe("I-signup-closed: a stack with a public origin refuses every sign-up (#574)", () => {
  const PUBLIC_ORIGIN = "https://academy.example";
  const PUBLIC_HOST = "academy.example";

  it.each([
    {
      caller: "the public host through the proxy",
      init: { host: PUBLIC_HOST, origin: PUBLIC_ORIGIN },
    },
    { caller: "a loopback caller on the host", init: {} },
  ])(
    "answers $caller with 400 EMAIL_PASSWORD_SIGN_UP_DISABLED, creating and mailing nothing",
    async ({ init }) => {
      database = await testDatabase();
      const { auth, mails } = testAuth(
        database,
        readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: PUBLIC_ORIGIN }),
      );

      const response = await signUp(auth, ANNA, ANNA_PASSWORD, init);

      expect(response.status).toBe(400);
      expect(await codeOf(response)).toBe("EMAIL_PASSWORD_SIGN_UP_DISABLED");
      expect(await userCount(database)).toBe(0);
      expect(mails).toEqual([]);
    },
  );
});

describe("I-verify: an unconfirmed address cannot sign in until its link is opened", () => {
  it("I-verify-1 refuses sign-in with 403 EMAIL_NOT_VERIFIED, confirms through the link without a session, then signs in", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);
    await signUp(auth, ANNA);

    const before = await signIn(auth, ANNA, ANNA_PASSWORD);
    const opened = await auth.handler(authRequest(handlerPathOf(onlyMail(mails).url)));
    const after = await signIn(auth, ANNA, ANNA_PASSWORD);

    expect(before.status).toBe(403);
    expect(await codeOf(before)).toBe("EMAIL_NOT_VERIFIED");
    expect(opened.status).toBe(302);
    expect(redirectTarget(opened)).toBe(SIGN_UP_CALLBACK);
    expect(setsSessionCookie(opened)).toBe(false);
    expect(await emailVerified(database, ANNA)).toBe(true);
    expect(after.status).toBe(200);
  });
});

describe("I-reset: password reset by a mailed link", () => {
  async function requestReset(auth: Auth, email: string): Promise<Response> {
    return auth.handler(
      authRequest("/request-password-reset", { body: { email, redirectTo: RESET_REDIRECT } }),
    );
  }

  it("I-reset-1 mails one reset link for a known address and answers an unknown one alike without mail", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);
    await createCredentialUser(auth, ANNA, ANNA_PASSWORD);

    const known = await requestReset(auth, ANNA);
    const sentForKnown = [...mails];
    const unknown = await requestReset(auth, "nobody@example.com");

    expect(known.status).toBe(200);
    expect(sentForKnown.map(({ kind, to }) => ({ kind, to }))).toEqual([
      { kind: "reset-password", to: ANNA },
    ]);
    expect(unknown.status).toBe(200);
    expect(mails).toHaveLength(1);
  });

  it("I-reset-2 opens the link, saves the new password, ends the old session and refuses the token twice", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);
    await createCredentialUser(auth, ANNA, ANNA_PASSWORD);
    const oldCookie = sessionCookieOf(await signIn(auth, ANNA, ANNA_PASSWORD));
    await requestReset(auth, ANNA);

    const opened = await auth.handler(authRequest(handlerPathOf(onlyMail(mails).url)));
    const target = new URL(redirectTarget(opened), APP_ORIGIN);
    const token = target.searchParams.get("token") ?? "";
    const saved = await auth.handler(
      authRequest("/reset-password", { body: { newPassword: "anna-password-2", token } }),
    );
    const again = await auth.handler(
      authRequest("/reset-password", { body: { newPassword: "anna-password-3", token } }),
    );

    expect(opened.status).toBe(302);
    expect(target.pathname).toBe(RESET_REDIRECT);
    expect(token).not.toBe("");
    expect(saved.status).toBe(200);
    expect(await sessionEmail(auth, oldCookie)).toBeNull();
    expect((await signIn(auth, ANNA, "anna-password-2")).status).toBe(200);
    expect(again.status).toBe(400);
    expect(await codeOf(again)).toBe("INVALID_TOKEN");
  });

  it("I-reset-4 stores the reset token for one hour", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, ANNA, ANNA_PASSWORD);

    const requestedAt = Date.now();
    await requestReset(auth, ANNA);
    const rows = await database.rows(
      `SELECT (extract(epoch FROM expires_at) * 1000)::float8 AS expires_ms FROM verifications
       WHERE identifier LIKE 'reset-password:%'`,
    );

    expect(rows).toHaveLength(1);
    const expiresMs = Number(rows[0]?.expires_ms);
    expect(Math.abs(expiresMs - requestedAt - LINK_LIFETIME_MS)).toBeLessThanOrEqual(
      EXPIRY_TOLERANCE_MS,
    );
  });
});

describe("I-change: password and email changes of a signed-in user", () => {
  it("I-change-1 refuses a wrong current password, and a right one ends the user's other session", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    await createCredentialUser(auth, ANNA, ANNA_PASSWORD);
    const cookie = sessionCookieOf(await signIn(auth, ANNA, ANNA_PASSWORD));
    const otherCookie = sessionCookieOf(await signIn(auth, ANNA, ANNA_PASSWORD));
    const change = (currentPassword: string): Promise<Response> =>
      auth.handler(
        authRequest("/change-password", {
          cookie,
          body: { currentPassword, newPassword: "anna-password-2", revokeOtherSessions: true },
        }),
      );

    const wrong = await change("wrong-password-1");
    const right = await change(ANNA_PASSWORD);

    expect(wrong.status).toBe(400);
    expect(await codeOf(wrong)).toBe("INVALID_PASSWORD");
    expect(right.status).toBe(200);
    expect(await sessionEmail(auth, otherCookie)).toBeNull();
  });

  it("I-change-2 mails the confirmation to the new address, and its link moves the account there", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);
    await createCredentialUser(auth, ANNA, ANNA_PASSWORD);
    const cookie = sessionCookieOf(await signIn(auth, ANNA, ANNA_PASSWORD));
    const newEmail = "anna2@example.com";

    const requested = await auth.handler(
      authRequest("/change-email", {
        cookie,
        body: { newEmail, callbackURL: CHANGE_EMAIL_CALLBACK },
      }),
    );
    const mail = onlyMail(mails);
    const opened = await auth.handler(authRequest(handlerPathOf(mail.url), { cookie }));

    expect(requested.status).toBe(200);
    expect({ kind: mail.kind, to: mail.to }).toEqual({ kind: "confirm-email", to: newEmail });
    expect(opened.status).toBe(302);
    expect(redirectTarget(opened)).toBe(CHANGE_EMAIL_CALLBACK);
    expect(await sessionEmail(auth, cookie)).toBe(newEmail);
  });
});

describe("I-delete: account deletion asks for the password and removes the files first", () => {
  const OTHER = "other@example.com";
  const ROW_TABLES = [
    "users",
    "sessions",
    "accounts",
    "enrollments",
    "lesson_progress",
    "attempts",
    "check_results",
    "mentor_reviews",
  ] as const;

  interface SeededUser {
    userId: string;
    /** Kept from the seeding: once the attempt row is gone, a join through attempts would count nothing. */
    attemptId: string;
    cookie: string;
  }

  /** Rows per table that belong to the user; check_results and mentor_reviews by the seeded attempt's id. */
  async function rowsOf(db: TestDatabase, user: SeededUser): Promise<Record<string, unknown>> {
    const counts: Record<string, unknown> = {};
    for (const table of ROW_TABLES) {
      const condition =
        table === "users"
          ? sql`id = ${user.userId}`
          : table === "check_results" || table === "mentor_reviews"
            ? sql`attempt_id = ${user.attemptId}`
            : sql`user_id = ${user.userId}`;
      const result = await db.db.execute(
        sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE ${condition}`,
      );
      counts[table] = result.rows[0]?.n;
    }
    return counts;
  }

  async function isDeletionRecorded(db: TestDatabase, userId: string): Promise<boolean> {
    const result = await db.db.execute(
      sql`SELECT 1 FROM account_deletions WHERE user_id = ${userId}`,
    );
    return result.rows.length > 0;
  }

  const ONE_ROW_EACH = Object.fromEntries(ROW_TABLES.map((table) => [table, 1]));
  const NO_ROW = Object.fromEntries(ROW_TABLES.map((table) => [table, 0]));

  /** A signed-in user with one row in every table the delete must empty. */
  async function userWithRows(db: TestDatabase, auth: Auth, email: string): Promise<SeededUser> {
    const userId = await createCredentialUser(auth, email, ANNA_PASSWORD);
    const key = { userId, courseId: COURSE_ID, lessonId: "first-lesson" };
    await seedProgress(db.db, key);
    const attemptId = await finishedAttempt(db.db, key, [
      { checkId: "run-check", status: "passed" },
    ]);
    await db.db.insert(mentorReviews).values({ attemptId });
    const cookie = sessionCookieOf(await signIn(auth, email, ANNA_PASSWORD));
    return { userId, attemptId, cookie };
  }

  it("I-delete-1 refuses a delete without a password in the session's first minute and keeps the user", async () => {
    database = await testDatabase();
    const { auth, files } = testAuth(database);
    const anna = await userWithRows(database, auth, ANNA);

    const response = await deleteUser(auth, anna.cookie, {});

    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("PASSWORD_REQUIRED");
    expect(files.calls).toEqual([]);
    expect(await rowsOf(database, anna)).toEqual(ONE_ROW_EACH);
  });

  it("I-delete-2 refuses a wrong password before touching the files", async () => {
    database = await testDatabase();
    const { auth, files } = testAuth(database);
    const anna = await userWithRows(database, auth, ANNA);

    const response = await deleteUser(auth, anna.cookie, { password: "wrong-password-1" });

    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("INVALID_PASSWORD");
    expect(files.calls).toEqual([]);
    expect(await rowsOf(database, anna)).toEqual(ONE_ROW_EACH);
  });

  it("I-delete-3 answers 503 USER_FILES_NOT_REMOVED and deletes no row when the files stay, and keeps no deletion record", async () => {
    database = await testDatabase();
    const { auth, files } = testAuth(database);
    const anna = await userWithRows(database, auth, ANNA);
    files.answer = false;

    const response = await deleteUser(auth, anna.cookie, { password: ANNA_PASSWORD });

    expect(response.status).toBe(503);
    expect(await codeOf(response)).toBe("USER_FILES_NOT_REMOVED");
    expect(files.calls).toEqual([
      { method: "removeAll", userId: anna.userId, userRowExisted: true, deletionRecorded: true },
    ]);
    expect(await rowsOf(database, anna)).toEqual(ONE_ROW_EACH);
    expect(await isDeletionRecorded(database, anna.userId)).toBe(false);
  });

  it("I-delete-4 deletes every row of the user, clears the cookie, keeps another user's rows, removes the transcripts again after, records the deletion before the files go and keeps the record", async () => {
    database = await testDatabase();
    const { auth, files } = testAuth(database);
    const anna = await userWithRows(database, auth, ANNA);
    const other = await userWithRows(database, auth, OTHER);

    const response = await deleteUser(auth, anna.cookie, { password: ANNA_PASSWORD });

    expect(response.status).toBe(200);
    const cleared = response.headers
      .getSetCookie()
      .find((line) => line.startsWith(`${SESSION_COOKIE}=`));
    expect(cleared).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(cleared).toMatch(/Max-Age=0/i);
    expect(await rowsOf(database, anna)).toEqual(NO_ROW);
    expect(await rowsOf(database, other)).toEqual(ONE_ROW_EACH);
    expect(files.calls).toEqual([
      { method: "removeAll", userId: anna.userId, userRowExisted: true, deletionRecorded: true },
      {
        method: "removeTranscriptsAfterDelete",
        userId: anna.userId,
        userRowExisted: false,
        deletionRecorded: true,
      },
    ]);
    expect(await isDeletionRecorded(database, anna.userId)).toBe(true);
    expect(await isDeletionRecorded(database, other.userId)).toBe(false);
  });

  it("I-delete-6 answers 503 DELETION_NOT_RECORDED, sends no file call and deletes no row when the record cannot be written", async () => {
    database = await testDatabase();
    const { auth, files, deletionLines } = testAuth(database);
    const anna = await userWithRows(database, auth, ANNA);
    await database.db.execute(sql`ALTER TABLE account_deletions RENAME TO account_deletions_gone`);

    const response = await deleteUser(auth, anna.cookie, { password: ANNA_PASSWORD });

    expect(response.status).toBe(503);
    expect(await codeOf(response)).toBe("DELETION_NOT_RECORDED");
    expect(files.calls).toEqual([]);
    expect(await rowsOf(database, anna)).toEqual(ONE_ROW_EACH);
    expect(deletionLines).toHaveLength(1);
    expect(deletionLines[0]).toMatch(/^web: account delete refused: deletion not recorded: /);
    expect(deletionLines[0]).not.toContain(anna.userId);
    expect(deletionLines[0]).not.toContain(ANNA);
  });

  it("I-delete-7 a refused delete keeps the record while another delete of the same user has passed its record write", async () => {
    database = await testDatabase();
    const { auth, files } = testAuth(database);
    const anna = await userWithRows(database, auth, ANNA);
    const secondCookie = sessionCookieOf(await signIn(auth, ANNA, ANNA_PASSWORD));
    let openGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    files.queued.push(
      async () => {
        await gate;
        return true;
      },
      async () => false,
    );

    const first = deleteUser(auth, anna.cookie, { password: ANNA_PASSWORD });
    await vi.waitFor(() => expect(files.calls).toHaveLength(1));
    const refused = await deleteUser(auth, secondCookie, { password: ANNA_PASSWORD });

    expect(refused.status).toBe(503);
    expect(await codeOf(refused)).toBe("USER_FILES_NOT_REMOVED");
    expect(await isDeletionRecorded(database, anna.userId)).toBe(true);

    openGate();
    const deleted = await first;

    expect(deleted.status).toBe(200);
    expect(await rowsOf(database, anna)).toEqual(NO_ROW);
    expect(await isDeletionRecorded(database, anna.userId)).toBe(true);
  });

  it("I-delete-5 answers 429 to the fourth delete within 10 s from one address, and 400 to another address", async () => {
    database = await testDatabase();
    const { auth } = testAuth(database);
    const { cookie } = await userWithRows(database, auth, ANNA);
    const wrong = { password: "wrong-password-1" };
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await deleteUser(auth, cookie, wrong, "10.29.5.1");
      statuses.push(response.status);
      expect(await codeOf(response)).toBe("INVALID_PASSWORD");
    }
    const fourth = await deleteUser(auth, cookie, wrong, "10.29.5.1");
    const otherAddress = await deleteUser(auth, cookie, wrong, "10.29.5.2");

    expect(statuses).toEqual([400, 400, 400]);
    expect(fourth.status).toBe(429);
    expect(fourth.headers.get("x-retry-after")).toMatch(/^\d+$/);
    expect(otherAddress.status).toBe(400);
  });
});

describe("I-email-format: Better Auth's body schema refuses a malformed address before the handler", () => {
  const MALFORMED = ["anna@localhost", "a@b", "a.@example.com", "анна@пример.рф"];

  it("I-email-format-1 answers 400 VALIDATION_ERROR to each malformed address on the four email endpoints and 200 to a well-formed one", async () => {
    database = await testDatabase();
    const { auth, mails } = testAuth(database);
    await createCredentialUser(auth, EMAIL, PASSWORD);
    const cookie = sessionCookieOf(await signIn(auth, EMAIL, PASSWORD));
    const send = (endpoint: string, email: string): Promise<Response> => {
      if (endpoint === "/sign-up/email") return signUp(auth, email);
      if (endpoint === "/request-password-reset") {
        return auth.handler(authRequest(endpoint, { body: { email, redirectTo: RESET_REDIRECT } }));
      }
      if (endpoint === "/send-verification-email") {
        return auth.handler(
          authRequest(endpoint, { body: { email, callbackURL: SIGN_UP_CALLBACK } }),
        );
      }
      return auth.handler(
        authRequest(endpoint, {
          cookie,
          body: { newEmail: email, callbackURL: CHANGE_EMAIL_CALLBACK },
        }),
      );
    };
    const endpoints = [
      "/sign-up/email",
      "/request-password-reset",
      "/send-verification-email",
      "/change-email",
    ];
    const malformedAnswers: { endpoint: string; email: string; status: number; code: unknown }[] =
      [];

    for (const email of MALFORMED) {
      for (const endpoint of endpoints) {
        const response = await send(endpoint, email);
        malformedAnswers.push({
          endpoint,
          email,
          status: response.status,
          code: await codeOf(response),
        });
      }
    }
    const usersAfterMalformed = await userCount(database);
    const mailsAfterMalformed = mails.length;
    const wellFormed: number[] = [];
    for (const endpoint of endpoints) wellFormed.push((await send(endpoint, ANNA)).status);

    expect(malformedAnswers).toEqual(
      MALFORMED.flatMap((email) =>
        endpoints.map((endpoint) => ({ endpoint, email, status: 400, code: "VALIDATION_ERROR" })),
      ),
    );
    expect(usersAfterMalformed).toBe(1);
    expect(mailsAfterMalformed).toBe(0);
    expect(wellFormed).toEqual([200, 200, 200, 200]);
  });
});
