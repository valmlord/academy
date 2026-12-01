import { expect, type Locator, type Page } from "@playwright/test";

// The dashboard's status container (ES6, AN1 in design/flows/ia.md) as the e2e specs read it. A module, not part of
// a spec: a spec that imports another spec runs that spec's tests too.

const STATUS_ID = "dashboard-status";

/**
 * AC73: the container is main's only live region, right after the h1, and empty on a fresh load. `sr-only` makes it
 * absolutely positioned, so it is no flex item and adds no gap.
 */
export async function expectEmptyDashboardStatus(main: Locator): Promise<void> {
  const live = main.locator("[aria-live]");
  await expect(live).toHaveCount(1);
  await expect(live).toHaveAttribute("id", STATUS_ID);
  await expect(main.locator(`h1 + #${STATUS_ID}`)).toHaveCount(1);
  const status = main.locator(`#${STATUS_ID}`);
  await expect(status).toHaveAttribute("role", "status");
  await expect(status).toHaveAttribute("aria-live", "polite");
  await expect(status).toBeEmpty();
  await expect(status).toHaveCSS("position", "absolute");
}

export function dashboardStatus(page: Page): Locator {
  return page.locator(`#${STATUS_ID}`);
}
