import { mkdirSync } from "node:fs";
import path from "node:path";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { requiredCorrect } from "@academy/lesson-schema/schema";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  checkStatusWords,
  checksTabLabel,
  quizClosedTitle,
  quizNextLabel,
  quizPassedTitle,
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
import { REPO_COURSE_ROOT, repoCourse } from "./course";
import { createConfirmedUser, trackLoadFailures, useOwnBucket, waitForHydration } from "./fixtures";
import { FragmentScanner, forbiddenFragments, fragmentsOf } from "./leak-fragments";

// Quiz checks in the browser (#36 design 15): Q1-Q6 on the course's first quiz lesson. Each test signs up
// a fresh user, because a quiz send writes progress that the seeded user's other specs must never see
// (leak.spec.ts reads its pages). Creates users in the stack's database, so only on a disposable stack.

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

// Written only when E2E_DESIGN_SHOTS_DIR names an absolute directory; CI never sets it.
const shotsVariable = process.env.E2E_DESIGN_SHOTS_DIR;
const shotsDir =
  shotsVariable !== undefined && path.isAbsolute(shotsVariable)
    ? path.join(shotsVariable, "quiz")
    : undefined;

async function shot(page: Page, name: string): Promise<void> {
  if (shotsDir === undefined) return;
  mkdirSync(shotsDir, { recursive: true });
  await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: true });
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

async function waitForQuiz(page: Page): Promise<void> {
  await waitForHydration(footerButton(page, quizNextLabel), "quiz hydrated");
}

const ZERO_LINE = quizScoreLine(0, lesson.quiz.questions.length, lesson.required);

test("Q1 a failed send shows the score and keeps the answers, with no explanation in the page", async ({
  page,
}) => {
  await openQuiz(page);
  await waitForQuiz(page);
  await answerAll(page, wrongPick);

  await send(page);

  const result = page.getByRole("group", { name: ZERO_LINE });
  await expect(result).toBeFocused();
  await expect(page.getByRole("heading", { level: 3, name: quizSummaryHeading })).toBeVisible();
  await page.getByRole("button", { name: quizToFirstLabel }).click();
  await expect(question(page, 0).getByRole("radio", { checked: true })).toHaveCount(1);
  expect([...explanations.scan(await page.content())]).toEqual([]);
  await shot(page, "quiz-failed");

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
  await shot(page, "quiz");
});

test("Q3 a pass shows the review with the explanations", async ({ page }) => {
  await openQuiz(page);
  await waitForQuiz(page);
  // Wrong on question 1 only: the pass still needs every other question right (K is 5 of 6).
  await answerAll(page, (index) => (index === 0 ? wrongPick(index) : rightPick(index)));

  await send(page);

  await expect(page.getByRole("group", { name: quizPassedTitle })).toBeFocused();
  await expect(page.getByRole("button", { name: quizSendLabel })).toHaveCount(0);
  await expect(
    page
      .getByRole("group", { name: quizReviewSwitchLabel })
      .getByRole("radio", { name: quizReviewWrongLabel(1) }),
  ).toHaveAttribute("aria-checked", "true");
  // The scanner that finds nothing before a pass finds the explanations now: Q1 and Q2 can fail.
  expect(explanations.scan(await page.content()).size).toBeGreaterThan(0);
  await shot(page, "quiz-passed");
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
  await shot(page, "quiz-closed");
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
