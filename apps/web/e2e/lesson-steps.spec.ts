import type { QuizFile } from "@academy/lesson-schema/schema";
import { type APIResponse, expect, type Locator, type Page, test } from "@playwright/test";
import {
  accountTitle,
  breadcrumbLabel,
  environmentCreatingStatus,
  environmentRegionHeading,
  environmentStartingStatus,
  moduleLessonsHeading,
  moduleNavigationLabel,
  openCourseLabel,
  openQuizLabel,
  practiceGatedReason,
  quizNextLabel,
  quizPassedTitle,
  quizPreviousLabel,
  quizQuestionHeading,
  quizSendLabel,
  restartEnvironmentLabel,
  signOutLabel,
  stepLinkLabels,
  stepNextLabel,
  stepTitle,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import type { CourseTree } from "../lib/course/read";
import { findLesson } from "../lib/course/view";
import { hasStep, type LessonStep, lessonSteps } from "../lib/lesson-steps/steps";
import { catalogPath, lessonPath, lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourses, repoLessons } from "./course";
import {
  createConfirmedUser,
  signInByApi,
  type TestUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
} from "./fixtures";
import { failQuizOnce, passQuiz } from "./quiz-pass";
import { RequestFailedError } from "./request-error";
import { runningStatusPattern } from "./running-status";
import {
  actionsTrigger,
  attachCount,
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentStatus,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";

// The lesson as steps (#531, design/flows/frame-and-steps.md): the bare URL's redirect, the step walk and its focus,
// the practice gate, the environment on the practice step only, the ordinary quiz draft and the module's lessons
// Sheet. Each test signs up a fresh user, because the steps it walks send quizzes and start workspaces, so it runs
// only on a disposable stack. The default viewport is 1280 wide, where the rail shows.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });
// A workspace start may take the service's whole PUT timeout.
test.setTimeout(ENVIRONMENT_START_TIMEOUT_MS + 60_000);

const LESSON_ID = "intro-models-effort";
const SEVEN_TWENTY_ID = "seven-twenty";
const QUIZ_ONLY_LESSON_ID = "ccd-exam-format";
const LAST_LESSON_ID = "ccd-mock-exam-b";
// Any text in the attempt id form, so the redirect must keep it.
const ATTEMPT_ID = "0b0e7a52-3c3b-4b8e-9a8e-2f5d1c4e6a10";
const ENVIRONMENT_STATUS_HISTORY_KEY = "__e2eEnvironmentStatusHistory";
// The init script runs inside the page before any Playwright locator can, so it needs a CSS selector; the region
// holds one status only (status-bar.tsx).
const ENVIRONMENT_STATUS_SELECTOR = '#environment-pane [role="status"]';
const CREATED_FROM_OPEN_KINDS: readonly string[] = ["starting", "creating", "running"];
const CREATED_FROM_OPEN_MESSAGE =
  "the first practice entry after a pass shows the starting copy, then the creating copy, then the running text";

class StepSpecSetupError extends Error {
  constructor(needed: string) {
    super(`the repository course needs ${needed}`);
    this.name = "StepSpecSetupError";
  }
}

class EnvironmentStatusNotRecordedError extends Error {
  constructor(received: unknown) {
    super(
      received === undefined
        ? `no environment status history under window.${ENVIRONMENT_STATUS_HISTORY_KEY}; recordEnvironmentStatusFromOpen must run before page.goto`
        : `malformed environment status history under window.${ENVIRONMENT_STATUS_HISTORY_KEY} (received ${describeHistoryValue(received)}); the recorder stores strings only`,
    );
    this.name = "EnvironmentStatusNotRecordedError";
  }
}

// typeof null is "object", which would describe a null as if it were a record.
function typeName(value: unknown): string {
  return value === null ? "null" : typeof value;
}

function describeHistoryValue(value: unknown): string {
  if (!Array.isArray(value)) return typeName(value);
  const entries: readonly unknown[] = value;
  const badIndex = entries.findIndex((entry) => typeof entry !== "string");
  const length = `an array of length ${entries.length}`;
  return badIndex === -1
    ? length
    : `${length} whose entry ${badIndex} is ${typeName(entries[badIndex])}`;
}

const lesson = (await repoLessons()).find((candidate) => candidate.view.id === LESSON_ID);
if (lesson === undefined || !hasStep(lesson.steps, "quiz") || !hasStep(lesson.steps, "practice")) {
  throw new StepSpecSetupError(`a visible lesson ${LESSON_ID} with a quiz and a practice step`);
}
const courseId = lesson.view.courseId;
const quiz = await quizOf(lesson);

const sevenTwenty = (await repoCourses()).find((course) => course.id === SEVEN_TWENTY_ID);
if (sevenTwenty === undefined) throw new StepSpecSetupError(`the course ${SEVEN_TWENTY_ID}`);
assertSteps(sevenTwenty, QUIZ_ONLY_LESSON_ID, ["theory", "quiz"]);

async function quizOf(repoLesson: RepoLesson): Promise<QuizFile> {
  const course = (await repoCourses()).find((tree) => tree.id === repoLesson.view.courseId);
  const found = course === undefined ? undefined : findLesson(course, repoLesson.view.id);
  if (found === undefined) throw new StepSpecSetupError(`a visible lesson ${repoLesson.view.id}`);
  return readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
}

function assertSteps(course: CourseTree, lessonId: string, steps: LessonStep[]): void {
  const found = findLesson(course, lessonId);
  const shown = found === undefined ? [] : lessonSteps(found.node.lesson);
  if (shown.join() !== steps.join()) {
    throw new StepSpecSetupError(
      `${course.id} lesson ${lessonId} with the steps ${steps.join(", ")}`,
    );
  }
}

function stepPath(step: LessonStep): string {
  return lessonStepPath(courseId, LESSON_ID, step);
}

interface FreshUser {
  user: TestUser;
  /** The page's rate-limit address, for a later sign-in through the API. */
  address: string;
}

async function signUpFresh(page: Page): Promise<FreshUser> {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  const user = await createConfirmedUser(page, address);
  return { user, address };
}

/**
 * Records each new non-empty text of the environment status, from the start of every later document. The creating
 * copy can last less than one poll gap of `toHaveText` (#714), so a live assertion misses it. An init script, not
 * `page.evaluate` after `goto`: the pane is in the server HTML, and the peek can answer before `goto` returns.
 */
async function recordEnvironmentStatusFromOpen(page: Page): Promise<void> {
  await page.addInitScript(
    ({ key, selector }) => {
      const history: string[] = [];
      Reflect.set(window, key, history);
      new MutationObserver(() => {
        const text = document.querySelector(selector)?.textContent;
        if (text === null || text === undefined || text === "" || text === history.at(-1)) return;
        history.push(text);
      }).observe(document, { childList: true, characterData: true, subtree: true });
    },
    { key: ENVIRONMENT_STATUS_HISTORY_KEY, selector: ENVIRONMENT_STATUS_SELECTOR },
  );
}

async function environmentStatusHistory(page: Page): Promise<string[]> {
  const value: unknown = await page.evaluate(
    (key): unknown => Reflect.get(window, key),
    ENVIRONMENT_STATUS_HISTORY_KEY,
  );
  if (
    Array.isArray(value) &&
    value.every((text: unknown): text is string => typeof text === "string")
  ) {
    return value;
  }
  throw new EnvironmentStatusNotRecordedError(value);
}

function startStatusKind(text: string, running: RegExp): string {
  if (text.startsWith(environmentStartingStatus)) return "starting";
  if (text.startsWith(environmentCreatingStatus)) return "creating";
  if (running.test(text)) return "running";
  return `unexpected: ${text}`;
}

function startStatusKinds(texts: readonly string[]): string[] {
  const running = runningStatusPattern();
  const kinds: string[] = [];
  for (const text of texts) {
    const kind = startStatusKind(text, running);
    if (kind !== kinds.at(-1)) kinds.push(kind);
  }
  // Only up to the first running text: what follows depends on the socket's timing (a reconnect text, for one)
  // and is not this claim; the running wait checks the final state.
  const firstRunning = kinds.indexOf("running");
  return firstRunning === -1 ? kinds : kinds.slice(0, firstRunning + 1);
}

async function expectCreatedFromOpen(page: Page): Promise<void> {
  const history = await environmentStatusHistory(page);
  expect(
    startStatusKinds(history),
    `${CREATED_FROM_OPEN_MESSAGE}; recorded ${JSON.stringify(history)}`,
  ).toEqual([...CREATED_FROM_OPEN_KINDS]);
}

function rail(page: Page): Locator {
  return page.getByRole("navigation", { name: moduleNavigationLabel });
}

function railNext(page: Page): Locator {
  return rail(page).getByRole("link", { name: stepNextLabel, exact: true });
}

function stepHeading(page: Page, step: LessonStep, title: string): Locator {
  return page.getByRole("heading", { level: 1, name: stepTitle(step, title), exact: true });
}

/** Two animation frames and a task, so a focus move a commit schedules has had its chance to run. */
function afterRendering(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)));
      }),
  );
}

