// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { postAuth } from "./auth-form";

function answering(status: number, body: string | null = null) {
  return vi.fn<typeof fetch>(async () => new Response(body, { status }));
}

describe("postAuth", () => {
  it("posts the body as JSON to the Better Auth path", async () => {
    const fetchImpl = answering(200);

    await postAuth(fetchImpl, "/sign-up/email", { email: "anna@example.com" });

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/auth/sign-up/email");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "content-type": "application/json" });
    expect(init?.body).toBe('{"email":"anna@example.com"}');
  });

  it("reads 200 as ok", async () => {
    const answer = await postAuth(answering(200), "/x", {});

    expect(answer).toEqual({ kind: "ok" });
  });

  it("reads 429 as too-many", async () => {
    const answer = await postAuth(answering(429, '{"message":"Too many requests"}'), "/x", {});

    expect(answer).toEqual({ kind: "too-many" });
  });

  it.each([400, 401, 403, 404, 422])("reads %i as refused with the body's code", async (status) => {
    const answer = await postAuth(
      answering(status, '{"code":"SOME_CODE","message":"m"}'),
      "/x",
      {},
    );

    expect(answer).toEqual({ kind: "refused", status, code: "SOME_CODE" });
  });

  it.each([
    { what: "a non-JSON body", body: "<html>Bad Request</html>" },
    { what: "a body without a code", body: '{"message":"No fields to update"}' },
    { what: "a code that is not a string", body: '{"code":7}' },
    { what: "no body", body: null },
  ])("reads a 400 with $what as refused with code null", async ({ body }) => {
    const answer = await postAuth(answering(400, body), "/x", {});

    expect(answer).toEqual({ kind: "refused", status: 400, code: null });
  });

  it.each([500, 503])("reads %i as unreachable", async (status) => {
    const answer = await postAuth(answering(status, '{"code":"USER_FILES_NOT_REMOVED"}'), "/x", {});

    expect(answer).toEqual({ kind: "unreachable" });
  });

  it("reads a thrown fetch as unreachable", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Promise.reject(new TypeError("offline")));

    const answer = await postAuth(fetchImpl, "/x", {});

    expect(answer).toEqual({ kind: "unreachable" });
  });
});
