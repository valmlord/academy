import type { QuizFile } from "@academy/lesson-schema/schema";
import { requiredCorrect } from "@academy/lesson-schema/schema";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  checkRegionHeading,
  checkStatusWords,
  checksTabLabel,
  environmentRegionHeading,
  paneSwitchLabel,
  quizClosedTitle,
  quizNavItemLabel,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedTitle,
  quizPreviousLabel,
  quizQuestionHeading,
  quizReviewSwitchLabel,
  quizReviewWrongLabel,
  quizScoreLine,
  quizSendLabel,
  quizSummaryHeading,
  quizTabLabel,
  quizToFirstLabel,
  quizToSummaryLabel,
  takeQuizLabel,
} from "../lib/copy";
import { nodeCourseFs } from "../lib/course/node-fs";
import { readQuizFile } from "../lib/course/quiz-file";
import { findLesson } from "../lib/course/view";
import { lessonPath } from "../lib/routes";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { REPO_COURSE_ROOT, repoCourse, repoCourses } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { FragmentScanner, forbiddenFragments, fragmentsOf } from "./leak-fragments";

// Quiz checks in the browser (#36 design 15, #521 design 11): Q1-Q7 on the course's first quiz lesson, Q8 on a
// quiz-only lesson of seven-twenty. Each test signs up a fresh user, because a quiz send writes progress that the
// seeded user's other specs must never see (leak.spec.ts reads its pages). Creates users in the stack's
// database, so only on a disposable stack. The design shots are quiz-shots.spec.ts.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });

const LESSON_ID = "intro-models-effort";

