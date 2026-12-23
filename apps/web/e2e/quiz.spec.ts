import type { QuizFile } from "@academy/lesson-schema/schema";
import { requiredCorrect } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  checkStatusWords,
  environmentRegionHeading,
  lessonInProgressLabel,
  lessonNotStartedLabel,
  moduleNavigationLabel,
  quizClosedTitle,
  quizNavItemLabel,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedTitle,
  quizPreviousLabel,
  quizQuestionHeading,
  quizRetryLabel,
  quizReviewSwitchLabel,
  quizReviewWrongLabel,
  quizRulesAnswersSentence,
  quizRulesClosesLessonSentence,
  quizRulesScoreOnlySentence,
  quizScoreLine,
  quizSendLabel,
  quizSummaryHeading,
  railLessonStatusText,
  taskBlockLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { ACTION_TIMEOUT_MS } from "./check-run-page";
import { REPO_COURSE_ROOT, repoCourse, repoCourses } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { FragmentScanner, forbiddenFragments, fragmentsOf } from "./leak-fragments";

// Quiz checks in the browser (#36 design 15, #521 design 11, #531, #563): Q1-Q4 and Q9 on the quiz
// step of the course's first quiz lesson (ordinary mode), Q7 on the exam screen of a mock exam and
// Q8 on the quiz step of a quiz-only lesson of seven-twenty. Each test signs up a fresh user,
// because a quiz send writes progress that the seeded user's other specs must never see
// (leak.spec.ts reads its pages). Creates users in the stack's database, so only on a disposable
// stack. The design shots are step-shots.spec.ts.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });

const LESSON_ID = "intro-models-effort";

interface QuizLesson {
  courseId: string;
  quiz: QuizFile;
  checkId: string;
  required: number;
  /** The rail row's visible name: the lesson's number and title. */
  railName: string;
}

async function quizLesson(): Promise<QuizLesson> {
  const course = await repoCourse();
  const found = findLesson(course, LESSON_ID);
  const check = found?.node.lesson.checks.find((candidate) => candidate.kind === "quiz");
  if (found === undefined || check?.kind !== "quiz") {
    throw new Error(`lesson ${LESSON_ID} has no visible quiz check`);
  }
  const quiz = await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
  return {
    courseId: course.id,
    quiz,
    checkId: check.id,
    required: requiredCorrect(check.passScore, quiz.questions.length),
    railName: `${found.node.number}. ${found.node.lesson.title}`,
  };
}

const lesson = await quizLesson();
// Only the explanation fragments the leak guard forbids: a fragment the learner also sees elsewhere (this
// lesson's theory.md repeats one) is allowed on the page before a send.
const { fragments: forbidden } = await forbiddenFragments();
const forbiddenSet = new Set(forbidden);
const explanations = new FragmentScanner(
  lesson.quiz.questions
    .flatMap((question) => fragmentsOf(question.explanation))
    .filter((fragment) => forbiddenSet.has(fragment)),
);
// Q3 is the positive control, and its review lists only the wrong question 1 openly: without a forbidden fragment
// in question 1's explanation it could pass on the collapsed questions alone, or on nothing.
const firstExplanationFragments = fragmentsOf(lesson.quiz.questions[0]?.explanation ?? "").filter(
  (fragment) => forbiddenSet.has(fragment),
);
if (firstExplanationFragments.length === 0) {
  throw new Error(
    `question 1 of ${LESSON_ID} has no forbidden explanation fragment for Q3 to find`,
  );
}

async function openQuiz(page: Page): Promise<void> {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  await createConfirmedUser(page, address);
  await page.goto(lessonStepPath(lesson.courseId, LESSON_ID, "quiz"));
}

function question(page: Page, index: number): Locator {
  const heading = quizQuestionHeading(index + 1, lesson.quiz.questions.length);
  const type = lesson.quiz.questions[index]?.type;
  return page.getByRole(type === "multiple" ? "group" : "radiogroup", { name: heading });
}

function questionHeading(page: Page, index: number): Locator {
  const name = quizQuestionHeading(index + 1, lesson.quiz.questions.length);
  return page.getByRole("heading", { level: 3, name });
}

