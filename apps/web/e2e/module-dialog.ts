import { expect, type Locator, type Page } from "@playwright/test";
import { moduleNavigationLabel } from "../lib/copy";
import { lessonPath, lessonStepPath } from "../lib/routes";
import { waitForHydration } from "./fixtures";

// The module dialog of the course page, of the dashboard and of a step page's rail (reference-structure.md A764-4), shared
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

/** The module row of a step page's rail; of its two copies only the drawn one is in the accessibility tree. */
export function railModuleRow(page: Page): Locator {
  return page.getByRole("button", { name: new RegExp(`^${moduleNavigationLabel}`) });
}

/** Presses the module row once it is hydrated and returns the open dialog. */
export function openRailModuleDialog(page: Page): Promise<Locator> {
  return openDialogFrom(page, railModuleRow(page), "the rail's module row");
}

/** The link of a lesson's title in the dialog, to the bare lesson URL. */
export function dialogLessonLink(dialog: Locator, courseId: string, lessonId: string): Locator {
  return dialog.locator(`a[href="${lessonPath(courseId, lessonId)}"]`);
}

/** The dot of a lesson's quiz or practice in the dialog. */
export function dialogStepLink(
  dialog: Locator,
  courseId: string,
  lessonId: string,
  step: "quiz" | "practice",
): Locator {
  return dialog.locator(`a[href="${lessonStepPath(courseId, lessonId, step)}"]`);
}
