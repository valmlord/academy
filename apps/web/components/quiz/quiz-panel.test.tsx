import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StepStateProvider } from "@/components/lesson-steps/step-state-context";
import { checkboxControlClassName } from "@/components/ui/checkbox";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { radioControlClassName } from "@/components/ui/radio-group";
import {
  quizAnswerAndExplanationLabel,
  quizErrorEntry,
  quizExactSetNote,
  quizFlaggedListTitle,
  quizFlagLabel,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedTitle,
  quizPickLine,
  quizPreviousLabel,
  quizQuestionHeading,
  quizQuestionMessages,
  quizRefusedTitle,
  quizRestartAfterSendReason,
  quizRetryLabel,
  quizRetryLine,
  quizReviewAllLabel,
  quizReviewSwitchLabel,
  quizReviewWrongLabel,
  quizScoreLine,
  quizSendErrorTitle,
  quizSendingLabel,
  quizSendLabel,
  quizSummaryHeading,
  quizToSummaryLabel,
  quizUnansweredListTitle,
  quizUnansweredTitle,
  quizYourAnswerMark,
  signInAgainFirstReason,
} from "@/lib/copy";
import { type QuizAnswer, type QuizView, toQuizView } from "@/lib/quiz/view";
import { type QuizProgress, type QuizRecord, quizViewData } from "@/lib/quiz/view-data";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { type QuestionSpec, quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { QuizPanel } from "./quiz-panel";
import { RestartQuizRow } from "./restart-quiz-row";
import { type ExamQuiz, type SendQuizAnswers, useQuizSession } from "./use-quiz-session";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
// A send answered or refused calls the router's refresh (#608), so each test counts its calls from zero.
beforeEach(() => {
  refresh.mockClear();
});

// QP (#36 design 6.0, #521 design 11, #531): the quiz panel on the exam screen, one question per
// view with the navigator stacked under it and the pre-send summary, and the review both modes share.
// The ordinary mode, the load error and the step around the panel are quiz-step.test.tsx's.

const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);
// Question 2 is a multiple one: its group has the note and the pick line.
const MIXED = quizOf([{ correct: ["a"] }, { type: "multiple", correct: ["a", "b"] }]);
// passScore 0.8 of two questions needs both right.
const CHECK = quizCheckOf(0.8, 3);
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const FAILED_ONCE: QuizProgress = { failedCount: 1, hasPassed: false, isClosed: false };
const PASSED: QuizProgress = { failedCount: 0, hasPassed: true, isClosed: false };
const HALF = { q1: ["a"], q2: ["a"] };
// Three questions at passScore 0.5 need two right, so a pass can carry one wrong answer.
const THREE = quizOf([{ correct: ["a"] }, { correct: ["b"] }, { correct: ["c"] }]);
const HALF_CHECK = quizCheckOf(0.5, 3);
const FIRST: QuizRecord = { attemptNumber: 1, answers: HALF, correctCount: 1, questionCount: 2 };
const HEADING_1 = quizQuestionHeading(1, 2);
const HEADING_2 = quizQuestionHeading(2, 2);

interface ReviewControlCase {
  name: string;
  question: QuestionSpec;
  chosen: string[];
  controlClassName: string;
  expected: string[];
}

function answered(progress: QuizProgress, record: QuizRecord): QuizAnswer {
  return { kind: "answered", view: toQuizView(quizViewData(QUIZ, CHECK, progress, record)) };
}

// The server picks the exam only above QUIZ_EXAM_SCREEN_ABOVE questions; the panel is always one, so
// two questions are enough here.
function ExamPanel({ quiz }: { quiz: ExamQuiz }): ReactElement {
  const session = useQuizSession(quiz);
  return <QuizPanel title={quiz.title} session={session} rulesNote={null} />;
}

function renderQuiz(
  send: SendQuizAnswers,
  initial: QuizView = toQuizView(quizViewData(QUIZ, CHECK, OPEN, null)),
): void {
  const quiz: ExamQuiz = {
    courseId: "c",
    lessonId: "l",
    title: "Quiz title",
    initial,
    send,
    read: vi.fn(async () => ({ mode: "exam" as const, view: initial })),
  };
  render(
    <StepStateProvider initialQuizState={initial.state} initialRestart={{ disabledReason: null }}>
      <RestartQuizRow />
      <ExamPanel quiz={quiz} />
    </StepStateProvider>,
  );
}