/** A button of the question view's footer, not the navigator's. */
function footerButton(page: Page, name: string): Locator {
  return page.locator(".quiz-footer").getByRole("button", { name });
}

/**
 * Chooses, one question per screen, the options of `pick` in quiz order, pressing "Следующий
 * вопрос" after each but the last, so it ends on the last question's view, where "Отправить ответы"
 * is.
 */
async function answerAll(page: Page, pick: (index: number) => string[]): Promise<void> {
  const total = lesson.quiz.questions.length;
  for (const [index, item] of lesson.quiz.questions.entries()) {
    await expect(questionHeading(page, index)).toBeVisible();
    const role = item.type === "multiple" ? "checkbox" : "radio";
    const controls = question(page, index).getByRole(role);
    for (const optionId of pick(index)) {
      await controls.nth(item.options.findIndex((option) => option.id === optionId)).click();
    }
    if (index < total - 1) await footerButton(page, quizNextLabel).click();
  }
}

/** A wrong answer to every question: its first option outside the correct set. */
function wrongPick(index: number): string[] {
  const item = lesson.quiz.questions[index];
  const wrong = item?.options.find((option) => !item.correct.includes(option.id));
  if (wrong === undefined) throw new Error(`question ${index + 1} has no wrong option`);
  return [wrong.id];
}

function rightPick(index: number): string[] {
  return [...(lesson.quiz.questions[index]?.correct ?? [])];
}

/** Presses "Отправить ответы" on the last question's view. */
async function send(page: Page): Promise<void> {
  await page.getByRole("button", { name: quizSendLabel }).click();
}

/**
 * Presses "Отправить ответы" from the keyboard. After a keyboard press the focus move to the result block matches
 * `:focus-visible`, so the block draws its ring; after a click it does not.
 */
async function sendByKeyboard(page: Page): Promise<void> {
  await page.getByRole("button", { name: quizSendLabel }).focus();
  await page.keyboard.press("Enter");
}

/** The globals.css `[tabindex="-1"]:focus-visible` ring: the 2px solid ring, drawn inset. */
async function expectInsetRing(block: Locator): Promise<void> {
  const ring = await block.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset };
  });
  expect(ring, "the focused block draws the inset focus ring").toEqual({
    style: "solid",
    width: "2px",
    offset: "-2px",
  });
}

/** The lesson's row in the step rail, named with the status `statusLabel` the row announces. */
function railLesson(page: Page, statusLabel: string): Locator {
  return page.getByRole("navigation", { name: moduleNavigationLabel }).getByRole("link", {
    name: `${lesson.railName}${railLessonStatusText(statusLabel)}`,
    exact: true,
  });
}

async function waitForQuiz(page: Page): Promise<void> {
  await waitForHydration(footerButton(page, quizNextLabel), "quiz hydrated");
}

const ZERO_LINE = quizScoreLine(0, lesson.quiz.questions.length, lesson.required);

/**
 * Expects the status icon of the result block `block` to draw in `token`, as proto.css `.status-icon[data-status]`
 * does, not in the Alert's text colour. The token's colour is read from a probe coloured `var(token)` beside the
 * icon, so the theme and the token's value come from the page.
 */
async function expectIconColour(
  block: Locator,
  token: "--success" | "--destructive",
): Promise<void> {
  const colours = await block.locator(":scope > svg[data-status]").evaluate((icon, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    icon.after(probe);
    const drawn = { icon: getComputedStyle(icon).color, token: getComputedStyle(probe).color };
    probe.remove();
    return drawn;
  }, token);
  expect(colours.icon, `the result icon draws in ${token}`).toBe(colours.token);
}

