import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LessonTabs } from "@/components/lesson/lesson-tabs";
import {
  quizLoadErrorTitle,
  quizPassedTitle,
  quizScoreLine,
  quizSendingLabel,
  quizSendLabel,
  quizTabLabel,
  quizUnansweredTitle,
  signInAgainFirstReason,
  theoryTabLabel,
} from "@/lib/copy";
import { type QuizAnswer, type QuizView, toQuizView } from "@/lib/quiz/view";
import { type QuizProgress, type QuizRecord, quizViewData } from "@/lib/quiz/view-data";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import type { LessonQuiz, SendQuizAnswers } from "./use-quiz-session";

// QP (#36 design 6.0, 6.1): the quiz panel inside the lesson tabs. Radix unmounts an inactive tab panel,
// so these tests switch tabs to prove the state lives above it.

const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);
// passScore 0.8 of two questions needs both right.
const CHECK = quizCheckOf(0.8, 3);
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const HALF = { q1: ["a"], q2: ["a"] };
const FIRST: QuizRecord = { attemptNumber: 1, answers: HALF, correctCount: 1, questionCount: 2 };

function answered(progress: QuizProgress, record: QuizRecord): QuizAnswer {
  return { kind: "answered", view: toQuizView(quizViewData(QUIZ, CHECK, progress, record)) };
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

function renderQuiz(
  send: SendQuizAnswers,
  initial: QuizView | null = toQuizView(quizViewData(QUIZ, CHECK, OPEN, null)),
): void {
  const quiz: LessonQuiz = { courseId: "c", lessonId: "l", title: "Quiz title", initial, send };
  render(
    <LessonTabs
      initialTab="quiz"
      hasChecksTab={false}
      quiz={quiz}
      theory={<p>theory text</p>}
      task={<p>task text</p>}
    />,
  );
}

function selectTab(name: string): void {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
}

/** Picks option `optionId` in question `index` (1-based) of the shown panel. */
function pick(index: number, optionText: string): void {
  const group = screen.getAllByRole("radiogroup")[index - 1];
  if (group === undefined) throw new Error(`no question ${index}`);
  const radio = Array.from(group.querySelectorAll('[role="radio"]')).find(
    (element) => element.closest("label")?.textContent === optionText,
  );
  if (!(radio instanceof HTMLElement)) throw new Error(`no option ${optionText}`);
  fireEvent.click(radio);
}

function checkedTexts(): (string | null | undefined)[] {
  return Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"]')).map(
    (radio) => radio.closest("label")?.textContent,
  );
}

async function pressSend(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: quizSendLabel }));
  });
}

describe("QuizPanel in the lesson tabs", () => {
  it("QP-tab keeps the answers and the next attempt number across a tab switch, and a passed review after it", async () => {
    const send = vi
      .fn<SendQuizAnswers>()
      .mockResolvedValueOnce(answered({ failedCount: 1, hasPassed: false, isClosed: false }, FIRST))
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
    pick(1, "Option A");
    pick(2, "Option A");
    await pressSend();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    selectTab(theoryTabLabel);
    selectTab(quizTabLabel);

    expect(checkedTexts()).toEqual(["Option A", "Option A"]);
    pick(2, "Option B");
    await pressSend();
    expect(send).toHaveBeenLastCalledWith("c", "l", {
      attemptNumber: 2,
      answers: { q1: ["a"], q2: ["b"] },
    });
    await waitFor(() => expect(screen.getByText(quizPassedTitle)).toBeInTheDocument());

    selectTab(theoryTabLabel);
    selectTab(quizTabLabel);

    expect(screen.getByText(quizPassedTitle)).toBeInTheDocument();
    expect(screen.getByText("Explanation 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: quizSendLabel })).toBeNull();
  });

  it("sends nothing while a question is unanswered and focuses the summary with the count", async () => {
    const send = vi.fn<SendQuizAnswers>();
    renderQuiz(send);
    pick(1, "Option B");

    await pressSend();

    expect(send).not.toHaveBeenCalled();
    const summary = screen.getByRole("group", { name: quizUnansweredTitle(1) });
    expect(summary).toHaveFocus();
  });

  it("keeps one button element while sending: it reads the busy label, stays focused and locks the options", async () => {
    const send = vi.fn<SendQuizAnswers>(() => new Promise<QuizAnswer>(() => {}));
    renderQuiz(send);
    pick(1, "Option A");
    pick(2, "Option B");
    const button = screen.getByRole("button", { name: quizSendLabel });

    await pressSend();

    const busy = screen.getByRole("button", { name: quizSendingLabel });
    expect(busy).toBe(button);
    expect(busy).toHaveFocus();
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveAttribute("aria-disabled", "true");
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveAttribute("aria-disabled", "true");
    }
    pick(1, "Option B");
    expect(checkedTexts()).toEqual(["Option A", "Option B"]);
  });

  it("moves focus to the result block named by the score after a failed send", async () => {
    const send = vi
      .fn<SendQuizAnswers>()
      .mockResolvedValueOnce(
        answered({ failedCount: 1, hasPassed: false, isClosed: false }, FIRST),
      );
    renderQuiz(send);
    pick(1, "Option A");
    pick(2, "Option A");

    await pressSend();

    const result = await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    await waitFor(() => expect(result).toHaveFocus());
  });

  it("keeps the answers after a send answered unauthenticated and sends nothing more", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValue({ kind: "unauthenticated" });
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    try {
      renderQuiz(send);
      pick(1, "Option A");
      pick(2, "Option B");

      await pressSend();

      await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
      expect(checkedTexts()).toEqual(["Option A", "Option B"]);
      const button = screen.getByRole("button", { name: quizSendLabel });
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAccessibleDescription(signInAgainFirstReason);
      await pressSend();
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    }
  });

  it("QP-load shows the load error with no form and no send button when the quiz could not be read", () => {
    renderQuiz(vi.fn<SendQuizAnswers>(), null);

    expect(screen.getByRole("heading", { level: 3, name: quizLoadErrorTitle })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: quizSendLabel })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Quiz title" })).toBeInTheDocument();
  });
});
