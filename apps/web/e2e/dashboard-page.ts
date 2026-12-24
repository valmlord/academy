import type { Locator, Page } from "@playwright/test";
import {
  moduleInProgressMark,
  moduleNotStartedMark,
  modulePassedMark,
  projectPrefix,
} from "../lib/copy";
import { escapeRegExp } from "./running-status";

// The dashboard's locators, shared by the specs that go through it.

/** Card 1, or the end card in its place; either is named by its own heading, so it is found by the heading's id. */
export function cardSection(page: Page): Locator {
  return page.locator('main section[aria-labelledby="next-lesson-heading"]');
}

/** The section's one link. */
export function cardLink(page: Page): Locator {
  return cardSection(page).getByRole("link");
}

/** A module's button in the list of its course, whatever progress its name says. */
export function dashboardModuleButton(
  page: Page,
  courseTitle: string,
  moduleTitle: string,
): Locator {
  const marks = [moduleNotStartedMark, moduleInProgressMark, modulePassedMark].map(escapeRegExp);
  return page
    .getByRole("main")
    .getByRole("list", { name: courseTitle, exact: true })
    .getByRole("button", {
      name: new RegExp(
        `^(?:${escapeRegExp(projectPrefix)})?${escapeRegExp(moduleTitle)}(?:${marks.join("|")})?$`,
      ),
    });
}