interface QuizLesson {
  courseId: string;
  quiz: QuizFile;
  checkId: string;
  required: number;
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

async function openQuiz(page: Page, tab = "quiz"): Promise<void> {
  const address = await useOwnBucket(page);
  trackLoadFailures(page);
  await createConfirmedUser(page, address);
  await page.goto(`${lessonPath(lesson.courseId, LESSON_ID)}?tab=${tab}`);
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

/** The question view's footer button: "Далее", or "К отправке" on the last question. */
function footerButton(page: Page, name: string): Locator {
  return page.locator(".quiz-footer").getByRole("button", { name });
}

/**
 * Chooses, one question per view, the options of `pick` in quiz order, then presses "Далее" (or "К отправке" on
 * the last question), so it ends on the pre-send summary.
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
    await footerButton(page, index === total - 1 ? quizToSummaryLabel : quizNextLabel).click();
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

/** Presses "Отправить ответы" in the pre-send summary. */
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

test("Q1 a failed send from the keyboard shows the score in a ringed block and keeps the answers, with no explanation in the page", async ({
  page,
}) => {
  await openQuiz(page);
  await waitForQuiz(page);
  await answerAll(page, wrongPick);

  await sendByKeyboard(page);

  const result = page.getByRole("group", { name: ZERO_LINE });
  await expect(result).toBeFocused();
  await expectInsetRing(result);
  await expectIconColour(result, "--destructive");
  await expect(page.getByRole("heading", { level: 3, name: quizSummaryHeading })).toBeVisible();
  await page.getByRole("button", { name: quizToFirstLabel }).click();
  await expect(question(page, 0).getByRole("radio", { checked: true })).toHaveCount(1);
  expect([...explanations.scan(await page.content())]).toEqual([]);

  // AC127, #521 design 3: a load of an open quiz with a result shows question 1 under the result block.
  await page.reload();

  await expect(questionHeading(page, 0)).toBeVisible();
  await expect(page.getByRole("group", { name: ZERO_LINE })).toBeVisible();
  await expect(page.getByRole("heading", { name: quizSummaryHeading })).toHaveCount(0);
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
  await page.getByRole("tab", { name: checksTabLabel }).click();
  await expect(page.locator(`[data-check-row='${lesson.checkId}']`)).toContainText(
    checkStatusWords.closed,
  );
});

test("Q5 the quiz row's button selects Квиз, writes ?tab=quiz and focuses the quiz heading", async ({
  page,
}) => {
  await openQuiz(page, "checks");
  const row = page.locator(`[data-check-row='${lesson.checkId}']`);
  await waitForHydration(row, "checks tab hydrated");
  await row.click();

  await page
    .locator(`[data-check-row='${lesson.checkId}'] + div`)
    .getByRole("button", { name: takeQuizLabel })
    .click();

  await expect(page.getByRole("tab", { name: quizTabLabel })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tabpanel").getByRole("heading", { level: 2 })).toBeFocused();
  expect(new URL(page.url()).searchParams.get("tab")).toBe("quiz");
});

test("Q6 a reload of ?tab=quiz opens Квиз again", async ({ page }) => {
  await openQuiz(page);

  await page.reload();

  await expect(page.getByRole("tab", { name: quizTabLabel })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(questionHeading(page, 0)).toBeVisible();
});

// Q7 (AC126): after "Далее", "Назад" and a navigator question button, each pressed with the pane scrolled to its
// end, the strip sits at the top of the lesson scroll area and the focused heading shows whole below it. The
// control is focused without a scroll and pressed with the keyboard, because a Playwright click would first
// scroll it into view by its own rule and hide what the reveal did.

const STRIP_VIEWPORT_HEIGHT = 800;
const STRIP_WIDTHS = [375, 1440] as const;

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

function lessonScrollArea(page: Page): Locator {
  return page.locator('[data-pane="lesson"] > [data-slot="scroll-area"]');
}

interface StripPlacement {
  areaTop: number;
  areaBottom: number;
  stripTop: number;
  stripBottom: number;
  headingTop: number;
  headingBottom: number;
}

async function stripPlacement(page: Page): Promise<StripPlacement | null> {
  return page.evaluate(() => {
    const area = document.querySelector('[data-pane="lesson"] > [data-slot="scroll-area"]');
    const strip = document.querySelector('.quiz-progress[data-sticky="true"]');
    const heading = document.activeElement;
    if (!(area instanceof HTMLElement) || !(strip instanceof HTMLElement)) return null;
    if (!(heading instanceof HTMLElement)) return null;
    const [areaRect, stripRect, headingRect] = [area, strip, heading].map((element) =>
      element.getBoundingClientRect(),
    );
    if (areaRect === undefined || stripRect === undefined || headingRect === undefined) return null;
    return {
      areaTop: areaRect.top,
      areaBottom: areaRect.bottom,
      stripTop: stripRect.top,
      stripBottom: stripRect.bottom,
      headingTop: headingRect.top,
      headingBottom: headingRect.bottom,
    };
  });
}

/** Scrolls the lesson pane to its end, focuses `control` without a scroll and presses Enter. */
async function pressFromPaneEnd(page: Page, control: Locator, what: string): Promise<void> {
  const scrollTop = await lessonScrollArea(page).evaluate((area) => {
    area.scrollTop = area.scrollHeight - area.clientHeight;
    return area.scrollTop;
  });
  expect(scrollTop, `${what}: the lesson pane scrolls before the press`).toBeGreaterThan(0);
  await control.evaluate((element) => {
    if (element instanceof HTMLElement) element.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
}

async function expectHeadingBelowStrip(page: Page, heading: Locator, what: string): Promise<void> {
  await expect(heading, `${what}: the new heading is focused`).toBeFocused();
  const placement = await stripPlacement(page);
  if (placement === null)
    throw new Error(`${what}: no lesson scroll area, strip or focused heading`);
  expect(
    Math.abs(placement.stripTop - placement.areaTop),
    `${what}: the strip sits at the top of the lesson scroll area`,
  ).toBeLessThanOrEqual(1);
  expect(
    placement.headingTop,
    `${what}: the heading starts below the strip`,
  ).toBeGreaterThanOrEqual(placement.stripBottom);
  expect(placement.headingBottom, `${what}: the heading ends inside the pane`).toBeLessThanOrEqual(
    placement.areaBottom,
  );
}

for (const width of STRIP_WIDTHS) {
  test(`Q7-${width}: a view change from the end of the pane shows the strip at the top and the heading below it`, async ({
    browser,
  }) => {
    const total = lesson.quiz.questions.length;
    await freshPage(
      browser,
      width,
      `${lessonPath(lesson.courseId, LESSON_ID)}?tab=quiz`,
      async (page) => {
        await waitForQuiz(page);

        await pressFromPaneEnd(page, footerButton(page, quizNextLabel), `${width} Далее`);
        await expectHeadingBelowStrip(page, questionHeading(page, 1), `${width} Далее`);

        await pressFromPaneEnd(page, footerButton(page, quizPreviousLabel), `${width} Назад`);
        await expectHeadingBelowStrip(page, questionHeading(page, 0), `${width} Назад`);

        const lastItem = page
          .getByRole("group", { name: quizNavigatorTitle, exact: true })
          .getByRole("button", { name: quizNavItemLabel(total, false, false), exact: true });
        await pressFromPaneEnd(page, lastItem, `${width} navigator`);
        await expectHeadingBelowStrip(page, questionHeading(page, total - 1), `${width} navigator`);
      },
    );
  });
}

// Q8 (AC131): a quiz-only lesson has no environment, a "Проверка" region holding only "Пройти квиз" that leaves
// once Квиз is selected, and the navigator as a rail at 1440. The learner sends nothing here, so the page holds no
// explanation before and after the quiz shows.

const EXAM_COURSE_ID = "seven-twenty";
const EXAM_LESSON_ID = "ccd-exam-format";

async function examQuizLesson(): Promise<{ quiz: QuizFile }> {
  const course = (await repoCourses()).find((candidate) => candidate.id === EXAM_COURSE_ID);
  const found = course === undefined ? undefined : findLesson(course, EXAM_LESSON_ID);
  if (found === undefined || found.node.lesson.workspace !== undefined) {
    throw new Error(`${EXAM_COURSE_ID} has no visible quiz-only lesson ${EXAM_LESSON_ID}`);
  }
  return { quiz: await readQuizFile(nodeCourseFs, REPO_COURSE_ROOT, found.node.dir) };
}

const examLesson = await examQuizLesson();
const examFragments = examLesson.quiz.questions
  .flatMap((question) => fragmentsOf(question.explanation))
  .filter((fragment) => forbiddenSet.has(fragment));
if (examFragments.length === 0) {
  throw new Error(
    `${EXAM_LESSON_ID} has no forbidden explanation fragment: Q8's scans could not fail`,
  );
}
const examExplanations = new FragmentScanner(examFragments);
// The rail needs a 64rem (1024px) quiz: proto.css's container query.
const RAIL_MIN_QUIZ_WIDTH = 1024;

for (const width of STRIP_WIDTHS) {
  test(`Q8-${width}: a quiz-only lesson has no environment, its Проверка region leaves on Квиз, and the navigator is a rail at 1440`, async ({
    browser,
  }) => {
    const total = examLesson.quiz.questions.length;
    await freshPage(browser, width, lessonPath(EXAM_COURSE_ID, EXAM_LESSON_ID), async (page) => {
      const takeQuiz = page
        .getByRole("region", { name: checkRegionHeading })
        .getByRole("button", { name: takeQuizLabel });
      await waitForHydration(takeQuiz, "quiz-only lesson hydrated");
      expect([...examExplanations.scan(await page.content())]).toEqual([]);
      await expect(page.getByRole("region", { name: environmentRegionHeading })).toHaveCount(0);
      await expect(page.getByRole("region")).toHaveCount(2);
      await expect(page.getByRole("tablist", { name: paneSwitchLabel })).toHaveCount(0);

      await takeQuiz.click();

      await expect(page.getByRole("tab", { name: quizTabLabel })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.getByRole("tabpanel").getByRole("heading", { level: 2 })).toBeFocused();
      expect(new URL(page.url()).searchParams.get("tab")).toBe("quiz");
      await expect(page.getByRole("region", { name: checkRegionHeading })).toHaveCount(0);
      await expect(page.getByRole("region")).toHaveCount(1);
      await expect(
        page.getByRole("heading", { level: 3, name: quizQuestionHeading(1, total) }),
      ).toBeVisible();
      expect([...examExplanations.scan(await page.content())]).toEqual([]);

      const card = await page.locator("#quiz-question-view").boundingBox();
      const nav = await page
        .getByRole("group", { name: quizNavigatorTitle, exact: true })
        .boundingBox();
      if (card === null || nav === null)
        throw new Error(`${width}: no question card or navigator box`);
      if (width === 375) {
        expect(nav.y, "375: the navigator is under the question").toBeGreaterThanOrEqual(
          card.y + card.height,
        );
        return;
      }
      const quizWidth = await page.locator(".quiz").evaluate((quiz) => quiz.clientWidth);
      expect(
        nav.x,
        `1440: the navigator is a rail right of the question (quiz ${quizWidth}px wide, the rail needs ${RAIL_MIN_QUIZ_WIDTH})`,
      ).toBeGreaterThan(card.x + card.width);
    });
  });
}
