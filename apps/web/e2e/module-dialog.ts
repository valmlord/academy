import { expect, type Locator, type Page } from "@playwright/test";
import { lessonPath } from "../lib/routes";
import { waitForHydration } from "./fixtures";

// The module dialog of "Программа обучения" on the course page (reference-structure.md A764-4), shared by the specs
// that open a lesson from there. The dialog is a portal, so it is found by its role, not under main.

/** The button of a module; its id is where `#<moduleId>` leads. */
export function moduleButton(page: Page, moduleId: string): Locator {
  return page.locator(`main button[id="${moduleId}-heading"]`);
}

/** Presses the module's button once it is hydrated and returns the open dialog. */
export async function openModuleDialog(page: Page, moduleId: string): Promise<Locator> {
  const button = moduleButton(page, moduleId);
  await waitForHydration(button, `the button of module ${moduleId} hydrated`);
  await button.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog, `the dialog of module ${moduleId}`).toBeVisible();
  return dialog;
}

/** The link of a lesson's title in the dialog, to the bare lesson URL. */
export function dialogLessonLink(dialog: Locator, courseId: string, lessonId: string): Locator {
  return dialog.locator(`a[href="${lessonPath(courseId, lessonId)}"]`);
}
