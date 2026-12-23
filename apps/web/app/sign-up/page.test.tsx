import { render, screen } from "@testing-library/react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signUpLabel } from "@/lib/copy";
import { SIGN_IN_PATH } from "@/lib/next-path";
import SignUpPage from "./page";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
// The real redirect, spied on: it throws the error Next turns into the response, as the page sees it at runtime.
vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return { ...actual, redirect: vi.fn(actual.redirect) };
});

const PUBLIC_ORIGIN = "https://academy.example";

// What redirect() throws (next/dist/client/components/redirect.js getRedirectError): Next answers a document
// request with its status and `Location`.
const REDIRECT_DIGEST = /^NEXT_REDIRECT;(?:replace|push);(.+);(\d{3});$/;

async function thrownBy(act: () => Promise<unknown>): Promise<unknown> {
  try {
    await act();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** The `Location` of the redirect the page throws; fails the test on anything else. */
async function redirectLocationOf(act: () => Promise<unknown>): Promise<string> {
  const error = await thrownBy(act);
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
  const match = REDIRECT_DIGEST.exec(digest);
  if (match === null) throw new Error(`the page threw no redirect: ${String(error)}`);
  return match[1] ?? "";
}

describe("sign-up page (U-signup-page, #574)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("redirects to sign-in on a deploy with a public origin", async () => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", PUBLIC_ORIGIN);

    const location = await redirectLocationOf(() => SignUpPage());

    expect(location).toBe(SIGN_IN_PATH);
  });

  it.each([
    { state: "unset", value: undefined },
    { state: "empty", value: "" },
  ])("renders the sign-up form when the public origin is $state", async ({ value }) => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", value);

    render(await SignUpPage());

    expect(screen.getByRole("button", { name: signUpLabel })).toBeInTheDocument();
    expect(redirect).not.toHaveBeenCalled();
  });

  // With the origin unset, as next build runs: a page that skipped connection() on the open path would render here
  // and be prerendered into a static form at build.
  it("awaits connection() before it renders the open page", async () => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", undefined);
    const marker = new Error("connection marker");
    vi.mocked(connection).mockRejectedValueOnce(marker);

    const rendered = SignUpPage();

    await expect(rendered).rejects.toBe(marker);
    expect(redirect).not.toHaveBeenCalled();
  });
});
