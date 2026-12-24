import { expect, type Locator, type Page } from "@playwright/test";
import { moduleNavigationLabel } from "../lib/copy";
import { lessonPath, lessonStepPath } from "../lib/routes";
import { waitForHydration } from "./fixtures";

// The module dialog of the course page and of a step page's rail (reference-structure.md A764-4), shared by the specs
// that open a lesson or read a lesson's dots from there. The dialog is a portal, so it is found by its role, not under main.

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

/** The module row of a step page's rail; of its two copies only the drawn one is in the accessibility tree. */
export function railModuleRow(page: Page): Locator {
  return page.getByRole("button", { name: new RegExp(`^${moduleNavigationLabel}`) });
}

/** Presses the module row once it is hydrated and returns the open dialog. */
export async function openRailModuleDialog(page: Page): Promise<Locator> {
  const row = railModuleRow(page);
  await waitForHydration(row, "the rail's module row hydrated");
  await row.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog, "the module dialog of the step page").toBeVisible();
  return dialog;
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
