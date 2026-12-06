// ADR-0008 item 9 as amended by #359: the e2e read hold's cookie, cap and startup line, and the checks web runs on
// its switch at startup and per request. No imports and erasable syntax only, so lib/startup.ts, vitest and an e2e
// spec (through Playwright's own transform) can all import it.

export const READ_HOLD_COOKIE = "academy-e2e-read-hold";

// The longest hold a request may ask for. AC68 (design/pages/dashboard/acceptance.md) holds the dashboard read 3 s;
// the rest leaves room for a spec that keeps the loading state through a key press or a full-page screenshot. A
// larger value holds nothing rather than being clamped, so such a spec fails instead of silently waiting less.
export const READ_HOLD_MAX_MS = 5_000;

export const READ_HOLD_ON_LINE = "web: e2e read hold on (ACADEMY_E2E_READ_HOLD, test stacks only)";

export interface ReadHoldEnv {
  ACADEMY_E2E_READ_HOLD?: string | undefined;
  ACADEMY_PUBLIC_ORIGIN?: string | undefined;
}

export type ReadHoldRule = "value" | "public-origin";

/** Names the rule, never the switch's or the origin's value. */
export class InvalidReadHoldConfigError extends Error {
  readonly rule: ReadHoldRule;

  constructor(rule: ReadHoldRule) {
    super(`ACADEMY_E2E_READ_HOLD is refused: ${rule}`);
    this.name = "InvalidReadHoldConfigError";
    this.rule = rule;
  }
}

/**
 * Unset or empty: off. `1` with ACADEMY_PUBLIC_ORIGIN unset or empty: on. `1` next to a non-empty origin throws rule
 * `public-origin`, because every deploy behind the TLS proxy must set a public origin and the test stacks of CI and
 * isolated-stack.sh set none; any other switch value throws rule `value`. The origin itself is validated by
 * readPublicOrigin, which startup runs first.
 */
export function checkReadHoldEnv(env: ReadHoldEnv): boolean {
  const value = env.ACADEMY_E2E_READ_HOLD;
  if (value === undefined || value === "") return false;
  if (value !== "1") throw new InvalidReadHoldConfigError("value");
  const origin = env.ACADEMY_PUBLIC_ORIGIN;
  if (origin !== undefined && origin !== "") throw new InvalidReadHoldConfigError("public-origin");
  return true;
}

const HOLD_MS_FORM = /^[1-9][0-9]{0,3}$/;

/**
 * The milliseconds this request holds the dashboard's course read. Off, it returns 0 without calling readCookie. On,
 * the cookie counts only as 1 to READ_HOLD_MAX_MS in plain decimal digits with no leading zero; any other value, or
 * none, is 0 and never an error, so a malformed cookie cannot fail a render or reach a log. A refused switch
 * throws, so a process that skipped the startup check fails the render instead of holding.
 */
export async function readHoldMs(
  env: ReadHoldEnv,
  readCookie: () => Promise<string | undefined>,
): Promise<number> {
  if (!checkReadHoldEnv(env)) return 0;
  const value = await readCookie();
  if (value === undefined || !HOLD_MS_FORM.test(value)) return 0;
  const ms = Number(value);
  return ms <= READ_HOLD_MAX_MS ? ms : 0;
}
