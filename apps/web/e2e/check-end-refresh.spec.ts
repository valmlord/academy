import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  lessonInProgressLabel,
  moduleNavigationLabel,
  quizPassedMark,
  railLessonStatusText,
  stepLinkLabels,
} from "../lib/copy";
import { visibleLessonsOf } from "../lib/course/view";
import { hasStep } from "../lib/lesson-steps/steps";
import { lessonPath, lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  ACTION_TIMEOUT_MS,
  CHECK_RUN_TIMEOUT_MS,
  FAILED_RUN_TEXT,
  runButton,
  statusLine,
  waitUntilRunnable,
} from "./check-run-page";
import { type RepoLesson, repoCatalog, repoCourse, repoLessons } from "./course";
import { cardLink, cardSection, dashboardModuleButton } from "./dashboard-page";
import { createConfirmedUser, useOwnBucket, waitForHydration } from "./fixtures";
import { coursesMenuButton, coursesMenuItem } from "./frame";
import { dialogLessonLink, openDialogFrom, openModuleDialog } from "./module-dialog";
import { passQuiz } from "./quiz-pass";
import { escapeRegExp } from "./running-status";
import { terminalLessons, trackAttaches, waitForAttach } from "./terminal-page";

// E-nv3-check-end (#735, NV3): a check run's end renders the practice page again from the server, so the rail and
// every later Back to a page visited before the run read the server instead of the copy Next kept. A real pass needs
// python3 in the workspace, which only CI's image has, while the refresh fires the same way for summaries 5, 6 and 7
// (unit SR1, CB51). So the test runs a failing check (summary 7) and makes the change the pages show out of band first:
// it passes the quiz of another lesson L by a direct write, which refreshes no router. Only the run's end can then make
// the open page show L in progress. It creates a user and starts a workspace, so it runs only on a disposable stack, as
// a fresh user that shares no terminal session or run count with check-run.spec.ts.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
// A workspace start (the 120 s PUT timeout) plus one run.
test.setTimeout(240_000);
test.use({ storageState: { cookies: [], origins: [] } });

const { checkRun } = await terminalLessons();
const catalog = await repoCatalog();
const course = await repoCourse();
const lessons = await repoLessons();
const inProgressRailText = new RegExp(escapeRegExp(railLessonStatusText(lessonInProgressLabel)));
// How long the out-of-band change is left to show without a run end: the page must keep its old rail meanwhile.
const NO_REFRESH_WAIT_MS = 2_000;

const RELOAD_MARKER = "__nv3CheckEndMarker";

/** Sets a window property that a document load would drop, so a later check can tell a reload. */
async function setReloadMarker(page: Page): Promise<void> {
  await page.evaluate((key) => Reflect.set(window, key, true), RELOAD_MARKER);
}

function hasReloadMarker(page: Page): Promise<boolean> {
  return page.evaluate((key) => Reflect.get(window, key) === true, RELOAD_MARKER);
}

/** The rail's name of `lesson`: its number and title. */
function railNameOf(lesson: RepoLesson): string {
  const found = visibleLessonsOf(course).find(({ node }) => node.lesson.id === lesson.view.id);
  if (found === undefined) {
    throw new Error(`lesson ${lesson.view.id} is not a visible lesson of ${course.id}`);
  }
  return `${found.node.number}. ${found.node.lesson.title}`;
}

/** The dot link of `lesson`'s quiz in the open module dialog. */
function quizDotLink(dialog: Locator, lesson: RepoLesson): Locator {
  return dialog.locator(
    `a[href="${lessonStepPath(lesson.view.courseId, lesson.view.id, "quiz")}"]`,
  );
}

/** The visible StepRail's link of `lesson`; at the Desktop Chrome size the header's Sheet copy is closed. */
function railLinkOf(page: Page, lesson: RepoLesson): Locator {
  return page
    .getByRole("navigation", { name: moduleNavigationLabel })
    .getByRole("link", { name: new RegExp(`^${escapeRegExp(railNameOf(lesson))}`) });
}

/** The lesson Card 1's link opens, checked against what this test relies on. */
function cardLesson(href: string | null): RepoLesson {
  const found = lessons.find((lesson) => lessonPath(lesson.view.courseId, lesson.view.id) === href);
  if (found === undefined) throw new Error(`the Card's link ${href} names no visible repo lesson`);
  if (found.view.id === checkRun.view.id) {
    throw new Error(
      `the Card names the check-run lesson ${checkRun.view.id}; the test needs another lesson`,
    );
  }
  if (!hasStep(found.steps, "quiz")) {
    throw new Error(`the Card's lesson ${found.view.id} has no quiz step to pass out of band`);
  }
  if (found.view.module.id !== checkRun.view.module.id) {
    throw new Error(
      `the Card's lesson ${found.view.id} is not in ${checkRun.view.id}'s module, so the practice rail does not list it`,
    );
  }
  return found;
}

