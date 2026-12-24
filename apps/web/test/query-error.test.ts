// @vitest-environment node
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { createDb, type DbHandle, sessions } from "@academy/db";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
import { QueryFailedError } from "../e2e/query-error";

// #715: a failed Drizzle query prints its params after line 1 of its message, in its stack and in
// its `params` property. The fixture is a real DrizzleQueryError: environment-actions.spec.ts's
// session row delete with a random token, against a closed port. The token is made in this run,
// so no assertion can pass on a string written here.

// Port 1 refuses on a runner; the bound keeps the hook under vitest's 10 s hook timeout if the
// connection silently drops instead.
const CLOSED_PORT_URL = "postgres://e2e@127.0.0.1:1/e2e";
const CONNECT_TIMEOUT_MS = 5_000;

let token: string;
let handle: DbHandle;
let raw: unknown;

beforeAll(async () => {
  token = randomUUID();
  handle = createDb(CLOSED_PORT_URL, { connectionTimeoutMs: CONNECT_TIMEOUT_MS });
  raw = await handle.db
    .delete(sessions)
    .where(eq(sessions.token, token))
    .returning({ id: sessions.id })
    .then(
      () => undefined,
      (error: unknown) => error,
    );
});

afterAll(async () => {
  await handle.close();
});

describe("query errors without the params", () => {
  it("the real drizzle error carries the token after line one", () => {
    assert(raw instanceof DrizzleQueryError, "the delete did not reject with a DrizzleQueryError");

    const lineOne = String(raw).split("\n")[0];

    expect(String(raw)).toContain(token);
    expect(raw.stack).toContain(token);
    expect(lineOne).not.toContain(token);
    expect(lineOne).toContain("$1");
    expect(raw.cause).toBeDefined();
  });

  it("QueryFailedError keeps line one and drops the params, the stack copy and the cause", () => {
    const error = new QueryFailedError("the session row delete", raw);

    for (const text of [
      error.message,
      String(error),
      error.stack ?? "",
      inspect(error, { depth: null }),
      JSON.stringify(error),
    ]) {
      expect(text).not.toContain(token);
      expect(text).not.toContain("params:");
    }
    expect(error.message.startsWith("the session row delete threw: ")).toBe(true);
    expect(error.message).toContain("Failed query");
    expect(error.message).toMatch(/ \(cause code: [A-Z0-9_]+\)$/);
    expect(error.cause).toBeUndefined();
    expect(Object.hasOwn(error, "params")).toBe(false);
    expect(Object.hasOwn(error, "query")).toBe(false);
  });
});