/** The path and query the bare lesson URL answers with, read with redirects off. */
async function bareRedirect(page: Page, query = ""): Promise<{ status: number; target: string }> {
  const path = `${lessonPath(courseId, LESSON_ID)}${query}`;
  const options = { maxRedirects: 0 };
  let response: APIResponse;
  try {
    response = await page.request.get(path, options);
  } catch (error: unknown) {
    throw new RequestFailedError(
      { method: "GET", url: path, failure: "threw (the bare lesson URL, redirects off)" },
      error,
    );
  }
  const location = response.headers().location ?? "";
  const target = new URL(location, "http://x");
  return { status: response.status(), target: target.pathname + target.search };
}

function questionHeading(page: Page, index: number): Locator {
  const name = quizQuestionHeading(index + 1, quiz.questions.length);
  return page.getByRole("heading", { level: 3, name });
}

/** The option controls of question `index`, or only the chosen ones. */
function questionControls(page: Page, index: number, isChosenOnly = false): Locator {
  const item = quiz.questions[index];
  const name = quizQuestionHeading(index + 1, quiz.questions.length);
  const group = page.getByRole(item?.type === "multiple" ? "group" : "radiogroup", { name });
  const role = item?.type === "multiple" ? "checkbox" : "radio";
  return isChosenOnly ? group.getByRole(role, { checked: true }) : group.getByRole(role);
}