test("E-nv3-check-end: a run's end refreshes the page, so the rail and Back to the catalog and to / show the status the server holds (NV3)", async ({
  page,
}) => {
  const user = await createConfirmedUser(page, await useOwnBucket(page));
  // Only the command check of the check-run lesson is left open, as in check-run.spec.ts.
  await passQuiz(user.email, checkRun);
  trackAttaches(page);
  const card = cardSection(page);
  const catalogHeading = page.getByRole("heading", { level: 1, name: catalog.title });

  await page.goto("/");
  await expect(card).toBeVisible();
  const lesson = cardLesson(await cardLink(page).getAttribute("href"));
  await waitForHydration(coursesMenuButton(page), "the courses menu hydrated");
  await setReloadMarker(page);

  // Client navigation only from here, so the marker tells a document load.
  await coursesMenuButton(page).click();
  await coursesMenuItem(page, catalog.title).click();
  await expect(catalogHeading).toBeVisible();
  // cardLesson checked that L is in this module too.
  const dialog = await openModuleDialog(page, checkRun.view.module.id);
  await expect(
    quizDotLink(dialog, lesson),
    "precondition: L's quiz not passed in the catalog",
  ).toHaveAccessibleName(stepLinkLabels.quiz);
  await dialogLessonLink(dialog, catalog.id, checkRun.view.id).click();
  await waitForAttach(page, 0);
  await waitUntilRunnable(page);
  await expect(railLinkOf(page, lesson), "precondition: the rail lists L").toBeVisible();
  await expect(
    railLinkOf(page, lesson),
    "precondition: L not in progress on the rail",
  ).not.toHaveAccessibleName(inProgressRailText);

  await passQuiz(user.email, lesson);
  await page.waitForTimeout(NO_REFRESH_WAIT_MS);
  await expect(
    railLinkOf(page, lesson),
    "precondition: the rail stays old without a run end",
  ).not.toHaveAccessibleName(inProgressRailText);

  // Not failRun: its hard end text check would stop the test before the soft checks below if the end reloaded the
  // document. The button is disabled from the press to the end, so its enabling marks the end.
  await runButton(page).click();
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true", {
    timeout: CHECK_RUN_TIMEOUT_MS,
  });

  // ACTION_TIMEOUT_MS, not the 5 s default: the refresh is one server render, slower under CI load.
  await expect
    .soft(railLinkOf(page, lesson), "rail: L in progress after the run end")
    .toHaveAccessibleName(inProgressRailText, { timeout: ACTION_TIMEOUT_MS });
  await expect
    .soft(statusLine(page), "bar: end text kept through the refresh")
    .toHaveText(FAILED_RUN_TEXT, { timeout: ACTION_TIMEOUT_MS });
  await expect
    .soft(runButton(page), "bar: run button keeps focus through the refresh")
    .toBeFocused({ timeout: ACTION_TIMEOUT_MS });
  expect.soft(await hasReloadMarker(page), "bar: no document reload").toBe(true);

  await page.goBack();
  await expect(catalogHeading).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
  await openModuleDialog(page, checkRun.view.module.id);
  await expect
    .soft(quizDotLink(dialog, lesson), "catalog: L's quiz passed after Back")
    .toHaveAccessibleName(`${stepLinkLabels.quiz}${quizPassedMark}`, {
      timeout: ACTION_TIMEOUT_MS,
    });
  expect.soft(await hasReloadMarker(page), "catalog: no document reload").toBe(true);

  await page.goBack();
  await expect(card).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
  // Card 1 looks the same for a lesson not started and one in progress, so L's dot tells the server's state.
  const dashboardButton = dashboardModuleButton(
    page,
    lesson.view.courseTitle,
    lesson.view.module.title,
  );
  await openDialogFrom(page, dashboardButton, `module ${lesson.view.module.id} on the dashboard`);
  await expect
    .soft(quizDotLink(dialog, lesson), "dashboard: L's quiz passed after Back")
    .toHaveAccessibleName(`${stepLinkLabels.quiz}${quizPassedMark}`, {
      timeout: ACTION_TIMEOUT_MS,
    });
  expect.soft(await hasReloadMarker(page), "dashboard: no document reload").toBe(true);
});
