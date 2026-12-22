// ADR-0008 item 9 as amended by #359: the dashboard page's read hold. It reads the cookie only when
// ACADEMY_E2E_READ_HOLD is on. No server-only marker: it reads no session and creates no auth instance (item 8's rule
// for the marker), and the page's unit tests import it through the page.
import { cookies } from "next/headers";
import { READ_HOLD_COOKIE, readHoldMs } from "./e2e-read-hold";

export async function holdDashboardReadForE2e(): Promise<void> {
  const ms = await readHoldMs(
    {
      ACADEMY_E2E_READ_HOLD: process.env.ACADEMY_E2E_READ_HOLD,
      ACADEMY_PUBLIC_ORIGIN: process.env.ACADEMY_PUBLIC_ORIGIN,
    },
    async () => (await cookies()).get(READ_HOLD_COOKIE)?.value,
  );
  if (ms <= 0) return;
  // The global setTimeout, not node:timers/promises: the unit tests fake the global timer to step through a hold.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}
