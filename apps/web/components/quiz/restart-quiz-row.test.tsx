import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  quizNextLabel,
  quizPassedTitle,
  quizQuestionHeading,
  quizRefusedTitle,
  quizRestartAfterSendReason,
  quizRestartClosedReason,
  quizRestartErrorText,
  quizRetryLabel,
  quizSendLabel,
  quizToSummaryLabel,
  runChecksLabel,
} from "@/lib/copy";
import {
  type LessonQuizView,
  type QuizAnswer,
  type QuizView,
  type RestartAnswer,
  toQuizView,
} from "@/lib/quiz/view";
import { type QuizProgress, type QuizRecord, quizViewData } from "@/lib/quiz/view-data";
import { quizOf } from "@/test/quiz-fixtures";
import {
  FAILED_RECORD,
  newRenderId,
  ordinaryQuizOf,
  PASSED_RECORD,
  QuizStepPage,
  type QuizStepPageProps,
  STEP_CHECK,
} from "@/test/quiz-step-page";
import type { CheckQuizQuestion, RestartQuiz } from "./use-ordinary-quiz";
import type { SendQuizAnswers } from "./use-quiz-session";

// "Пройти заново" of both modes. The page holds it twice, in the step header and in the rail, and only
// CSS hides one, so every claim here is about both copies at once.

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const EXAM = quizOf(Array.from({ length: 13 }, () => ({ correct: ["a"] })));
const ALL_WRONG = Object.fromEntries(EXAM.questions.map((question) => [question.id, ["b"]]));
const RECORD: QuizRecord = {
  attemptNumber: 1,
  answers: ALL_WRONG,
  correctCount: 0,
  questionCount: 13,
};
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const FAILED_ONCE: QuizProgress = { ...OPEN, failedCount: 1 };

function examView(progress: QuizProgress, record: QuizRecord | null): QuizView {
  return toQuizView(quizViewData(EXAM, STEP_CHECK, progress, record));
}

function examOf(progress: QuizProgress, record: QuizRecord | null): LessonQuizView {
  return { mode: "exam", view: examView(progress, record) };
}

function renderPage(
  initial: LessonQuizView | null,
  props: Partial<Omit<QuizStepPageProps, "initial">> = {},
): void {
  render(<QuizStepPage initial={initial} renderId={newRenderId()} {...props} />);
}

/** The copy in the step header, then the one in the rail. */
function copies(): [HTMLElement, HTMLElement] {
  const [inHeader, inRail, ...others] = screen.getAllByRole("button", { name: quizRetryLabel });
  if (inHeader === undefined || inRail === undefined) throw new Error("expected two copies");
  expect(others).toEqual([]);
  return [inHeader, inRail];
}

function chooseFirstOption(): void {
  const [first] = screen.getAllByRole("radio");
  if (first === undefined) throw new Error("no option");
  fireEvent.click(first);
}

