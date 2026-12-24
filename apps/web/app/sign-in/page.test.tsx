import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accountDeletedNotice, forgotPasswordLabel, signUpLabel } from "@/lib/copy";
import { RESET_PASSWORD_PATH, SIGN_UP_PATH } from "@/lib/next-path";
import SignInPage from "./page";

vi.mock("@/lib/session", () => ({ getSession: vi.fn(async () => null) }));

const PUBLIC_ORIGIN = "https://academy.example";

async function renderPage(query: Record<string, string> = {}): Promise<void> {
  render(await SignInPage({ params: Promise.resolve({}), searchParams: Promise.resolve(query) }));
}

/** The Card's Tab stops: with no positive or zero tabindex in it, DOM order is Tab order. */
function cardTabStops(): Element[] {
  const card = document.querySelector('[data-slot="card"]');
  if (card === null) throw new Error("the sign-in page rendered no card");
  expect(card.querySelector('[tabindex]:not([tabindex="-1"])')).toBeNull();
  return [...card.querySelectorAll("a[href], button, input")];
}

function expectNoSignUpLink(): void {
  expect(screen.queryByRole("link", { name: signUpLabel })).toBeNull();
  expect(document.querySelector(`a[href="${SIGN_UP_PATH}"]`)).toBeNull();
}

describe("sign-in page's sign-up link (AC13, AC16, #805)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shows no sign-up link on a deploy with a public origin", async () => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", PUBLIC_ORIGIN);

    await renderPage();

    expectNoSignUpLink();
    const lastStop = cardTabStops().at(-1);
    expect(lastStop).toHaveTextContent(forgotPasswordLabel);
    expect(lastStop).toHaveAttribute("href", RESET_PASSWORD_PATH);
  });

  it("keeps the account-deleted notice without a sign-up link", async () => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", PUBLIC_ORIGIN);

    await renderPage({ deleted: "1" });

    expect(screen.getByText(accountDeletedNotice)).toBeInTheDocument();
    expectNoSignUpLink();
  });

  it.each([
    { state: "unset", value: undefined },
    { state: "empty", value: "" },
  ])("shows the sign-up link last when the public origin is $state", async ({ value }) => {
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", value);

    await renderPage();

    const lastStop = cardTabStops().at(-1);
    expect(lastStop).toHaveTextContent(signUpLabel);
    expect(lastStop).toHaveAttribute("href", SIGN_UP_PATH);
    expect(screen.getByRole("link", { name: forgotPasswordLabel })).toBeInTheDocument();
  });
});