/** The exam's "Пройти заново", which stands outside the panel and waits for a send. */
function expectRestartDisabled(): void {
  const restart = screen.getByRole("button", { name: quizRetryLabel });
  expect(restart).toHaveAttribute("aria-disabled", "true");
  expect(restart).toHaveAccessibleDescription(quizRestartAfterSendReason);
}

/** The shown question's group: exactly one is rendered. */
function shownGroup(): HTMLElement {
  return screen.getByRole("radiogroup");
}

function pick(optionText: string): void {
  const radio = within(shownGroup())
    .getAllByRole("radio")
    .find((element) => element.closest("label")?.textContent === optionText);
  if (radio === undefined) throw new Error(`no option ${optionText}`);
  fireEvent.click(radio);
}

function check(optionText: string): void {
  const group = screen.getByRole("group", { name: HEADING_2 });
  const box = within(group)
    .getAllByRole("checkbox")
    .find((element) => element.closest("label")?.textContent === optionText);
  if (box === undefined) throw new Error(`no option ${optionText}`);
  fireEvent.click(box);
}

/** The texts of the elements an element's aria-describedby names, in that order. */
function describedTexts(element: HTMLElement): (string | null | undefined)[] {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);
}

function checkedTexts(): (string | null | undefined)[] {
  return Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"]')).map(
    (radio) => radio.closest("label")?.textContent,
  );
}

function navigator(): HTMLElement {
  return screen.getByRole("group", { name: quizNavigatorTitle });
}

function navNames(): string[] {
  return within(navigator())
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent ?? "");
}

/** A button of the question footer, not the navigator's. */
function footerButton(name: string): HTMLElement {
  const footer = document.querySelector(".quiz-footer");
  if (!(footer instanceof HTMLElement)) throw new Error("no question footer");
  return within(footer).getByRole("button", { name });
}