async function press(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

async function pressByName(name: string): Promise<void> {
  await press(screen.getByRole("button", { name }));
}

function expectActive(): void {
  for (const button of copies()) {
    expect(button).not.toHaveAttribute("aria-disabled");
    expect(button).not.toHaveAccessibleDescription();
  }
}

function expectDisabled(reason: string): void {
  for (const button of copies()) {
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(reason);
  }
}

/** Opens the exam's summary and sends its answers as they stand. */
async function sendExam(): Promise<void> {
  const [toSummary] = screen.getAllByRole("button", { name: quizToSummaryLabel });
  if (toSummary === undefined) throw new Error("no way to the summary");
  await press(toSummary);
  await pressByName(quizSendLabel);
}

afterEach(() => {
  window.sessionStorage.clear();
});

describe("RestartQuizRow of an ordinary quiz", () => {
  it.each([
    { state: "nothing checked", initial: ordinaryQuizOf() },
    { state: "an attempt in progress", initial: ordinaryQuizOf({ answers: { q1: ["a"] } }) },
    { state: "a failed result", initial: ordinaryQuizOf({ newest: FAILED_RECORD }) },
    {
      state: "a passed result",
      initial: ordinaryQuizOf({ newest: PASSED_RECORD, hasPassed: true }),
    },
  ])("is active with $state", ({ initial }) => {
    renderPage(initial);

    expectActive();
  });

  it("is active while a check is going and after its verdict", async () => {
    let answer: (value: Awaited<ReturnType<CheckQuizQuestion>>) => void = () => undefined;
    renderPage(ordinaryQuizOf(), {
      checkQuestion: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    chooseFirstOption();
    await pressByName(runChecksLabel);
    expectActive();

    await act(async () =>
      answer({
        kind: "answered",
        view: ordinaryQuizOf({ answers: { q1: ["a"] } }).view,
        verdict: { questionId: "q1", optionIds: ["a"], isCorrect: true, explanation: "Why" },
      }),
    );

    expectActive();
  });

  it.each<{ outcome: string; restart: RestartQuiz }>([
    { outcome: "failed", restart: async () => ({ kind: "failed" }) },
    {
      outcome: "refused",
      restart: async (): Promise<RestartAnswer> => ({
        kind: "refused",
        view: ordinaryQuizOf({ attemptId: "attempt-2", answers: { q1: ["a"] } }).view,
      }),
    },
    {
      outcome: "rejected",
      restart: async () => {
        throw new Error("network");
      },
    },
  ])(
    "says a $outcome restart under both copies, in one status element, with focus on the pressed one",
    async ({ restart }) => {
      renderPage(ordinaryQuizOf(), { restart });
      const [inHeader] = copies();

      await press(inHeader);

      expect(inHeader).toHaveFocus();
      for (const button of copies()) {
        expect(button.parentElement).toHaveTextContent(quizRestartErrorText);
        expect(button).not.toHaveAccessibleDescription();
        expect(button.parentElement?.querySelector("[aria-live], [role]")).toBeNull();
      }
      const statuses = Array.from(document.querySelectorAll('[role="status"], [aria-live]'));
      expect(statuses.map((status) => status.textContent)).toEqual([quizRestartErrorText]);
    },
  );

  it("drops the message with the next press of the row and with the next check", async () => {
    const restart = vi.fn<RestartQuiz>().mockResolvedValue({ kind: "failed" });
    renderPage(ordinaryQuizOf(), { restart, checkQuestion: () => new Promise(() => undefined) });
    chooseFirstOption();
    await press(copies()[0]);
    expect(screen.getAllByText(quizRestartErrorText)).toHaveLength(3);

    await pressByName(runChecksLabel);

    expect(screen.queryByText(quizRestartErrorText)).toBeNull();
  });

  it("sends one request for two presses", async () => {
    const restart = vi.fn<RestartQuiz>(() => new Promise(() => undefined));
    renderPage(ordinaryQuizOf(), { restart });

    for (const button of copies()) await press(button);

    expect(restart).toHaveBeenCalledTimes(1);
  });
});

describe("RestartQuizRow of an exam", () => {
  const send = vi.fn<SendQuizAnswers>();
  afterEach(() => send.mockReset());

  it.each([
    { state: "open with no send", initial: examOf(OPEN, null), reason: quizRestartAfterSendReason },
    {
      state: "passed",
      initial: examOf({ ...OPEN, hasPassed: true }, RECORD),
      reason: quizPassedTitle,
    },
    {
      state: "closed",
      initial: examOf({ ...OPEN, failedCount: 3, isClosed: true }, RECORD),
      reason: quizRestartClosedReason,
    },
  ])(
    "is disabled with its reason when the exam is $state, and a press does nothing",
    async ({ initial, reason }) => {
      renderPage(initial);
      const headings = (): (string | null)[] =>
        screen.getAllByRole("heading").map((heading) => heading.textContent);
      const before = headings();

      expectDisabled(reason);
      await press(copies()[0]);

      expect(headings()).toEqual(before);
    },
  );

  it("opens question 1 with the answers kept after a failed send, and sends nothing", async () => {
    renderPage(examOf(FAILED_ONCE, RECORD), { send });
    await pressByName(quizNextLabel);
    expectActive();

    await press(copies()[1]);

    expect(
      screen.getByRole("heading", { level: 3, name: quizQuestionHeading(1, 13) }),
    ).toHaveFocus();
    expect(screen.getAllByRole("radio")[1]).toHaveAttribute("aria-checked", "true");
    expect(send).not.toHaveBeenCalled();
  });

  it("is disabled while a send is going and after a refused one", async () => {
    let answer: (value: QuizAnswer) => void = () => undefined;
    send.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderPage(examOf(FAILED_ONCE, RECORD), { send });
    await sendExam();
    expectDisabled(quizRestartAfterSendReason);

    await act(async () => answer({ kind: "refused", view: examView(FAILED_ONCE, RECORD) }));

    expect(screen.getByRole("group", { name: quizRefusedTitle })).toHaveFocus();
    expectDisabled(quizRestartAfterSendReason);
  });

  it("gives the page no id twice", () => {
    renderPage(examOf(OPEN, null));

    const ids = Array.from(document.querySelectorAll("[id]")).map((element) => element.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("RestartQuizRow without a quiz", () => {
  it("renders nothing when the quiz did not load", () => {
    renderPage(null);

    expect(screen.queryByText(quizRetryLabel)).toBeNull();
  });
});

describe("RestartQuizRow and a repeated press", () => {
  it("ignores the second click of a double click and the repeats of a held Enter", async () => {
    const restart = vi.fn<RestartQuiz>(async () => ({ kind: "failed" }));
    renderPage(ordinaryQuizOf(), { restart });
    const [button] = copies();

    await act(async () => {
      fireEvent.click(button, { detail: 2 });
    });
    const isRepeatAllowed = fireEvent.keyDown(button, { key: "Enter", repeat: true });

    expect(restart).not.toHaveBeenCalled();
    expect(isRepeatAllowed).toBe(false);
  });

  it("leaves focus on question 1 when the second click of a double click lands after the restart", async () => {
    const { view } = ordinaryQuizOf({ attemptId: "attempt-2" });
    renderPage(ordinaryQuizOf({ newest: FAILED_RECORD }), {
      restart: async () => ({ kind: "restarted", view }),
    });
    const [button] = copies();
    await press(button);
    const heading = screen.getByRole("heading", { name: quizQuestionHeading(1, 2) });
    expect(heading).toHaveFocus();

    fireEvent.click(button, { detail: 2 });

    expect(heading).toHaveFocus();
  });

  it("keeps the browser from focusing the button on a repeated mouse press only", () => {
    renderPage(ordinaryQuizOf());
    const [button] = copies();

    // fireEvent answers false when the default action, here the focus, was prevented.
    expect(fireEvent.mouseDown(button, { detail: 1 })).toBe(true);
    expect(fireEvent.mouseDown(button, { detail: 2 })).toBe(false);
  });
});