function footerButton(page: Page, name: string): Locator {
  return page.locator(".quiz-footer").getByRole("button", { name });
}

/** Chooses the first correct option of question `index` on its screen. */
async function chooseRight(page: Page, index: number): Promise<void> {
  const item = quiz.questions[index];
  if (item === undefined) throw new StepSpecSetupError(`a question ${index + 1} in ${LESSON_ID}`);
  for (const optionId of item.correct) {
    await questionControls(page, index)
      .nth(item.options.findIndex((option) => option.id === optionId))
      .click();
  }
}

/** Answers every question right through the ordinary mode and sends; ends on the focused result block. */
async function passByUi(page: Page): Promise<Locator> {
  await waitForHydration(footerButton(page, quizNextLabel), "quiz hydrated before the answers");
  for (let index = 0; index < quiz.questions.length; index += 1) {
    await expect(questionHeading(page, index)).toBeVisible();
    await chooseRight(page, index);
    if (index < quiz.questions.length - 1) await footerButton(page, quizNextLabel).click();
  }
  await page.getByRole("button", { name: quizSendLabel }).click();
  const result = page.getByRole("group", { name: quizPassedTitle });
  await expect(result).toBeFocused();
  return result;
}

test("S-redirect: the bare URL answers 307 to the theory step for a user who has not started", async ({
  page,
}) => {
  await signUpFresh(page);

  expect(await bareRedirect(page)).toEqual({ status: 307, target: stepPath("theory") });
});

