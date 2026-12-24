// @vitest-environment node
// Chromium is a child process; jsdom is the config default.
import { randomBytes } from "node:crypto";
import { inspect } from "node:util";
import { type Browser, chromium } from "@playwright/test";
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
import { gotoWithToken, NavigationFailedError, withoutToken } from "../e2e/navigation-error";
import { firstLineOf } from "../e2e/request-error";

// #732: the fixture is a real failed `page.goto` from the pinned Chromium to a refused or blocked port, with a random
// token in path and query, so line 1 holds it twice and no assertion can pass on a string written here. The test never
// skips: without a browser `beforeAll` throws and the file fails.

// Port 1 refuses on a runner, and Chromium may block it as unsafe: either way the goto rejects with
// `net::ERR_... at <url>`; case 1 checks the token in the URL on line 1, case 2 the `net::ERR_` code.
const TARGET_ORIGIN = "http://127.0.0.1:1";
// Bounds a port that drops instead.
const GOTO_TIMEOUT_MS = 5_000;
// beforeAll's own timeout: a cold Chromium start on a runner is unmeasured, vitest's default hook timeout is 10 s.
const HOOK_TIMEOUT_MS = 30_000;
const ROUTE = "/api/auth/reset-password/<token>";

let browser: Browser | undefined;
let token: string;
let raw: unknown;
let thrown: unknown;

beforeAll(async () => {
  // 24 characters, inside better-auth's [A-Za-z0-9] alphabet, so never percent-encoded, like the real token.
  token = randomBytes(12).toString("hex");
  const url = `${TARGET_ORIGIN}/api/auth/reset-password/${token}?token=${token}`;
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(GOTO_TIMEOUT_MS);
  raw = await page.goto(url).then(
    () => undefined,
    (error: unknown) => error,
  );
  thrown = await gotoWithToken(page, { url, route: ROUTE, token }).then(
    () => undefined,
    (error: unknown) => error,
  );
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await browser?.close();
});

describe("navigation errors without the token", () => {
  it("a goto to the target port names the url with the token on line one and in its call log", () => {
    assert(raw instanceof Error, "page.goto to the target port did not reject with an Error");

    const lineOne = firstLineOf(raw);
    const afterLineOne = String(raw).slice(lineOne.length);

    expect(lineOne.split(token).length - 1).toBe(2);
    expect(String(raw)).toContain("Call log");
    expect(afterLineOne).toContain(token);
    expect(Object.hasOwn(raw, "log")).toBe(true);
  });

  it("gotoWithToken throws a NavigationFailedError that names the route and holds no token", () => {
    // The text is checked before the type, so a raw rethrow fails here on the token.
    expect(String(thrown)).not.toContain(token);
    assert(thrown instanceof NavigationFailedError, "gotoWithToken threw no NavigationFailedError");

    const texts = [
      thrown.message,
      thrown.stack ?? "",
      inspect(thrown, { depth: null }),
      JSON.stringify(thrown),
    ];

    for (const text of texts) {
      expect(text).not.toContain(token);
    }
    expect(thrown.message.startsWith("goto /api/auth/reset-password/<token> failed: ")).toBe(true);
    expect(thrown.message).toContain("net::ERR_");
    expect(thrown.cause).toBeUndefined();
    expect(Object.keys(thrown)).toEqual(["name"]);
  });

  it("withoutToken replaces every occurrence of the token", () => {
    const text = `?token=${token}&again=${token}`;

    const masked = withoutToken(text, token);

    expect(masked).not.toContain(token);
    expect(masked).toBe("?token=<token>&again=<token>");
  });
});
