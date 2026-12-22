// @vitest-environment node
import { cookies } from "next/headers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InvalidReadHoldConfigError, READ_HOLD_COOKIE } from "./e2e-read-hold";
import { holdDashboardReadForE2e } from "./e2e-read-hold-request";

// The cookies a request carries; the fake cookie store reads from it.
const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
  })),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  jar.clear();
  vi.mocked(cookies).mockClear();
});

describe("holdDashboardReadForE2e", () => {
  it("holds the render for the cookie's milliseconds with the switch on", async () => {
    vi.stubEnv("ACADEMY_E2E_READ_HOLD", "1");
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", undefined);
    jar.set(READ_HOLD_COOKIE, "3000");
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    let settled = false;

    const hold = holdDashboardReadForE2e().then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    const settledBefore = settled;
    await vi.advanceTimersByTimeAsync(1);
    const settledAfter = settled;
    await hold;

    expect(settledBefore).toBe(false);
    expect(settledAfter).toBe(true);
  });

  it("rejects instead of holding when the switch is on next to a public origin", async () => {
    vi.stubEnv("ACADEMY_E2E_READ_HOLD", "1");
    vi.stubEnv("ACADEMY_PUBLIC_ORIGIN", "https://academy.example");

    const hold = holdDashboardReadForE2e();

    await expect(hold).rejects.toBeInstanceOf(InvalidReadHoldConfigError);
    expect(cookies).not.toHaveBeenCalled();
  });
});