test("Q1 a failed send from the keyboard shows the score in a ringed block and keeps the answers, with no explanation in the page, and the rail shows the lesson in progress", async ({
  page,
}) => {
  await openQuiz(page);
  await waitForQuiz(page);
  // A fresh user's lesson starts unstarted, so the in-progress row after the send is a change.
  await expect(railLesson(page, lessonNotStartedLabel)).toBeVisible();
  await answerAll(page, wrongPick);

  await sendByKeyboard(page);

  const result = page.getByRole("group", { name: ZERO_LINE });
  await expect(result).toBeFocused();
  // The row commits with the background refresh that follows the result: one page render that can
  // queue behind a server action already running, so it gets the action budget. Before the reload
  // below, which would show the row without the refresh (#608).
  await expect(railLesson(page, lessonInProgressLabel)).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
  // The refresh moved neither focus nor scroll.
  await expect(result).toBeFocused();
  await expect(result).toBeInViewport();
  await expectInsetRing(result);
  await expectIconColour(result, "--destructive");
  // The ordinary mode has no summary: the result block sits above the last question's view.
  await expect(questionHeading(page, lesson.quiz.questions.length - 1)).toBeVisible();
  await expect(page.getByRole("heading", { name: quizSummaryHeading })).toHaveCount(0);
  await result.getByRole("button", { name: quizRetryLabel }).click();
  await expect(questionHeading(page, 0)).toBeFocused();
  await expect(question(page, 0).getByRole("radio", { checked: true })).toHaveCount(1);
  expect([...explanations.scan(await page.content())]).toEqual([]);

  // quiz.md "Ordinary mode (#525)", Return: a reload shows the question the learner was on with the
  // answers, and the result block stays on the last question's view.
  await page.reload();

  await expect(questionHeading(page, 0)).toBeVisible();
  await expect(question(page, 0).getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(page.getByRole("group", { name: ZERO_LINE })).toHaveCount(0);
  for (let index = 1; index < lesson.quiz.questions.length; index += 1) {
    await footerButton(page, quizNextLabel).click();
  }
  await expect(page.getByRole("group", { name: ZERO_LINE })).toBeVisible();
  expect([...explanations.scan(await page.content())]).toEqual([]);
});

test("Q2 the page before a send holds no explanation", async ({ page }) => {
  await openQuiz(page);
  await expect(footerButton(page, quizNextLabel)).toBeVisible();

  expect([...explanations.scan(await page.content())]).toEqual([]);
});

test("Q3 a pass shows the review with the explanations", async ({ page }) => {
  await openQuiz(page);
  await waitForQuiz(page);
  // Wrong on question 1 only: the pass still needs every other question right (K is 5 of 6).
  await answerAll(page, (index) => (index === 0 ? wrongPick(index) : rightPick(index)));

  await send(page);

  const result = page.getByRole("group", { name: quizPassedTitle });
  await expect(result).toBeFocused();
  // design/pages/lesson-quiz state row review: the lesson stays in progress until practice passes.
  await expect(railLesson(page, lessonInProgressLabel)).toBeVisible({ timeout: ACTION_TIMEOUT_MS });
  await expectIconColour(result, "--success");
  await expect(page.getByRole("button", { name: quizSendLabel })).toHaveCount(0);
  await expect(
    page
      .getByRole("group", { name: quizReviewSwitchLabel })
      .getByRole("radio", { name: quizReviewWrongLabel(1) }),
  ).toHaveAttribute("aria-checked", "true");
  // The scanner that finds nothing before a pass finds the explanations now: Q1 and Q2 can fail.
  expect(explanations.scan(await page.content()).size).toBeGreaterThan(0);
});

test("Q4 three failed sends close the quiz and its row", async ({ page }) => {
  await openQuiz(page);
  await waitForQuiz(page);
  await answerAll(page, wrongPick);

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await send(page);
    if (attempt < 3) await expect(page.getByRole("group", { name: ZERO_LINE })).toBeFocused();
  }

  await expect(page.getByRole("group", { name: quizClosedTitle })).toBeFocused();
  // A closed quiz opens the practice step (ADR-0015), whose Проверки tab shows the closed row.
  await page.goto(`${lessonStepPath(lesson.courseId, LESSON_ID, "practice")}?tab=checks`);
  await expect(page.locator(`[data-check-row='${lesson.checkId}']`)).toContainText(
    checkStatusWords.closed,
  );
});

test("Q9 a first visit shows the quiz rules note on question 1 only", async ({ page }) => {
  // A fresh user on a lesson with practice and a known limit: row V4 of the quiz rules note.
  const note = [
    quizRulesScoreOnlySentence,
    quizRulesAnswersSentence,
    quizRulesClosesLessonSentence,
  ].join(" ");
  await openQuiz(page);
  await waitForQuiz(page);

  await expect(page.locator(".quiz-intro").getByText(note, { exact: true })).toBeVisible();

  await footerButton(page, quizNextLabel).click();

  await expect(questionHeading(page, 1)).toBeVisible();
  await expect(page.getByText(note, { exact: true })).toHaveCount(0);
});