async function press(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

/** Answers question 1 with `first` and question 2 with `second`, ending on the summary. */
async function answerBoth(first: string, second: string): Promise<void> {
  pick(first);
  await press(footerButton(quizNextLabel));
  pick(second);
  await press(footerButton(quizToSummaryLabel));
}

async function pressSend(): Promise<void> {
  await press(screen.getByRole("button", { name: quizSendLabel }));
}

describe("QuizPanel views and navigation", () => {
  it("QP-views shows one question per view, with no previous-question button on question 1 and К отправке on the last", async () => {
    renderQuiz(vi.fn<SendQuizAnswers>());

    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 3, name: HEADING_1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: quizPreviousLabel })).toBeNull();
    expect(screen.getAllByRole("button", { name: quizToSummaryLabel })).toHaveLength(1);

    await press(footerButton(quizNextLabel));

    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 3, name: HEADING_2 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: quizPreviousLabel })).toBeInTheDocument();
    expect(footerButton(quizToSummaryLabel)).toBeInTheDocument();
  });

  it("QP-next-focus the next-question button shows question 2 and focuses its heading", async () => {
    renderQuiz(vi.fn<SendQuizAnswers>());

    await press(footerButton(quizNextLabel));

    expect(screen.getByRole("heading", { level: 3, name: HEADING_2 })).toHaveFocus();
  });

  it("QP-nav-keys makes the navigator one Tab stop whose arrows move focus only, and К отправке opens the summary from question 1", async () => {
    renderQuiz(vi.fn<SendQuizAnswers>());
    const items = within(navigator()).getAllByRole("button");
    expect(items.map((item) => item.tabIndex)).toEqual([0, -1, -1]);
    const [first, second, toSummary] = items;
    if (first === undefined || second === undefined || toSummary === undefined) {
      throw new Error("navigator items missing");
    }
    first.focus();

    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(second).toHaveFocus();
    expect(screen.getByRole("heading", { level: 3, name: HEADING_1 })).toBeInTheDocument();
    fireEvent.keyDown(second, { key: "Home" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "End" });
    expect(toSummary).toHaveFocus();
    // Enter on a native button is its click.
    await press(toSummary);

    expect(screen.getByRole("heading", { level: 3, name: quizSummaryHeading })).toHaveFocus();
    expect(within(navigator()).getByRole("button", { name: quizToSummaryLabel })).toHaveAttribute(
      "tabindex",
      "0",
    );
  });

  it("QP-summary-nav the previous-question button in the summary shows the last question and a navigator button its own, each focusing the heading", async () => {
    renderQuiz(vi.fn<SendQuizAnswers>());
    await press(within(navigator()).getByRole("button", { name: quizToSummaryLabel }));
    expectRestartDisabled();

    await press(screen.getByRole("button", { name: quizPreviousLabel }));
    expect(screen.getByRole("heading", { level: 3, name: HEADING_2 })).toHaveFocus();

    await press(within(navigator()).getByRole("button", { name: quizToSummaryLabel }));
    await press(within(navigator()).getByRole("button", { name: "Вопрос 1, без ответа" }));
    expect(screen.getByRole("heading", { level: 3, name: HEADING_1 })).toHaveFocus();
  });

  it("QP-flag marks the question in the navigator and the summary and sends no flag", async () => {
    const send = vi.fn<SendQuizAnswers>(() => new Promise<QuizAnswer>(() => {}));
    renderQuiz(send);
    const toggle = screen.getByRole("button", { name: quizFlagLabel });

    await press(toggle);

    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(navNames()).toContain("Вопрос 1, без ответа, отмечен");
    await answerBoth("Option A", "Option B");
    const flagged = screen.getByRole("list", { name: quizFlaggedListTitle(1) });
    expect(within(flagged).getByRole("button", { name: HEADING_1 })).toBeInTheDocument();
    await pressSend();
    expect(send).toHaveBeenCalledWith("c", "l", {
      attemptNumber: 1,
      answers: { q1: ["a"], q2: ["b"] },
    });
  });

  it("QP-flags-cleared unflags every question after an answered send of an open quiz", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(FAILED_ONCE, FIRST));
    renderQuiz(send);
    await press(screen.getByRole("button", { name: quizFlagLabel }));
    await answerBoth("Option A", "Option A");

    await pressSend();

    await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    expect(screen.queryByText(/Отмечены/)).toBeNull();
    expect(navNames().filter((name) => name.includes(", отмечен"))).toEqual([]);
  });

  it("QP-lock keeps the view while a send is pending: the previous-question button, navigator items and entries are aria-disabled and do nothing", async () => {
    const send = vi.fn<SendQuizAnswers>(() => new Promise<QuizAnswer>(() => {}));
    renderQuiz(send);
    await press(screen.getByRole("button", { name: quizFlagLabel }));
    await answerBoth("Option A", "Option B");

    await pressSend();

    const back = screen.getByRole("button", { name: quizPreviousLabel });
    const entry = within(screen.getByRole("list", { name: quizFlaggedListTitle(1) })).getByRole(
      "button",
    );
    const items = within(navigator()).getAllByRole("button");
    for (const control of [back, entry, ...items]) {
      expect(control).toHaveAttribute("aria-disabled", "true");
    }
    for (const control of [back, entry, ...items]) {
      await press(control);
      // A query, not a get: a failing get prints the role tree of the whole panel, which takes minutes.
      expect(screen.queryByRole("heading", { level: 3, name: quizSummaryHeading })).not.toBeNull();
    }
  });
});

describe("QuizPanel exam screen layout", () => {
  it("QP-stacked puts the navigator after the question column in one body, its title in the navigator head", () => {
    renderQuiz(vi.fn<SendQuizAnswers>());

    const body = document.querySelector(".quiz-body");
    const children = Array.from(body?.children ?? []).map((child) => child.className);
    expect(children).toEqual(["quiz-main", "quiz-nav"]);
    expect(
      document.querySelector(".quiz-nav > .quiz-nav-head > .quiz-nav-title"),
    ).toHaveTextContent(quizNavigatorTitle);
    expect(document.querySelector(".quiz-main > .quiz-progress")).not.toBeNull();
  });
});

