import { expect, type Locator, type Page } from "@playwright/test";
import { stepLinkLabels, stepTitle } from "../lib/copy";
import { waitForHydration } from "./fixtures";

// The theory dialog of the quiz and practice steps (reference-structure.md A764-5), shared by the specs that open it.

/** Presses the rail's theory row once it is hydrated and returns the open dialog. */
export async function openTheoryDialog(page: Page, lessonTitle: string): Promise<Locator> {
  // Of the two copies only the drawn one is in the accessibility tree.
  const row = page.getByRole("button", { name: new RegExp(`^${stepLinkLabels.theory}`) });
  await waitForHydration(row, "the rail's theory row hydrated");
  await row.click();
  const dialog = page.getByRole("dialog", { name: stepTitle("theory", lessonTitle), exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}
