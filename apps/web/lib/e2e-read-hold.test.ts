// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { checkReadHoldEnv, InvalidReadHoldConfigError, readHoldMs } from "./e2e-read-hold";

const ORIGIN = "https://academy.example";

function thrownBy(check: () => unknown): unknown {
  try {
    check();
  } catch (error: unknown) {
    return error;
  }
  return undefined;
}

describe("checkReadHoldEnv", () => {
  it.each([
    { hold: undefined, origin: undefined },
    { hold: undefined, origin: ORIGIN },
    { hold: "", origin: undefined },
    { hold: "", origin: ORIGIN },
  ])(
    "is off when ACADEMY_E2E_READ_HOLD is unset or empty, with or without a public origin (switch $hold, origin $origin)",
    ({ hold, origin }) => {
      const on = checkReadHoldEnv({ ACADEMY_E2E_READ_HOLD: hold, ACADEMY_PUBLIC_ORIGIN: origin });

      expect(on).toBe(false);
    },
  );

  it.each([undefined, ""])("is on for 1 with the public origin unset or empty (%s)", (origin) => {
    const on = checkReadHoldEnv({ ACADEMY_E2E_READ_HOLD: "1", ACADEMY_PUBLIC_ORIGIN: origin });

    expect(on).toBe(true);
  });

  it.each(["0", "true", " 1", "1 ", "01", "canary-hold-u"])(
    "refuses a non-empty value other than 1, naming the rule and not the value (%j)",
    (hold) => {
      const error = thrownBy(() =>
        checkReadHoldEnv({ ACADEMY_E2E_READ_HOLD: hold, ACADEMY_PUBLIC_ORIGIN: undefined }),
      );

      expect(error).toBeInstanceOf(InvalidReadHoldConfigError);
      if (!(error instanceof InvalidReadHoldConfigError)) return;
      expect(error.rule).toBe("value");
      expect(error.name).toBe("InvalidReadHoldConfigError");
      expect(error.message).toBe("ACADEMY_E2E_READ_HOLD is refused: value");
    },
  );

  it("refuses 1 next to a public origin, naming the rule and not the origin", () => {
    const error = thrownBy(() =>
      checkReadHoldEnv({ ACADEMY_E2E_READ_HOLD: "1", ACADEMY_PUBLIC_ORIGIN: ORIGIN }),
    );

    expect(error).toBeInstanceOf(InvalidReadHoldConfigError);
    if (!(error instanceof InvalidReadHoldConfigError)) return;
    expect(error.rule).toBe("public-origin");
    expect(error.message).toBe("ACADEMY_E2E_READ_HOLD is refused: public-origin");
  });
});

describe("readHoldMs", () => {
  it("holds nothing and never reads the cookie when off", async () => {
    const readCookie = vi.fn(async (): Promise<string | undefined> => "3000");

    const ms = await readHoldMs(
      { ACADEMY_E2E_READ_HOLD: undefined, ACADEMY_PUBLIC_ORIGIN: undefined },
      readCookie,
    );

    expect(ms).toBe(0);
    expect(readCookie).not.toHaveBeenCalled();
  });

  it.each([
    ["1", 1],
    ["3000", 3000],
    ["5000", 5000],
  ])("holds the cookie's milliseconds from 1 to 5000 (%j)", async (cookie, expected) => {
    const ms = await readHoldMs(
      { ACADEMY_E2E_READ_HOLD: "1", ACADEMY_PUBLIC_ORIGIN: undefined },
      async () => cookie,
    );

    expect(ms).toBe(expected);
  });

  it.each([
    undefined,
    "",
    "0",
    "05000",
    "5001",
    "9999",
    "10000",
    "1e3",
    " 3000",
    "3000 ",
    "3000ms",
    "-1",
    "+1",
    "3000.5",
    "0x10",
  ])(
    "holds nothing for a cookie value outside 1 to 5000 or not plain decimal digits (%j)",
    async (cookie) => {
      const ms = await readHoldMs(
        { ACADEMY_E2E_READ_HOLD: "1", ACADEMY_PUBLIC_ORIGIN: undefined },
        async () => cookie,
      );

      expect(ms).toBe(0);
    },
  );

  it("rejects instead of holding when the switch is 1 next to a public origin", async () => {
    const readCookie = vi.fn(async (): Promise<string | undefined> => "3000");

    const result = readHoldMs(
      { ACADEMY_E2E_READ_HOLD: "1", ACADEMY_PUBLIC_ORIGIN: ORIGIN },
      readCookie,
    );

    await expect(result).rejects.toBeInstanceOf(InvalidReadHoldConfigError);
    await expect(result).rejects.toMatchObject({ rule: "public-origin" });
    expect(readCookie).not.toHaveBeenCalled();
  });
});
