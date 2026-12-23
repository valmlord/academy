// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PATHNAME_HEADER } from "./lib/next-path";
import { proxy } from "./proxy";

const ORIGIN = "http://127.0.0.1:3080";

const LESSON_PATH = "/courses/a/lessons/b";
// Next's client sets this header on a server action call; the proxy needs only its presence.
const SERVER_ACTION = { "next-action": "7f00" };

function call(method: "GET" | "POST", extra: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${LESSON_PATH}`, {
    method,
    headers: { host: "127.0.0.1:3080", ...extra },
  });
}

function request(
  path: string,
  cookie?: string,
  host = "127.0.0.1:3080",
  extra: Record<string, string> = {},
): NextRequest {
  const headers: Record<string, string> = { host, ...extra };
  if (cookie !== undefined) headers.cookie = cookie;
  return new NextRequest(`${ORIGIN}${path}`, { headers });
}

// NextResponse.next({ request: { headers } }) hands each forwarded request header to Next under this prefix.
function forwardedPathname(response: Response): string | null {
  return response.headers.get(`x-middleware-request-${PATHNAME_HEADER}`);
}

// NextResponse.next() marks a pass-through with this header.
function passesThrough(response: Response): boolean {
  return response.headers.get("x-middleware-next") === "1";
}

describe("proxy", () => {
  it("redirects a request without a session cookie to sign-in with its path and query", () => {
    const response = proxy(request("/courses/a/lessons/b?tab=checks"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://127.0.0.1:3080/sign-in?next=%2Fcourses%2Fa%2Flessons%2Fb%3Ftab%3Dchecks",
    );
  });

  it("keeps the host the browser used rather than Next's localhost rewrite", () => {
    const response = proxy(request("/", undefined, "127.0.0.1:3180"));

    expect(response.headers.get("location")).toBe("http://127.0.0.1:3180/sign-in?next=%2F");
  });

  it("falls back to the request URL's origin when Host is not a plain host and port", () => {
    const response = proxy(request("/", undefined, "evil.example/x"));

    expect(new URL(response.headers.get("location") ?? "").host).not.toContain("evil.example");
  });

  it("lets a request with a session cookie through", () => {
    expect(passesThrough(proxy(request("/", "better-auth.session_token=x.y")))).toBe(true);
  });

  it.each(["/sign-in", "/api/auth/get-session"])("lets %s through without a cookie", (path) => {
    expect(passesThrough(proxy(request(path)))).toBe(true);
  });

  it("forwards the request's pathname to the pages", () => {
    const response = proxy(
      request("/courses/a/lessons/b?tab=task", "better-auth.session_token=x.y"),
    );

    expect(forwardedPathname(response)).toBe("/courses/a/lessons/b");
  });

  it("replaces a pathname header the client sent", () => {
    const response = proxy(
      request("/no/such/path", "better-auth.session_token=x.y", undefined, {
        [PATHNAME_HEADER]: "/courses/fixture-course/lessons/x",
      }),
    );

    expect(forwardedPathname(response)).toBe("/no/such/path");
  });
});

describe("proxy and server action calls without a cookie (#457)", () => {
  it("lets a server action call through, so the action's own session check answers it", () => {
    const response = proxy(call("POST", SERVER_ACTION));

    expect(passesThrough(response)).toBe(true);
    expect(forwardedPathname(response)).toBe(LESSON_PATH);
  });

  it("still redirects a page load that carries the server action header", () => {
    const response = proxy(call("GET", SERVER_ACTION));

    expect(response.status).toBe(307);
  });

  it("still redirects a POST without the server action header", () => {
    const response = proxy(call("POST"));

    expect(response.status).toBe(307);
  });
});

describe("proxy with ACADEMY_PUBLIC_ORIGIN (U-proxy-public)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["academy.example", "ACADEMY.example"])(
    "redirects Host %s to sign-in on the public origin",
    (host) => {
      vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", "https://academy.example");

      const response = proxy(request("/", undefined, host));

      expect(response.headers.get("location")).toBe("https://academy.example/sign-in?next=%2F");
    },
  );

  it("keeps a loopback Host's own http redirect when the variable is set", () => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", "https://academy.example");

    const response = proxy(request("/", undefined, "127.0.0.1:3180"));

    expect(response.headers.get("location")).toBe("http://127.0.0.1:3180/sign-in?next=%2F");
  });

  it("keeps the request's own Host and http when the variable is unset", () => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", undefined);

    const response = proxy(request("/", undefined, "academy.example:3080"));

    expect(response.headers.get("location")).toBe("http://academy.example:3080/sign-in?next=%2F");
  });
});
