import type { QuizFile } from "@academy/lesson-schema/schema";
import { expect, type Locator, type Page } from "@playwright/test";
import { quizQuestionHeading, quizRetryLabel, quizVerdictLabel, runChecksLabel } from "../lib/copy";

// The quiz step of an ordinary quiz as a learner drives it (design/pages/lesson-quiz): one question on
// the page, checked at once by the button that then carries the verdict and goes on.

type Question = QuizFile["questions"][number];
export type OptionPick = (question: Question, index: number) => string[];

class QuizPageSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizPageSetupError";
  }
}

export const rightPick: OptionPick = (question) => [...question.correct];

/** The first option outside the correct set. */
export const wrongPick: OptionPick = (question) => {
  const wrong = question.options.find((option) => !question.correct.includes(option.id));
  if (wrong === undefined)
    throw new QuizPageSetupError(`question ${question.id} has no wrong option`);
  return [wrong.id];
};

/** Wrong on the questions of `wrongIndexes` (0-based) and right on every other. */
export function pickWrongAt(...wrongIndexes: number[]): OptionPick {
  return (question, index) =>
    (wrongIndexes.includes(index) ? wrongPick : rightPick)(question, index);
}

function questionAt(quiz: QuizFile, index: number): Question {
  const question = quiz.questions[index];
  if (question === undefined) throw new QuizPageSetupError(`the quiz has no question ${index + 1}`);
  return question;
}

/** The heading of question `index` (0-based). */
export function ordinaryHeading(page: Page, quiz: QuizFile, index: number): Locator {
  return page.getByRole("heading", {
    level: 2,
    name: quizQuestionHeading(index + 1, quiz.questions.length),
    exact: true,
  });
}

/** The option controls of the question on the page, or only the chosen ones. */
export function optionControls(page: Page, question: Question, isChosenOnly = false): Locator {
  const role = question.type === "multiple" ? "checkbox" : "radio";
  const card = page.locator(".quiz-question");
  return isChosenOnly ? card.getByRole(role, { checked: true }) : card.getByRole(role);
}

/** "Проверить" of the question on the page. */
export function checkButton(page: Page): Locator {
  return page.locator(".quiz-question").getByRole("button", { name: runChecksLabel, exact: true });
}

/** "Пройти заново" where the width shows it: the rail or the step header. */
export function restartButton(page: Page): Locator {
  return page.getByRole("button", { name: quizRetryLabel, exact: true });
}

export async function chooseOptions(
  page: Page,
  question: Question,
  optionIds: readonly string[],
): Promise<void> {
  for (const optionId of optionIds) {
    const position = question.options.findIndex((option) => option.id === optionId);
    if (position === -1)
      throw new QuizPageSetupError(`question ${question.id} has no option ${optionId}`);
    await optionControls(page, question).nth(position).click();
  }
}

function isRight(question: Question, optionIds: readonly string[]): boolean {
  return (
    optionIds.length === question.correct.length &&
    optionIds.every((optionId) => question.correct.includes(optionId))
  );
}

/**
 * Answers question `index`, which must be on the page, and presses "Проверить". Returns the button with the
 * expected verdict, still focused.
 */
export async function checkQuestion(
  page: Page,
  quiz: QuizFile,
  index: number,
  pick: OptionPick,
): Promise<Locator> {
  const question = questionAt(quiz, index);
  await expect(ordinaryHeading(page, quiz, index)).toBeVisible();
  const optionIds = pick(question, index);
  await chooseOptions(page, question, optionIds);
  await checkButton(page).click();
  const verdict = page.locator(".quiz-question").getByRole("button", {
    name: quizVerdictLabel(isRight(question, optionIds), index === quiz.questions.length - 1),
    exact: true,
  });
  await expect(verdict).toBeFocused();
  return verdict;
}

/**
 * The second click of a double click on `button`. `dblclick` sends both at once, before the server's
 * answer, so it never meets the verdict; here the caller waits for the verdict in between.
 */
export async function pressAsSecondClick(page: Page, button: Locator): Promise<void> {
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (box === null) throw new QuizPageSetupError("the button to press is not drawn");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

/** Answers from question `from` (0-based) to the last and goes on after each, so it ends on the result. */
export async function answerQuiz(
  page: Page,
  quiz: QuizFile,
  pick: OptionPick,
  from = 0,
): Promise<void> {
  for (let index = from; index < quiz.questions.length; index += 1) {
    const verdict = await checkQuestion(page, quiz, index, pick);
    await verdict.click();
  }
}