describe("QuizPanel sends from the summary", () => {
  it("QP-second-attempt keeps the answers and sends the next attempt number, then shows the passed review", async () => {
    const send = vi
      .fn<SendQuizAnswers>()
      .mockResolvedValueOnce(answered(FAILED_ONCE, FIRST))
      .mockResolvedValueOnce(
        answered(
          { failedCount: 1, hasPassed: true, isClosed: false },
          {
            attemptNumber: 2,
            answers: { q1: ["a"], q2: ["b"] },
            correctCount: 2,
            questionCount: 2,
          },
        ),
      );
    renderQuiz(send);
    await answerBoth("Option A", "Option A");
    await pressSend();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    await press(screen.getByRole("button", { name: quizRetryLabel }));
    expect(checkedTexts()).toEqual(["Option A"]);
    await press(footerButton(quizNextLabel));
    pick("Option B");
    await press(footerButton(quizToSummaryLabel));
    await pressSend();
    expect(send).toHaveBeenLastCalledWith("c", "l", {
      attemptNumber: 2,
      answers: { q1: ["a"], q2: ["b"] },
    });
    await screen.findByRole("group", { name: quizPassedTitle });

    expect(screen.getByText("Explanation 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: quizSendLabel })).toBeNull();
    expect(screen.queryByRole("group", { name: quizNavigatorTitle })).toBeNull();
  });

  it("QP-blocked sends nothing with a question unanswered, focuses the error summary in Перед отправкой, and its entry focuses the first option with nothing checked", async () => {
    const send = vi.fn<SendQuizAnswers>();
    renderQuiz(send);
    pick("Option B");
    await press(within(navigator()).getByRole("button", { name: quizToSummaryLabel }));
    expect(screen.getByRole("list", { name: quizUnansweredListTitle(1) })).toBeInTheDocument();

    await pressSend();

    expect(send).not.toHaveBeenCalled();
    const summary = screen.getByRole("group", { name: quizUnansweredTitle(1) });
    expect(summary).toHaveFocus();
    expect(screen.getByRole("region", { name: quizSummaryHeading })).toContainElement(summary);
    expect(screen.queryByRole("list", { name: quizUnansweredListTitle(1) })).toBeNull();
    await press(within(summary).getByRole("button", { name: quizErrorEntry(2, 2, "single") }));
    const group = shownGroup();
    expect(group).toHaveAccessibleName(HEADING_2);
    expect(within(group).getAllByRole("radio")[0]).toHaveFocus();
    expect(checkedTexts()).toEqual([]);
    expect(describedTexts(group)).toContain(quizQuestionMessages.single);
  });

  it("QP-blocked-gone drops the error summary and the messages once all are answered, and an answer taken back does not bring them back", async () => {
    renderQuiz(vi.fn<SendQuizAnswers>(), toQuizView(quizViewData(MIXED, CHECK, OPEN, null)));
    pick("Option A");
    await press(within(navigator()).getByRole("button", { name: quizToSummaryLabel }));
    await pressSend();
    await press(screen.getByRole("button", { name: quizErrorEntry(2, 2, "multiple") }));
    expect(screen.getByText(quizQuestionMessages.multiple)).toBeInTheDocument();

    check("Option A");
    expect(screen.queryByText(quizQuestionMessages.multiple)).toBeNull();
    check("Option A");

    expect(screen.queryByText(quizQuestionMessages.multiple)).toBeNull();
    await press(within(navigator()).getByRole("button", { name: quizToSummaryLabel }));
    expect(screen.queryByRole("group", { name: quizUnansweredTitle(1) })).toBeNull();
    expect(screen.getByRole("list", { name: quizUnansweredListTitle(1) })).toBeInTheDocument();
  });

  it("QP-describedby describes a multiple group by prompt, note, pick line and message, in that order", async () => {
    renderQuiz(vi.fn<SendQuizAnswers>(), toQuizView(quizViewData(MIXED, CHECK, OPEN, null)));
    pick("Option A");
    await press(within(navigator()).getByRole("button", { name: quizToSummaryLabel }));
    await pressSend();
    await press(screen.getByRole("button", { name: quizErrorEntry(2, 2, "multiple") }));
    const group = screen.getByRole("group", { name: HEADING_2 });

    expect(describedTexts(group)).toEqual([
      "Prompt 2",
      quizExactSetNote,
      quizPickLine(0),
      quizQuestionMessages.multiple,
    ]);
    check("Option B");
    expect(describedTexts(screen.getByRole("group", { name: HEADING_2 }))).toEqual([
      "Prompt 2",
      quizExactSetNote,
      quizPickLine(1),
    ]);
  });

  it("keeps one button element while sending: it reads the busy label and stays focused", async () => {
    const send = vi.fn<SendQuizAnswers>(() => new Promise<QuizAnswer>(() => {}));
    renderQuiz(send);
    await answerBoth("Option A", "Option B");
    const button = screen.getByRole("button", { name: quizSendLabel });

    await pressSend();

    const busy = screen.getByRole("button", { name: quizSendingLabel });
    expect(busy).toBe(button);
    expect(busy).toHaveFocus();
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveAttribute("aria-disabled", "true");
  });

  it("QP-failed focuses the result block named by the score, keeps the summary under it, and the retry button shows question 1", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(FAILED_ONCE, FIRST));
    renderQuiz(send);
    await answerBoth("Option A", "Option A");

    await pressSend();

    const result = await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    await waitFor(() => expect(result).toHaveFocus());
    const summary = screen.getByRole("region", { name: quizSummaryHeading });
    expect(result.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(within(result).getByText(quizRetryLine)).toBeInTheDocument();
    expect(within(result).queryByRole("button")).toBeNull();
    await press(screen.getByRole("button", { name: quizRetryLabel }));
    expect(screen.getByRole("heading", { level: 3, name: HEADING_1 })).toHaveFocus();
    expect(checkedTexts()).toEqual(["Option A"]);
  });

  it("QP-retry makes the send secondary after a failed attempt", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(FAILED_ONCE, FIRST));
    renderQuiz(send);
    await answerBoth("Option A", "Option A");

    await pressSend();

    await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    expect(screen.getByRole("button", { name: quizSendLabel })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
  });

  it("QP-refused focuses the refusal and shows no retry line", async () => {
    const view = toQuizView(quizViewData(QUIZ, CHECK, FAILED_ONCE, FIRST));
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce({ kind: "refused", view });
    renderQuiz(send);
    await answerBoth("Option A", "Option A");

    await pressSend();

    const refusal = await screen.findByRole("group", { name: quizRefusedTitle });
    await waitFor(() => expect(refusal).toHaveFocus());
    expect(screen.queryByText(quizRetryLine)).toBeNull();
    expectRestartDisabled();
  });

  it("QP-send-error focuses the send error in the summary and keeps the answers", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce({ kind: "failed" });
    renderQuiz(send);
    await answerBoth("Option A", "Option B");

    await pressSend();

    const error = await screen.findByRole("group", { name: quizSendErrorTitle });
    await waitFor(() => expect(error).toHaveFocus());
    expect(screen.getByRole("region", { name: quizSummaryHeading })).toContainElement(error);
    await press(within(navigator()).getByRole("button", { name: "Вопрос 2, отвечен" }));
    expect(checkedTexts()).toEqual(["Option B"]);
  });

  it("QP-401 keeps the answers after a send answered unauthenticated and sends nothing more", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValue({ kind: "unauthenticated" });
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    try {
      renderQuiz(send);
      await answerBoth("Option A", "Option B");

      await pressSend();

      await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
      const button = screen.getByRole("button", { name: quizSendLabel });
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAccessibleDescription(signInAgainFirstReason);
      await pressSend();
      expect(send).toHaveBeenCalledTimes(1);
      expect(navNames()).toEqual(["Вопрос 1, отвечен", "Вопрос 2, отвечен", quizToSummaryLabel]);
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    }
  });
});

