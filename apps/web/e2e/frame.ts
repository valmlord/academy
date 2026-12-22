import { expect, type Locator, type Page } from "@playwright/test";
import { menuLabel } from "../lib/copy";

// The signed-in frame (frame-and-steps.md A525-8): the sidebar of a frame page, the header's menu button and the
// dialog it opens. Shared by the frame specs and by every spec that moves between pages through them.

/** The sidebar nav of a frame page; the Sheet's nav of the same name lives in a dialog, outside `[data-frame]`. */
export function sidebar(page: Page): Locator {
  return page.locator("[data-frame]").getByRole("navigation", { name: menuLabel, exact: true });
}

export function sidebarLink(page: Page, name: string): Locator {
  return sidebar(page).getByRole("link", { name, exact: true });
}

export function menuButton(page: Page): Locator {
  return page.getByRole("banner").getByRole("button", { name: menuLabel, exact: true });
}

export function menuDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: menuLabel, exact: true });
}

/** The document is no wider than the viewport: nothing scrolls sideways (WCAG 1.4.10). */
export async function expectNoHorizontalScroll(page: Page, what: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `horizontal scroll: ${what}`).toBeLessThanOrEqual(0);
}