// Q7 (AC126, A525-6): on the exam screen of a mock exam's quiz step, after "Следующий вопрос",
// "Предыдущий вопрос" and a navigator question button, each pressed with the window scrolled to the
// page end, the strip sits at the top of the window and the focused heading shows whole below it;
// the navigator stacks under the question at both widths. The control is focused without a scroll
// and pressed with the keyboard, because a Playwright click would first scroll it into view by its
// own rule and hide what the reveal did.

const STRIP_VIEWPORT_HEIGHT = 800;
const STRIP_WIDTHS = [375, 1440] as const;
const SEVEN_TWENTY_ID = "seven-twenty";
const MOCK_EXAM_ID = "ccd-mock-exam-a";
const QUIZ_ONLY_LESSON_ID = "ccd-exam-format";

/** A fresh context at `width` x 800 with a fresh confirmed user, on `url`. */
async function freshPage(
  browser: Browser,
  width: number,
  url: string,
  run: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height: STRIP_VIEWPORT_HEIGHT },
    storageState: { cookies: [], origins: [] },
  });
  try {
    const page = await context.newPage();
    const address = await useOwnBucket(page);
    trackLoadFailures(page);
    await createConfirmedUser(page, address);
    await page.goto(url);
    await run(page);
  } finally {
    await context.close();
  }
}

/** The quiz of a seven-twenty lesson with no environment, as the quiz step shows it. */
async function sevenTwentyQuiz(lessonId: string): Promise<QuizFile> {
  const course = (await repoCourses()).find((candidate) => candidate.id === SEVEN_TWENTY_ID);
  const found = course === undefined ? undefined : findLesson(course, lessonId);
  if (found === undefined || found.node.lesson.workspace !== undefined) {
    throw new Error(`${SEVEN_TWENTY_ID} has no visible quiz-only lesson ${lessonId}`);
  }
  return readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir);
}

interface StripPlacement {
  windowBottom: number;
  stripTop: number;
  stripBottom: number;
  headingTop: number;
  headingBottom: number;
}

async function stripPlacement(page: Page): Promise<StripPlacement | null> {
  return page.evaluate(() => {
    const strip = document.querySelector('.quiz-progress[data-sticky="true"]');
    const heading = document.activeElement;
    if (!(strip instanceof HTMLElement) || !(heading instanceof HTMLElement)) return null;
    const stripRect = strip.getBoundingClientRect();
    const headingRect = heading.getBoundingClientRect();
    return {
      windowBottom: window.innerHeight,
      stripTop: stripRect.top,
      stripBottom: stripRect.bottom,
      headingTop: headingRect.top,
      headingBottom: headingRect.bottom,
    };
  });
}

