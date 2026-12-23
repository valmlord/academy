// @vitest-environment node
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { type APIRequestContext, request } from "@playwright/test";
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
import { type CheckStateRoute, forwardCheckStateRead } from "../e2e/check-run-page";
import { firstLineOf, RequestFailedError } from "../e2e/request-error";

// #708: a failed Playwright API call's error prints the session cookie in its call log after line 1. The fixture is a
// real error: a request carrying a random cookie to a closed port. Every value checked for absence is random, so no
// assertion can pass on a string written here.

// Port 1 refuses on a runner; the timeout keeps the test bounded if it silently drops instead.
const REFUSED_URL = "http://127.0.0.1:1/x";
const REQUEST_TIMEOUT_MS = 5_000;

let context: APIRequestContext;
let cookieValue: string;
let tokenQuery: string;
let tokenHash: string;
let raw: unknown;

beforeAll(async () => {
  cookieValue = randomUUID();
  tokenQuery = randomUUID();
  tokenHash = randomUUID();
  context = await request.newContext({
    extraHTTPHeaders: { cookie: `better-auth.session_token=${cookieValue}` },
  });
  raw = await context.get(REFUSED_URL, { timeout: REQUEST_TIMEOUT_MS }).then(
    () => undefined,
    (error: unknown) => error,
  );
});

afterAll(async () => {
  await context.dispose();
});

describe("request errors without the call log", () => {
  it("the real playwright error carries the cookie after line one", () => {
    const text = String(raw);

    const lineOne = text.split("\n")[0];

    expect(text).toContain(cookieValue);
    expect(text).toContain("Call log");
    expect(lineOne).not.toContain(cookieValue);
  });

  it("firstLineOf drops the call log with the session cookie", () => {
    const line = firstLineOf(raw);

    expect(line).not.toContain(cookieValue);
    expect(line).not.toMatch(/cookie/i);
    expect(line).not.toContain("Call log");
  });

  it("RequestFailedError names method and path and carries no header", () => {
    const url = `${REFUSED_URL}?token=${tokenQuery}#${tokenHash}`;

    const error = new RequestFailedError({ method: "GET", url, failure: "failed" }, raw);

    expect(error.message.startsWith("GET /x ")).toBe(true);
    for (const text of [error.message, String(error)]) {
      expect(text).not.toContain(cookieValue);
      expect(text).not.toMatch(/cookie/i);
      expect(text).not.toContain("Call log");
      expect(text).not.toContain(tokenQuery);
      expect(text).not.toContain(tokenHash);
    }
    // No word check here: frame paths hold the worktree path, which may contain "cookie".
    for (const text of [error.stack ?? "", inspect(error)]) {
      expect(text).not.toContain(cookieValue);
      expect(text).not.toContain("Call log");
    }
    expect(error.cause).toBeUndefined();
    expect(Object.hasOwn(error, "log")).toBe(false);
  });

  it("forwardCheckStateRead rethrows a failed fetch without the cookie", async () => {
    const reads = { count: 0 };
    const route: CheckStateRoute = {
      request: () => ({
        headers: () => ({ "next-action": randomUUID() }),
        method: () => "POST",
        url: () => "http://127.0.0.1/c/l?x=1",
      }),
      fetch: async () => {
        throw raw;
      },
      fulfill: async () => undefined,
      fallback: async () => undefined,
    };

    const thrown = await forwardCheckStateRead(route, reads).then(
      () => undefined,
      (error: unknown) => error,
    );

    // The text is checked before the type, so a raw rethrow fails here on the cookie.
    expect(String(thrown)).not.toContain(cookieValue);
    expect(String(thrown)).not.toContain("Call log");
    assert(thrown instanceof Error, "forwardCheckStateRead rethrew no Error");
    for (const text of [thrown.message, thrown.stack ?? ""]) {
      expect(text).not.toContain(cookieValue);
      expect(text).not.toContain("Call log");
    }
    expect(thrown).toBeInstanceOf(RequestFailedError);
    expect(reads.count).toBe(0);
  });
});
