import { expect, type Locator, type Page } from "@playwright/test";
import { lessonPath } from "../lib/routes";
import { waitForHydration } from "./fixtures";

// The module dialog of "Программа обучения" on the course page and the dashboard (reference-structure.md A764-4), shared
// by the specs that open it. The dialog is a portal, so it is found by its role, not under main.

/** The button of a module on the course page; its id is where `#<moduleId>` leads. */
export function moduleButton(page: Page, moduleId: string): Locator {
  return page.locator(`main button[id="${moduleId}-heading"]`);
}

/** Presses a module's button once it is hydrated and returns the open dialog. */
export async function openDialogFrom(page: Page, button: Locator, what: string): Promise<Locator> {
  await waitForHydration(button, `the button of ${what} hydrated`);
  await button.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog, `the dialog of ${what}`).toBeVisible();
  return dialog;
}

/** Opens the dialog of a module on the course page. */
export function openModuleDialog(page: Page, moduleId: string): Promise<Locator> {
  return openDialogFrom(page, moduleButton(page, moduleId), `module ${moduleId}`);
}

/** The link of a lesson's title in the dialog, to the bare lesson URL. */
export function dialogLessonLink(dialog: Locator, courseId: string, lessonId: string): Locator {
  return dialog.locator(`a[href="${lessonPath(courseId, lessonId)}"]`);
}