describe("QuizPanel and a repeated press on the send button (#803)", () => {
  /** jsdom clicks nothing on a key: like a browser, Enter clicks unless its keydown was prevented. */
  async function pressEnter(
    button: HTMLElement,
    { isRepeat }: { isRepeat: boolean },
  ): Promise<void> {
    await act(async () => {
      const isAllowed = fireEvent.keyDown(button, { key: "Enter", repeat: isRepeat });
      if (isAllowed) fireEvent.click(button, { detail: 0 });
    });
  }

  /** An exam with one failed attempt behind it, on the summary with the answers kept. */
  async function failOnce(): Promise<{ send: SendQuizAnswers; result: HTMLElement }> {
    const send = vi.fn<SendQuizAnswers>(async () => answered(FAILED_ONCE, FIRST));
    renderQuiz(send);
    await answerBoth("Option A", "Option A");
    await pressSend();
    const result = await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    await waitFor(() => expect(result).toHaveFocus());
    return { send, result };
  }

  function sendButton(): HTMLElement {
    return screen.getByRole("button", { name: quizSendLabel });
  }

  it("QP-double-click sends nothing more and leaves focus on the result when the second click lands after a failed send", async () => {
    const { send, result } = await failOnce();

    await act(async () => {
      fireEvent.click(sendButton(), { detail: 2 });
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(result).toHaveFocus();
  });

  it("QP-double-click-focus keeps the browser from focusing the send button on a repeated mouse press only", async () => {
    await failOnce();

    // fireEvent answers false when the default action, here the focus, was prevented.
    expect(fireEvent.mouseDown(sendButton(), { detail: 1 })).toBe(true);
    expect(fireEvent.mouseDown(sendButton(), { detail: 2 })).toBe(false);
  });

  it("QP-held-enter sends nothing more on the repeats of a held Enter", async () => {
    const { send } = await failOnce();

    await pressEnter(sendButton(), { isRepeat: true });

    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: "a single click",
      pressOnce: async (button: HTMLElement) => {
        await act(async () => {
          fireEvent.click(button, { detail: 1 });
        });
      },
    },
    {
      name: "a single Enter",
      pressOnce: (button: HTMLElement) => pressEnter(button, { isRepeat: false }),
    },
  ])("QP-single-press sends the next attempt once on $name", async ({ pressOnce }) => {
    const { send } = await failOnce();

    await pressOnce(sendButton());

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith("c", "l", { attemptNumber: 2, answers: HALF });
  });
});

describe("QuizPanel refreshes the page after a send (#608)", () => {
  it.each([
    {
      outcome: "a failed attempt",
      answer: answered(FAILED_ONCE, FIRST),
      name: quizScoreLine(1, 2, 2),
    },
    {
      outcome: "a refusal",
      answer: {
        kind: "refused",
        view: toQuizView(quizViewData(QUIZ, CHECK, FAILED_ONCE, FIRST)),
      } satisfies QuizAnswer,
      name: quizRefusedTitle,
    },
  ])(
    "QP-refresh refreshes the page once after a send answered with $outcome, after its result block is shown",
    async ({ answer, name }) => {
      let resolveSend: (answer: QuizAnswer) => void = () => undefined;
      const send = vi.fn<SendQuizAnswers>(
        () =>
          new Promise<QuizAnswer>((resolve) => {
            resolveSend = resolve;
          }),
      );
      renderQuiz(send);
      await answerBoth("Option A", "Option A");

      await pressSend();
      expect(refresh).not.toHaveBeenCalled();
      await act(async () => {
        resolveSend(answer);
      });

      const result = await screen.findByRole("group", { name });
      await waitFor(() => expect(result).toHaveFocus());
      expect(refresh).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { outcome: "answered failed", send: vi.fn<SendQuizAnswers>(async () => ({ kind: "failed" })) },
    {
      outcome: "answered invalid",
      send: vi.fn<SendQuizAnswers>(async () => ({ kind: "invalid" })),
    },
    {
      outcome: "that was rejected",
      send: vi.fn<SendQuizAnswers>(async () => {
        throw new Error("network");
      }),
    },
  ])("QP-no-refresh does not refresh the page after a send $outcome", async ({ send }) => {
    renderQuiz(send);
    await answerBoth("Option A", "Option B");

    await pressSend();

    await screen.findByRole("group", { name: quizSendErrorTitle });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("QP-no-refresh does not refresh the page after a send answered unauthenticated", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce({ kind: "unauthenticated" });
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    try {
      renderQuiz(send);
      await answerBoth("Option A", "Option B");

      await pressSend();

      await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    }
  });
});

describe("QuizPanel on load", () => {
  it("QP-load-result shows question 1 under the result block on a load of an open quiz with a result", () => {
    const record: QuizRecord = {
      attemptNumber: 1,
      answers: { q1: ["b"], q2: ["a"] },
      correctCount: 0,
      questionCount: 2,
    };
    renderQuiz(
      vi.fn<SendQuizAnswers>(),
      toQuizView(quizViewData(QUIZ, CHECK, FAILED_ONCE, record)),
    );

    const heading = screen.getByRole("heading", { level: 3, name: HEADING_1 });
    expect(screen.queryByRole("heading", { name: quizSummaryHeading })).toBeNull();
    const result = screen.getByRole("group", { name: quizScoreLine(0, 2, 2) });
    expect(result.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(checkedTexts()).toEqual(["Option B"]);
    expect(navNames().filter((name) => name.includes(", отмечен"))).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });
});

describe("QuizPanel review and score", () => {
  function renderPassed(answers: Record<string, string[]>, correctCount: number): void {
    const record: QuizRecord = { attemptNumber: 1, answers, correctCount, questionCount: 3 };
    renderQuiz(
      vi.fn<SendQuizAnswers>(),
      toQuizView(quizViewData(THREE, HALF_CHECK, PASSED, record)),
    );
  }

  function reviewHeadings(): string[] {
    return screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent ?? "");
  }

  it("QP-review opens a pass with one wrong on Неверные, and Все вопросы keeps the correct ones collapsed", () => {
    renderPassed({ q1: ["a"], q2: ["a"], q3: ["c"] }, 2);
    const switchGroup = screen.getByRole("group", { name: quizReviewSwitchLabel });
    const wrongItem = within(switchGroup).getByRole("radio", { name: quizReviewWrongLabel(1) });
    const allItem = within(switchGroup).getByRole("radio", { name: quizReviewAllLabel(3) });

    expect(wrongItem).toHaveAttribute("aria-checked", "true");
    expect(reviewHeadings()).toEqual(["Вопрос 2 из 3 Неверно"]);
    expect(screen.getByText("Explanation 2")).toBeVisible();
    expect(screen.queryByRole("group", { name: quizNavigatorTitle })).toBeNull();

    fireEvent.click(allItem);

    expect(allItem).toHaveAttribute("aria-checked", "true");
    expect(reviewHeadings()).toEqual([
      "Вопрос 1 из 3 Верно",
      "Вопрос 2 из 3 Неверно",
      "Вопрос 3 из 3 Верно",
    ]);
    const disclosures = screen.getAllByRole("button", { name: quizAnswerAndExplanationLabel });
    expect(disclosures).toHaveLength(2);
    for (const disclosure of disclosures) {
      expect(disclosure).toHaveAttribute("aria-expanded", "false");
      const target = document.getElementById(disclosure.getAttribute("aria-controls") ?? "");
      expect(target).not.toBeNull();
      expect(target).not.toBeVisible();
    }
    // The arrows move focus without pressing: focus itself selects.
    fireEvent.focus(wrongItem);
    expect(wrongItem).toHaveAttribute("aria-checked", "true");
  });

  it("QP-review-chevron draws the collapsible chevron on Ответ и пояснение and turns it by aria-expanded", () => {
    renderPassed({ q1: ["a"], q2: ["b"], q3: ["c"] }, 3);
    const [disclosure] = screen.getAllByRole("button", { name: quizAnswerAndExplanationLabel });
    if (disclosure === undefined) throw new Error("no Ответ и пояснение trigger");
    const target = document.getElementById(disclosure.getAttribute("aria-controls") ?? "");

    // jsdom applies no CSS: the chevron and its turn are the `after:` and `aria-expanded:after:` classes,
    // so the trigger must carry every class of the shared trigger, and the attribute they key on must flip.
    expect(Array.from(disclosure.classList)).toEqual(
      expect.arrayContaining(collapsibleTriggerClassName.split(" ")),
    );
    expect(disclosure).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(disclosure);

    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(target).toBeVisible();

    fireEvent.click(disclosure);

    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(target).not.toBeVisible();
  });

  it("QP-review-mark draws Ваш ответ with the chosen ring and dot, not the info icon", () => {
    renderPassed({ q1: ["a"], q2: ["a"], q3: ["c"] }, 2);

    const marks = screen.getAllByText(quizYourAnswerMark);

    expect(marks).toHaveLength(1);
    const icon = marks[0]?.querySelector("svg");
    expect(icon).toHaveAttribute("data-status", "chosen");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(marks[0]).toHaveTextContent(new RegExp(`^${quizYourAnswerMark}$`));
  });

  /** Every option of the shown review cards: its text, the control drawn for it and the mark inside. */
  function reviewControls(): { text: string; control: Element; mark: string }[] {
    return Array.from(document.querySelectorAll(".review-option")).map((option) => {
      const control = option.querySelector("[data-control]");
      if (control === null) throw new Error(`no control on ${option.textContent}`);
      const child = control.firstElementChild;
      const mark = child === null ? "none" : child.tagName === "svg" ? "check" : "dot";
      return { text: option.querySelector(".choice-text")?.textContent ?? "", control, mark };
    });
  }

  it.each([
    {
      name: "QP-review-radio fills the chosen option of a single question and gives it a dot",
      question: { type: "single", correct: ["a"] },
      chosen: ["b"],
      controlClassName: radioControlClassName,
      expected: [
        "Option A radio unchecked none",
        "Option B radio checked dot",
        "Option C radio unchecked none",
      ],
    },
    {
      name: "QP-review-checkbox fills every chosen option of a multiple question and gives it a check mark",
      question: { type: "multiple", correct: ["a", "b"] },
      chosen: ["a", "c"],
      controlClassName: checkboxControlClassName,
      expected: [
        "Option A checkbox checked check",
        "Option B checkbox unchecked none",
        "Option C checkbox checked check",
      ],
    },
  ] satisfies ReviewControlCase[])(
    "$name",
    ({ question, chosen, controlClassName, expected }: ReviewControlCase) => {
      const quiz = quizOf([question]);
      const record: QuizRecord = {
        attemptNumber: 1,
        answers: { q1: chosen },
        correctCount: 0,
        questionCount: 1,
      };

      renderQuiz(vi.fn<SendQuizAnswers>(), toQuizView(quizViewData(quiz, CHECK, PASSED, record)));

      const controls = reviewControls();
      expect(
        controls.map(({ text, control, mark }) =>
          [
            text,
            control.getAttribute("data-control"),
            control.getAttribute("data-state"),
            mark,
          ].join(" "),
        ),
      ).toEqual(expected);
      for (const { control } of controls) {
        // jsdom applies no CSS: the fill is the live control's data-[state=checked] classes.
        expect(Array.from(control.classList)).toEqual(controlClassName.split(" "));
        expect(control).toHaveAttribute("aria-hidden", "true");
      }
    },
  );

  it("QP-review-none-wrong renders no switch and every question when nothing is wrong", () => {
    renderPassed({ q1: ["a"], q2: ["b"], q3: ["c"] }, 3);

    expect(screen.queryByRole("group", { name: quizReviewSwitchLabel })).toBeNull();
    expect(reviewHeadings()).toHaveLength(3);
  });

  it("QP-bars hides the strip bar and the score bar from assistive technology", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(FAILED_ONCE, FIRST));
    renderQuiz(send);
    await answerBoth("Option A", "Option A");

    await pressSend();

    await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    expect(document.querySelector(".quiz-progress > div")).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector(".score-bar")).toHaveAttribute("aria-hidden", "true");
  });
});