test("S-redirect: after one failed send the bare URL answers 307 to the quiz step", async ({
  page,
}) => {
  const { user } = await signUpFresh(page);
  await failQuizOnce(user.email, lesson);

  expect(await bareRedirect(page)).toEqual({ status: 307, target: stepPath("quiz") });
});

test("S-redirect: after a pass the bare URL answers 307 to practice, keeping only a valid attempt id", async ({
  page,
}) => {
  const { user } = await signUpFresh(page);
  await passQuiz(user.email, lesson);

  expect(await bareRedirect(page)).toEqual({ status: 307, target: stepPath("practice") });
  expect(await bareRedirect(page, `?tab=checks&attempt=${ATTEMPT_ID}`)).toEqual({
    status: 307,
    target: `${stepPath("practice")}?tab=checks&attempt=${ATTEMPT_ID}`,
  });
  expect(await bareRedirect(page, "?tab=checks&attempt=not-a-uuid")).toEqual({
    status: 307,
    target: `${stepPath("practice")}?tab=checks`,
  });
});

test("S-redirect: an older ?tab=task on a quiz-only lesson goes to its quiz step", async ({
  page,
}) => {
  await signUpFresh(page);

  await page.goto(`${lessonPath(SEVEN_TWENTY_ID, QUIZ_ONLY_LESSON_ID)}?tab=task`);

  await page.waitForURL(lessonStepPath(SEVEN_TWENTY_ID, QUIZ_ONLY_LESSON_ID, "quiz"));
});

test("S-notfound: the practice step of a quiz-only lesson is not found and offers its course", async ({
  page,
}) => {
  await signUpFresh(page);

  const response = await page.goto(
    lessonStepPath(SEVEN_TWENTY_ID, QUIZ_ONLY_LESSON_ID, "practice"),
  );

  expect(response?.status(), "status of the not-found response").toBe(404);
  await expect(
    page.getByRole("main").getByRole("link", { name: openCourseLabel, exact: true }),
  ).toHaveAttribute("href", catalogPath(SEVEN_TWENTY_ID));
});

test("S-walk: Далее walks theory, quiz and practice, gated until the pass, with the h1 focused", async ({
  page,
}) => {
  await signUpFresh(page);
  await page.goto(stepPath("theory"));
  await waitForHydration(railNext(page), "theory hydrated before Далее");

  await railNext(page).click();

  await expect(stepHeading(page, "quiz", lesson.view.title)).toBeFocused();
  await expect(railNext(page)).toHaveAttribute("aria-disabled", "true");
  await expect(railNext(page)).not.toHaveAttribute("href", /.*/);

  const result = await passByUi(page);

  await expect(railNext(page)).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(railNext(page)).toHaveAttribute("href", stepPath("practice"));
  await expect(result, "the lifted Далее moves no focus").toBeFocused();
  await railNext(page).click();
  await expect(stepHeading(page, "practice", lesson.view.title)).toBeFocused();
});

test("S-walk: the course's last step reads Открыть курс, and the course page takes no h1 focus", async ({
  page,
}) => {
  await signUpFresh(page);
  await page.goto(lessonStepPath(SEVEN_TWENTY_ID, LAST_LESSON_ID, "quiz"));
  const openCourse = rail(page).getByRole("link", { name: openCourseLabel, exact: true });
  await expect(railNext(page)).toHaveCount(0);
  await waitForHydration(openCourse, "the last step hydrated before Открыть курс");

  await openCourse.click();

  await page.waitForURL(catalogPath(SEVEN_TWENTY_ID));
  const courseHeading = page.getByRole("heading", { level: 1, name: sevenTwenty.title });
  await expect(courseHeading).toBeVisible();
  await afterRendering(page);
  await expect(courseHeading).not.toBeFocused();
});

