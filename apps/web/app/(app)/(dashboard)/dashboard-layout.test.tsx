import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { requireSession } from "@/lib/session";
import type { SessionData } from "@/lib/session-reader";
import DashboardLayout from "./layout";

vi.mock("@/lib/session", () => ({ requireSession: vi.fn() }));

class SignInRedirectStub extends Error {}

const SESSION: SessionData = {
  user: { id: "user-1", email: "learner@example.com", name: "Learner" },
  session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
};

it("asks for the session with return path / and renders nothing of the dashboard when it redirects (#270 D1)", async () => {
  vi.mocked(requireSession).mockRejectedValueOnce(new SignInRedirectStub());

  const rendering = DashboardLayout({ children: <p>dashboard</p>, params: Promise.resolve({}) });

  await expect(rendering).rejects.toBeInstanceOf(SignInRedirectStub);
  expect(requireSession).toHaveBeenCalledWith("/");
});

it("renders the dashboard's main around its children once the session is there (AC66, #309)", async () => {
  vi.mocked(requireSession).mockResolvedValueOnce(SESSION);

  render(await DashboardLayout({ children: <p>dashboard</p>, params: Promise.resolve({}) }));

  const main = screen.getByRole("main");
  expect(main.id).toBe("main");
  expect(main).toHaveAttribute("tabindex", "-1");
  expect(main).toHaveAttribute("data-region");
  expect(main).toHaveTextContent("dashboard");
});