/** Scrolls the window to the page end, focuses `control` without a scroll and presses Enter. */
async function pressFromPageEnd(page: Page, control: Locator, what: string): Promise<void> {
  const scrollY = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    return window.scrollY;
  });
  expect(scrollY, `${what}: the page scrolls before the press`).toBeGreaterThan(0);
  await control.evaluate((element) => {
    if (element instanceof HTMLElement) element.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
}

async function expectHeadingBelowStrip(page: Page, heading: Locator, what: string): Promise<void> {
  await expect(heading, `${what}: the new heading is focused`).toBeFocused();
  const placement = await stripPlacement(page);
  if (placement === null) throw new Error(`${what}: no strip or focused heading`);
  expect(
    Math.abs(placement.stripTop),
    `${what}: the strip sits at the top of the window`,
  ).toBeLessThanOrEqual(1);
  expect(
    placement.headingTop,
    `${what}: the heading starts below the strip`,
  ).toBeGreaterThanOrEqual(placement.stripBottom);
  expect(
    placement.headingBottom,
    `${what}: the heading ends inside the window`,
  ).toBeLessThanOrEqual(placement.windowBottom);
}

const mockExam = await sevenTwentyQuiz(MOCK_EXAM_ID);

for (const width of STRIP_WIDTHS) {
  test(`Q7-${width}: a view change from the page end shows the strip at the top and the heading below it, the navigator stacked`, async ({
    browser,
  }) => {
    const total = mockExam.questions.length;
    const examHeading = (page: Page, index: number): Locator =>
      page.getByRole("heading", { level: 3, name: quizQuestionHeading(index + 1, total) });
    await freshPage(
      browser,
      width,
      lessonStepPath(SEVEN_TWENTY_ID, MOCK_EXAM_ID, "quiz"),
      async (page) => {
        const navigator = page.getByRole("group", { name: quizNavigatorTitle, exact: true });
        await waitForHydration(footerButton(page, quizNextLabel), `${width} exam hydrated`);
        const card = await page.locator("#quiz-question-view").boundingBox();
        const nav = await navigator.boundingBox();
        if (card === null || nav === null)
          throw new Error(`${width}: no question card or navigator box`);
        expect(nav.y, `${width}: the navigator is under the question`).toBeGreaterThanOrEqual(
          card.y + card.height,
        );

        await pressFromPageEnd(page, footerButton(page, quizNextLabel), `${width} next`);
        await expectHeadingBelowStrip(page, examHeading(page, 1), `${width} next`);

        await pressFromPageEnd(page, footerButton(page, quizPreviousLabel), `${width} previous`);
        await expectHeadingBelowStrip(page, examHeading(page, 0), `${width} previous`);

        const lastItem = navigator.getByRole("button", {
          name: quizNavItemLabel(total, false, false),
          exact: true,
        });
        await pressFromPageEnd(page, lastItem, `${width} navigator`);
        await expectHeadingBelowStrip(page, examHeading(page, total - 1), `${width} navigator`);
      },
    );
  });
}

// Q8 (AC131, A525-17): the quiz step of a quiz-only lesson has no environment and shows the open
// "Задание" block above question 1, in the ordinary mode with no navigator. The learner sends
// nothing here, so the page holds no explanation.

const quizOnly = await sevenTwentyQuiz(QUIZ_ONLY_LESSON_ID);
const quizOnlyFragments = quizOnly.questions
  .flatMap((item) => fragmentsOf(item.explanation))
  .filter((fragment) => forbiddenSet.has(fragment));
if (quizOnlyFragments.length === 0) {
  throw new Error(
    `${QUIZ_ONLY_LESSON_ID} has no forbidden explanation fragment: Q8's scan could not fail`,
  );
}
const quizOnlyExplanations = new FragmentScanner(quizOnlyFragments);

for (const width of STRIP_WIDTHS) {
  test(`Q8-${width}: a quiz-only lesson's quiz step has no environment and shows the open task block above question 1`, async ({
    browser,
  }) => {
    const total = quizOnly.questions.length;
    await freshPage(
      browser,
      width,
      lessonStepPath(SEVEN_TWENTY_ID, QUIZ_ONLY_LESSON_ID, "quiz"),
      async (page) => {
        const firstHeading = page.getByRole("heading", {
          level: 3,
          name: quizQuestionHeading(1, total),
        });
        await waitForHydration(footerButton(page, quizNextLabel), `${width} quiz step hydrated`);

        await expect(page.getByRole("region", { name: environmentRegionHeading })).toHaveCount(0);
        await expect(
          page.getByRole("group", { name: quizNavigatorTitle, exact: true }),
        ).toHaveCount(0);
        const taskHeading = page.getByRole("heading", { level: 2, name: taskBlockLabel });
        await expect(taskHeading.getByRole("button", { name: taskBlockLabel })).toHaveAttribute(
          "aria-expanded",
          "true",
        );
        await expect(page.locator(".task-block-body")).toBeVisible();
        const taskBox = await taskHeading.boundingBox();
        const questionBox = await firstHeading.boundingBox();
        if (taskBox === null || questionBox === null) {
          throw new Error(`${width}: no task block heading or question 1 heading box`);
        }
        expect(taskBox.y, `${width}: the task block sits above question 1`).toBeLessThan(
          questionBox.y,
        );
        expect([...quizOnlyExplanations.scan(await page.content())]).toEqual([]);
      },
    );
  });
}