test("S-focus: the lesson crumb reopens theory with the h1 focused; Back from the quiz leaves focus on body", async ({
  page,
}) => {
  await signUpFresh(page);
  await page.goto(stepPath("theory"));
  const lessonCrumb = page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .getByRole("link", { name: lesson.view.title, exact: true });
  await waitForHydration(lessonCrumb, "theory hydrated before the crumb");

  await lessonCrumb.click();

  await expect(stepHeading(page, "theory", lesson.view.title)).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(stepPath("theory"));

  await railNext(page).click();
  await expect(stepHeading(page, "quiz", lesson.view.title)).toBeFocused();
  await page.goBack();

  await expect(stepHeading(page, "theory", lesson.view.title)).toBeVisible();
  await afterRendering(page);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test("S-same-step: the rail's current step link focuses the h1 and commits no other URL", async ({
  page,
}) => {
  await signUpFresh(page);
  await page.goto(stepPath("theory"));
  const current = rail(page).getByRole("link", { name: stepLinkLabels.theory, exact: true });
  await expect(current).toHaveAttribute("aria-current", "page");
  await waitForHydration(current, "theory hydrated before the step link");
  const committed: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) committed.push(new URL(frame.url()).pathname);
  });

  await current.click();

  await expect(stepHeading(page, "theory", lesson.view.title)).toBeFocused();
  await afterRendering(page);
  expect(new URL(page.url()).pathname).toBe(stepPath("theory"));
  expect(
    committed.filter((pathname) => pathname !== stepPath("theory")),
    "no interim commit",
  ).toEqual([]);
});

test("S-env: no environment on theory and quiz; the first practice entry after a pass creates it, with no lost-folder note", async ({
  page,
}) => {
  const { user } = await signUpFresh(page);
  const environment = page.getByRole("region", { name: environmentRegionHeading });
  for (const step of ["theory", "quiz"] as const) {
    await page.goto(stepPath(step));
    await expect(stepHeading(page, step, lesson.view.title)).toBeVisible();
    await expect(environment, `no environment on ${step}`).toHaveCount(0);
  }
  await passQuiz(user.email, lesson);
  await recordEnvironmentStatusFromOpen(page);

  await page.goto(stepPath("practice"));

  // Anchored at both ends: the lost-folder note a quiz send's progress row would wrongly raise fails it.
  await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
    timeout: ENVIRONMENT_START_TIMEOUT_MS,
  });
  await expectCreatedFromOpen(page);
});

test("S-gate: practice before a quiz pass shows the gate, and Открыть квиз lands on the quiz with the h1 focused", async ({
  page,
}) => {
  await signUpFresh(page);
  await page.goto(stepPath("practice"));
  const openQuiz = page.getByRole("main").getByRole("link", { name: openQuizLabel, exact: true });

  await expect(page.getByText(practiceGatedReason, { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: environmentRegionHeading })).toHaveCount(0);
  await waitForHydration(openQuiz, "the gate hydrated before Открыть квиз");
  await openQuiz.click();

  await page.waitForURL(stepPath("quiz"));
  await expect(stepHeading(page, "quiz", lesson.view.title)).toBeFocused();
});

test("S-crumb-practice: the lesson crumb on a running practice step lands on practice, h1 focused, and a restart completes", async ({
  page,
}) => {
  const { user } = await signUpFresh(page);
  await passQuiz(user.email, lesson);
  trackAttaches(page);
  await page.goto(stepPath("practice"));
  await waitForShell(page);
  const lessonCrumb = page
    .getByRole("navigation", { name: breadcrumbLabel, exact: true })
    .getByRole("link", { name: lesson.view.title, exact: true });
  await waitForHydration(lessonCrumb, "practice hydrated before the crumb");
  const committed: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) committed.push(new URL(frame.url()).pathname);
  });

  await lessonCrumb.click();

  // The bare URL commits first with an empty page, then the redirect commits practice again.
  await expect
    .poll(() => committed.at(-1), { message: "the redirect ends on the practice step" })
    .toBe(stepPath("practice"));
  expect(committed, "the interim commit of the bare URL").toContain(
    lessonPath(courseId, LESSON_ID),
  );
  await expect(stepHeading(page, "practice", lesson.view.title)).toBeFocused();
  await waitForShell(page);
  const attached = attachCount(page);
  await actionsTrigger(page).click();
  await page.getByRole("menuitem", { name: restartEnvironmentLabel }).click();
  await waitForAttach(page, attached);
  await waitForShell(page);
});

