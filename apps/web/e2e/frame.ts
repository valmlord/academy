import { expect, type Locator, type Page } from "@playwright/test";
import { allCoursesLabel, learningTitle, menuLabel } from "../lib/copy";

// The signed-in frame (reference-structure.md A764-16): the sidebar of a frame page, the header's courses menu, and
// below 64rem its menu button and the dialog it opens. Shared by the frame specs and by every spec that moves between pages through them.

/** The sidebar nav of a frame page. */
export function sidebar(page: Page): Locator {
  return page.locator("[data-frame]").getByRole("navigation", { name: learningTitle, exact: true });
}

export function sidebarLink(page: Page, name: string): Locator {
  return sidebar(page).getByRole("link", { name, exact: true });
}

/** The header's button that opens the courses menu, shown from 64rem. */
export function coursesMenuButton(page: Page): Locator {
  return page.getByRole("banner").getByRole("button", { name: allCoursesLabel, exact: true });
}

/** An item of the open courses menu. */
export function coursesMenuItem(page: Page, name: string): Locator {
  return page
    .getByRole("menu", { name: allCoursesLabel, exact: true })
    .getByRole("menuitem", { name, exact: true });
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
