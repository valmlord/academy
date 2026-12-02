import { expect, it, vi } from "vitest";
import { requireSession } from "@/lib/session";
import DashboardLayout from "./layout";

vi.mock("@/lib/session", () => ({ requireSession: vi.fn() }));

class SignInRedirectStub extends Error {}

it("asks for the session with return path / and renders nothing of the dashboard when it redirects (#270 D1)", async () => {
  vi.mocked(requireSession).mockRejectedValueOnce(new SignInRedirectStub());

  const rendering = DashboardLayout({ children: <p>dashboard</p>, params: Promise.resolve({}) });

  await expect(rendering).rejects.toBeInstanceOf(SignInRedirectStub);
  expect(requireSession).toHaveBeenCalledWith("/");
});