test("S-draft: ordinary answers survive a step change and a reload; an explicit sign-out clears them", async ({
  page,
}) => {
  const { user, address } = await signUpFresh(page);
  await page.goto(stepPath("quiz"));
  await waitForHydration(footerButton(page, quizNextLabel), "quiz hydrated before the answers");
  await chooseRight(page, 0);
  await footerButton(page, quizNextLabel).click();
  await expect(questionHeading(page, 1)).toBeVisible();
  await chooseRight(page, 1);

  await rail(page).getByRole("link", { name: stepLinkLabels.theory, exact: true }).click();
  await expect(stepHeading(page, "theory", lesson.view.title)).toBeVisible();
  await rail(page).getByRole("link", { name: stepLinkLabels.quiz, exact: true }).click();

  const expectDraftKept = async (when: string): Promise<void> => {
    await expect(questionHeading(page, 1), `question 2 shown ${when}`).toBeVisible();
    await expect(questionControls(page, 1, true)).not.toHaveCount(0);
    await footerButton(page, quizPreviousLabel).click();
    await expect(questionHeading(page, 0)).toBeVisible();
    await expect(questionControls(page, 0, true)).not.toHaveCount(0);
  };
  await expectDraftKept("after the theory step");
  await footerButton(page, quizNextLabel).click();
  await page.reload();
  await expectDraftKept("after a reload");

  const userButton = page
    .getByRole("banner")
    .getByRole("button", { name: user.email, exact: true });
  await waitForHydration(userButton, "hydrated before the user menu");
  // The quiz footer left the page scrolled below the header, and a pointer click on the item of a menu opened
  // there once waited for the item until the test timeout. The menu is driven by the keyboard from the top of
  // the page instead, as sign-out.spec opens it; each wait on focus lets Radix finish moving it first.
  await page.evaluate(() => window.scrollTo(0, 0));
  await userButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: accountTitle })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: signOutLabel })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/sign-in/);
  await signInByApi(page, address, user);
  await page.goto(stepPath("quiz"));

  await expect(questionHeading(page, 0)).toBeVisible();
  await expect(questionControls(page, 0, true)).toHaveCount(0);
});

test("S-back-stale: Back from practice after a pass shows the quiz review", async ({ page }) => {
  await signUpFresh(page);
  await page.goto(stepPath("quiz"));
  await passByUi(page);
  await railNext(page).click();
  await expect(stepHeading(page, "practice", lesson.view.title)).toBeFocused();

  await page.goBack();

  await expect(stepHeading(page, "quiz", lesson.view.title)).toBeVisible();
  await expect(page.getByRole("group", { name: quizPassedTitle })).toBeVisible();
});

test("S-sheet: at 375 Уроки модуля opens the Sheet on its first link, F6 stays in it, and a link arrives on the new h1", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signUpFresh(page);
  await page.goto(stepPath("theory"));
  const button = page.getByRole("button", { name: moduleLessonsHeading, exact: true });
  const sheet = page.getByRole("dialog", { name: moduleLessonsHeading });
  await waitForHydration(button, "theory hydrated before the Sheet");

  await button.click();
  await expect(sheet.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("F6");
  expect(
    await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
    "F6 leaves focus in the open Sheet",
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await sheet.getByRole("link", { name: stepLinkLabels.quiz, exact: true }).click();

  await expect(sheet).toBeHidden();
  await expect(stepHeading(page, "quiz", lesson.view.title)).toBeFocused();
});
