import { rmSync } from "node:fs";
import type { QuizFile } from "@academy/lesson-schema/schema";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StepArrival } from "@/components/lesson-steps/step-arrival";
import type { StepState } from "@/components/lesson-steps/step-state-context";
import { progressTrackClassName } from "@/components/ui/progress-styles";
import {
  lessonTextErrorTitle,
  quizCheckErrorText,
  quizCheckingLabel,
  quizCheckRefusals,
  quizExplanationHeading,
  quizFlagLabel,
  quizLoadErrorTitle,
  quizNavigatorTitle,
  quizNewAttemptLine,
  quizOptionMarks,
  quizPassedResultLine,
  quizPreviousLabel,
  quizQuestionHeading,
  quizQuestionHints,
  quizRestartErrorText,
  quizRetryLabel,
  quizReviewBelowLine,
  quizReviewWrongLabel,
  quizRulesLessonSentence,
  quizScoreLine,
  quizSendLabel,
  quizVerdictLabel,
  quizVerdictWords,
  retryLabel,
  runChecksLabel,
  signInAgainFirstReason,
  stepNextLabel,
  taskBlockLabel,
} from "@/lib/copy";
import type {
  CheckedQuestionView,
  LessonQuizView,
  QuestionAnswer,
  RestartAnswer,
} from "@/lib/quiz/view";
import { toQuizView } from "@/lib/quiz/view";
import { quizViewData } from "@/lib/quiz/view-data";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { type CourseFixture, createCourseFixture, FIXTURE_COURSE_ID } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import { quizOf } from "@/test/quiz-fixtures";
import {
  FAILED_RECORD,
  newRenderId,
  type OrdinaryState,
  ordinaryQuizOf,
  PASSED_RECORD,
  PRACTICE,
  QuizStepPage,
  type QuizStepPageProps,
  STEP_CHECK,
  STEP_TITLE_ID,
  USER_ID,
} from "@/test/quiz-step-page";
import { quizDraftKey } from "./quiz-draft";
import { TaskBlockBody } from "./task-block";
import type { CheckQuizQuestion, ReadLessonQuiz, RestartQuiz } from "./use-ordinary-quiz";

// U-quiz: the quiz step in the ordinary mode (each question checked at once, the result in its place),
// the "Задание" block of a lesson with no practice step, the draft, the load error, the quiz state it
// shares with the rail, and the one re-read of a page the router restores from its cache. The exam
// screen is quiz-panel.test.tsx's, "Пройти заново" restart-quiz-row.test.tsx's.

const { refresh, router } = vi.hoisted(() => {
  const refresh = vi.fn();
  // One object, as Next's own: a callback that depends on the router stays the same between renders.
  return { refresh, router: { refresh } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// TaskBlockBody reads task.md through it; the fake reads a fixture root from disk.
vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);

const HEADING_1 = quizQuestionHeading(1, 2);
const HEADING_2 = quizQuestionHeading(2, 2);
const DRAFT_KEY = quizDraftKey(USER_ID, "c", "l");
const FAILED_LINE = quizScoreLine(1, 2, 2);
const PASSED_LINE = quizPassedResultLine(2, 2, 2);

interface Step {
  /** The page's shared step state as the last render left it. */
  state(): StepState | null;
  /** The same page with other props, as router.refresh() brings them. */
  update(props: Partial<QuizStepPageProps>): void;
  unmount(): void;
}

function renderStep(options: Partial<QuizStepPageProps> = {}): Step {
  let latest: StepState | null = null;
  const props: QuizStepPageProps = {
    initial: ordinaryQuizOf(),
    renderId: newRenderId(),
    onState: (state) => {
      latest = state;
    },
    ...options,
  };
  const { rerender, unmount } = render(<QuizStepPage {...props} />);
  return {
    state: () => latest,
    update: (changed) => rerender(<QuizStepPage {...props} {...changed} />),
    unmount,
  };
}

/** What the server answers to a check: the view of `state` and the verdict on the question. */
function answered(
  state: OrdinaryState,
  questionId: string,
  optionIds: string[],
  isCorrect: boolean,
  quiz?: QuizFile,
): QuestionAnswer {
  const verdict: CheckedQuestionView = isCorrect
    ? { questionId, optionIds, isCorrect, explanation: `Explanation of ${questionId}` }
    : { questionId, optionIds, isCorrect };
  return { kind: "answered", view: ordinaryQuizOf(state, quiz).view, verdict };
}

const FIRST_RIGHT = answered({ answers: { q1: ["a"] } }, "q1", ["a"], true);
const FIRST_WRONG = answered({ answers: { q1: ["b"] } }, "q1", ["b"], false);

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function option(text: string): HTMLElement {
  const control = [...screen.queryAllByRole("radio"), ...screen.queryAllByRole("checkbox")].find(
    (element) => element.closest("label")?.textContent?.startsWith(text),
  );
  if (control === undefined) throw new Error(`no option ${text}`);
  return control;
}

function pick(text: string): void {
  fireEvent.click(option(text));
}

function checkedTexts(): (string | null | undefined)[] {
  return Array.from(document.querySelectorAll('.quiz-question [aria-checked="true"]')).map(
    (control) => control.closest("label")?.textContent,
  );
}

async function press(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

async function pressByName(name: string): Promise<void> {
  await press(screen.getByRole("button", { name }));
}

async function pressRestart(): Promise<void> {
  const [restart] = screen.getAllByRole("button", { name: quizRetryLabel });
  if (restart === undefined) throw new Error("no restart button");
  await press(restart);
}

function mainButton(): HTMLElement {
  const button = document.querySelector<HTMLElement>(".quiz-question button[data-slot='button']");
  if (button === null) throw new Error("no button under the question");
  return button;
}

/** The step's one status element. */
function announced(): string {
  const [status, ...others] = screen.getAllByRole("status");
  expect(others).toEqual([]);
  return status?.textContent ?? "";
}

function stepEndNext(): HTMLElement | null {
  return screen.queryByRole("link", { name: stepNextLabel });
}

beforeEach(() => {
  refresh.mockClear();
});
afterEach(() => {
  window.sessionStorage.clear();
});

describe("QuizStep question", () => {
  it("QS-views shows question 1 as an h2 under the step title, its group named by the prompt and described by the hint", () => {
    renderStep();

    expect(screen.getByRole("heading", { level: 2, name: HEADING_1 })).toBeInTheDocument();
    const group = screen.getByRole("radiogroup", { name: "Prompt 1" });
    expect(group).toHaveAccessibleDescription(quizQuestionHints.single);
    const button = screen.getByRole("button", { name: runChecksLabel });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(quizQuestionHints.single);
    expect(document.querySelector(".question-progress > div")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    for (const name of [quizPreviousLabel, quizSendLabel, quizFlagLabel]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryByRole("group", { name: quizNavigatorTitle })).toBeNull();
    expect(screen.queryByText("Quiz title")).toBeNull();
    expect(stepEndNext()).toBeNull();
  });

  it("QS-progress draws the question bar as the shared track, with its height, border and fill", () => {
    renderStep();

    const track = document.querySelector(".question-progress > div");
    expect(track?.className).toBe(progressTrackClassName);
  });

  it("QS-multiple describes a question with several right answers and takes more than one", () => {
    const quiz = quizOf([{ type: "multiple", correct: ["a", "b"] }]);
    renderStep({ initial: ordinaryQuizOf({}, quiz) });

    pick("Option A");
    pick("Option C");

    const group = screen.getByRole("group", { name: "Prompt 1" });
    expect(group).toHaveAccessibleDescription(quizQuestionHints.multiple);
    expect(checkedTexts()).toEqual(["Option A", "Option C"]);
  });

  it("QS-blocked sends nothing with no option chosen", async () => {
    const checkQuestion = vi.fn<CheckQuizQuestion>();
    renderStep({ checkQuestion });

    await pressByName(runChecksLabel);

    expect(checkQuestion).not.toHaveBeenCalled();
  });

  it("QS-checking locks the options and keeps focus on the busy button until the answer", async () => {
    const checkQuestion = vi.fn<CheckQuizQuestion>(() => new Promise(() => undefined));
    renderStep({ checkQuestion });
    const button = mainButton();
    pick("Option A");
    expect(button).not.toHaveAttribute("aria-disabled");

    await press(button);

    expect(screen.getByRole("button", { name: quizCheckingLabel })).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    pick("Option B");
    expect(checkedTexts()).toEqual(["Option A"]);
    await press(button);
    expect(checkQuestion).toHaveBeenCalledTimes(1);
    expect(checkQuestion).toHaveBeenCalledWith("c", "l", {
      attemptId: "attempt-1",
      questionId: "q1",
      optionIds: ["a"],
    });
  });

  it("QS-right marks the chosen option, shows the explanation and announces the verdict with focus on the same button", async () => {
    renderStep({ checkQuestion: async () => FIRST_RIGHT });
    const button = mainButton();
    pick("Option A");

    await press(button);

    expect(button).toHaveAccessibleName(quizVerdictLabel(true, false));
    expect(button).toHaveFocus();
    expect(option("Option A")).toHaveAccessibleName(`Option A${quizOptionMarks.right}`);
    expect(option("Option B")).toHaveAccessibleName("Option B");
    expect(
      screen.getByRole("heading", { level: 3, name: quizExplanationHeading }),
    ).toBeInTheDocument();
    expect(screen.getByText("Explanation of q1")).toBeInTheDocument();
    expect(announced()).toBe(quizVerdictWords.correct);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("QS-wrong marks only the chosen option and shows no key and no explanation", async () => {
    renderStep({ checkQuestion: async () => FIRST_WRONG });
    pick("Option B");

    await press(mainButton());

    expect(mainButton()).toHaveAccessibleName(quizVerdictLabel(false, false));
    expect(option("Option B")).toHaveAccessibleName(`Option B${quizOptionMarks.wrong}`);
    expect(document.querySelectorAll(".choice[data-verdict]")).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: quizExplanationHeading })).toBeNull();
    expect(announced()).toBe(quizVerdictWords.wrong);
  });

  it.each([
    { name: "marks no option of a wrong multiple answer", isCorrect: false, mark: "" },
    {
      name: "marks every chosen option of a right multiple answer",
      isCorrect: true,
      mark: quizOptionMarks.right,
    },
  ])("QS-multiple-marks $name", async ({ isCorrect, mark }) => {
    const quiz = quizOf([{ type: "multiple", correct: ["a", "b"] }]);
    const answer = answered({}, "q1", ["a", "b"], isCorrect, quiz);
    renderStep({ initial: ordinaryQuizOf({}, quiz), checkQuestion: async () => answer });
    pick("Option A");
    pick("Option B");

    await press(mainButton());

    expect(checkedTexts()).toEqual([`Option A${mark}`, `Option B${mark}`]);
    expect(document.querySelectorAll(".choice[data-verdict]")).toHaveLength(mark === "" ? 0 : 2);
    expect(document.querySelectorAll(".choice > svg")).toHaveLength(mark === "" ? 0 : 2);
    expect(announced()).toBe(isCorrect ? quizVerdictWords.correct : quizVerdictWords.wrong);
  });

  it("QS-next shows the next question with focus on its heading and says nothing more", async () => {
    renderStep({ checkQuestion: async () => FIRST_RIGHT });
    pick("Option A");
    await press(mainButton());

    await pressByName(quizVerdictLabel(true, false));

    expect(screen.getByRole("heading", { level: 2, name: HEADING_2 })).toHaveFocus();
    expect(checkedTexts()).toEqual([]);
    expect(screen.getByRole("button", { name: runChecksLabel })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(announced()).toBe("");
  });
});

describe("QuizStep result", () => {
  const LAST_OPEN: LessonQuizView = ordinaryQuizOf({ answers: { q1: ["a"] } });

  it("QS-failed keeps the last verdict until the press, then the result takes its place and focus, with no review", async () => {
    const answer = answered({ newest: FAILED_RECORD }, "q2", ["a"], false);
    const step = renderStep({ initial: LAST_OPEN, checkQuestion: async () => answer });
    pick("Option A");

    await press(mainButton());

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("group", { name: FAILED_LINE })).toBeNull();
    await pressByName(quizVerdictLabel(false, true));
    const result = screen.getByRole("group", { name: FAILED_LINE });
    expect(result).toHaveFocus();
    expect(result).toHaveAccessibleDescription(quizNewAttemptLine);
    expect(within(result).getByRole("heading", { level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: HEADING_2 })).toBeNull();
    expect(screen.queryByText(/Explanation/)).toBeNull();
    expect(step.state()?.quizState).toBe("open");
    expect(stepEndNext()).toHaveAttribute("href", PRACTICE.href);
  });

  it("QS-passed publishes the passed state with the last answer and shows the review after the press", async () => {
    const answer = answered({ newest: PASSED_RECORD, hasPassed: true }, "q2", ["b"], true);
    const step = renderStep({ initial: LAST_OPEN, checkQuestion: async () => answer });
    expect(step.state()?.quizState).toBe("open");
    pick("Option B");

    await press(mainButton());

    expect(step.state()?.quizState).toBe("passed");
    await pressByName(quizVerdictLabel(true, true));
    const result = screen.getByRole("group", { name: PASSED_LINE });
    expect(result).toHaveAccessibleDescription(quizReviewBelowLine);
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(stepEndNext()).toHaveAttribute("data-variant", "default");
  });

  it("QS-review opens a pass with a wrong answer on the wrong questions", () => {
    const newest = { ...PASSED_RECORD, answers: { q1: ["b"], q2: ["b"] }, correctCount: 1 };
    renderStep({ initial: ordinaryQuizOf({ newest, hasPassed: true }) });

    expect(screen.getByRole("radio", { name: quizReviewWrongLabel(1) })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  });

  it("QS-retake keeps the quiz passed while a new attempt is open", () => {
    const step = renderStep({
      initial: ordinaryQuizOf({ answers: { q1: ["b"] }, hasPassed: true }),
    });

    expect(screen.getByRole("heading", { level: 2, name: HEADING_2 })).toBeInTheDocument();
    expect(step.state()?.quizState).toBe("passed");
  });

  it("QS-new-props keeps the last verdict when a refresh brings a result and another attempt id", async () => {
    const answer = answered({ newest: FAILED_RECORD }, "q2", ["a"], false);
    const step = renderStep({ initial: LAST_OPEN, checkQuestion: async () => answer });
    pick("Option A");
    await press(mainButton());

    step.update({
      initial: ordinaryQuizOf({ attemptId: "attempt-2", newest: FAILED_RECORD }),
      renderId: newRenderId(),
    });

    expect(mainButton()).toHaveAccessibleName(quizVerdictLabel(false, true));
    expect(checkedTexts()).toEqual([`Option A${quizOptionMarks.wrong}`]);
    expect(screen.queryByRole("group", { name: FAILED_LINE })).toBeNull();
  });
});

describe("QuizStep check that is not taken", () => {
  it.each([
    { name: "answered failed", answer: async (): Promise<QuestionAnswer> => ({ kind: "failed" }) },
    {
      name: "answered invalid",
      answer: async (): Promise<QuestionAnswer> => ({ kind: "invalid" }),
    },
    {
      name: "rejected",
      answer: async (): Promise<QuestionAnswer> => {
        throw new Error("network");
      },
    },
  ])(
    "QS-check-error keeps the choice after a check $name and sends the same body again",
    async ({ answer }) => {
      const checkQuestion = vi.fn<CheckQuizQuestion>(answer);
      renderStep({ checkQuestion });
      const button = mainButton();
      pick("Option A");

      await press(button);

      const message = document.querySelector(".quiz-question .text-destructive");
      expect(message).toHaveTextContent(quizCheckErrorText);
      expect(button).toHaveFocus();
      expect(button).toHaveAccessibleName(runChecksLabel);
      expect(checkedTexts()).toEqual(["Option A"]);
      expect(announced()).toBe(quizCheckErrorText);
      checkQuestion.mockResolvedValueOnce(FIRST_RIGHT);
      await press(button);
      expect(checkQuestion.mock.calls[1]).toEqual(checkQuestion.mock.calls[0]);
      expect(button).toHaveAccessibleName(quizVerdictLabel(true, false));
      expect(screen.queryByText(quizCheckErrorText)).toBeNull();
    },
  );

  it("QS-double-click keeps the verdict when the second click of a double click lands on the button", async () => {
    renderStep({ checkQuestion: async () => FIRST_RIGHT });
    pick("Option A");
    const button = mainButton();
    await act(async () => {
      fireEvent.click(button, { detail: 1 });
    });

    fireEvent.click(button, { detail: 2 });

    expect(screen.getByRole("heading", { level: 2, name: HEADING_1 })).toBeInTheDocument();
    expect(button).toHaveAccessibleName(quizVerdictLabel(true, false));
    fireEvent.click(button, { detail: 1 });
    expect(screen.getByRole("heading", { level: 2, name: HEADING_2 })).toHaveFocus();
  });

  it("QS-double-click-last keeps the last verdict when the second click lands on the button", async () => {
    const quiz = quizOf([{ correct: ["a"] }]);
    const reply = answered({ newest: PASSED_RECORD, hasPassed: true }, "q1", ["a"], true, quiz);
    renderStep({ initial: ordinaryQuizOf({}, quiz), checkQuestion: async () => reply });
    pick("Option A");
    const button = mainButton();
    await press(button);

    fireEvent.click(button, { detail: 2 });

    expect(button).toHaveAccessibleName(quizVerdictLabel(true, true));
    expect(button).toBeInTheDocument();
  });

  it("QS-held-enter drops the repeats of a held Enter on the button and keeps its first press", () => {
    renderStep();
    const button = mainButton();

    // fireEvent answers false when the default action, here the click, was prevented.
    expect(fireEvent.keyDown(button, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(button, { key: "Enter", repeat: true })).toBe(false);
  });

  it.each(["quiz-changed", "other-tab"] as const)(
    "QS-refused shows the reply's question, nothing chosen, with the text of %s above the focused button",
    async (reason) => {
      const view = ordinaryQuizOf({ attemptId: "attempt-2", answers: { q1: ["b"] } }).view;
      renderStep({ checkQuestion: async () => ({ kind: "refused", view, reason }) });
      const button = mainButton();
      pick("Option A");

      await press(button);

      expect(screen.getByRole("heading", { level: 2, name: HEADING_2 })).toBeInTheDocument();
      expect(checkedTexts()).toEqual([]);
      expect(document.querySelector(".quiz-question .text-destructive")).toHaveTextContent(
        quizCheckRefusals[reason],
      );
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(announced()).toBe(quizCheckRefusals[reason]);
    },
  );

  it("QS-refused-result focuses the result a refusal brings, the message above it", async () => {
    const view = ordinaryQuizOf({ newest: FAILED_RECORD }).view;
    renderStep({ checkQuestion: async () => ({ kind: "refused", view, reason: "other-tab" }) });
    pick("Option A");

    await press(mainButton());

    const result = screen.getByRole("group", { name: FAILED_LINE });
    expect(result).toHaveFocus();
    expect(result.previousElementSibling).toHaveTextContent(quizCheckRefusals["other-tab"]);
    expect(announced()).toBe(quizCheckRefusals["other-tab"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("QS-401 keeps the choice, says to sign in again and sends nothing more", async () => {
    const checkQuestion = vi.fn<CheckQuizQuestion>(async () => ({ kind: "unauthenticated" }));
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    try {
      renderStep({ checkQuestion });
      pick("Option A");

      await press(mainButton());

      expect(expired).toHaveBeenCalledTimes(1);
      expect(mainButton()).toHaveAccessibleName(runChecksLabel);
      expect(mainButton()).toHaveAttribute("aria-disabled", "true");
      expect(mainButton()).toHaveAccessibleDescription(
        `${quizQuestionHints.single} ${signInAgainFirstReason}`,
      );
      await press(mainButton());
      expect(checkQuestion).toHaveBeenCalledTimes(1);
      expect(checkedTexts()).toEqual(["Option A"]);
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    }
  });

  it("QS-modal announces a verdict that arrives behind an open modal only once the modal closes", async () => {
    const reply = deferred<QuestionAnswer>();
    renderStep({ checkQuestion: () => reply.promise });
    pick("Option A");
    await press(mainButton());
    const page = screen.getByRole("main");
    page.setAttribute("aria-hidden", "true");

    await act(async () => reply.resolve(FIRST_RIGHT));

    expect(page.querySelector('[role="status"]')).toHaveTextContent("");
    await act(async () => page.removeAttribute("aria-hidden"));
    expect(announced()).toBe(quizVerdictWords.correct);
  });
});

describe("QuizStep restart", () => {
  const RESTARTED: RestartAnswer = {
    kind: "restarted",
    view: ordinaryQuizOf({ attemptId: "attempt-2", newest: FAILED_RECORD }).view,
  };

  it("QS-restart opens question 1 with nothing chosen, focuses its heading, uses the new attempt and refreshes the page", async () => {
    const checkQuestion = vi.fn<CheckQuizQuestion>(async () => FIRST_RIGHT);
    const restart = vi.fn<RestartQuiz>(async () => RESTARTED);
    renderStep({ initial: ordinaryQuizOf({ newest: FAILED_RECORD }), checkQuestion, restart });

    await pressRestart();

    expect(restart).toHaveBeenCalledWith("c", "l", { attemptId: "attempt-1" });
    expect(screen.getByRole("heading", { level: 2, name: HEADING_1 })).toHaveFocus();
    expect(checkedTexts()).toEqual([]);
    expect(refresh).toHaveBeenCalledTimes(1);
    pick("Option A");
    await press(mainButton());
    expect(checkQuestion.mock.calls[0]?.[2].attemptId).toBe("attempt-2");
  });

  it("QS-restart-late drops the reply of a check that was in flight when the quiz started again", async () => {
    const reply = deferred<QuestionAnswer>();
    renderStep({ checkQuestion: () => reply.promise, restart: async () => RESTARTED });
    pick("Option B");
    await press(mainButton());
    await pressRestart();

    await act(async () => reply.resolve(FIRST_WRONG));

    expect(mainButton()).toHaveAccessibleName(runChecksLabel);
    expect(checkedTexts()).toEqual([]);
    expect(announced()).toBe("");
  });

  it("QS-restart-failed-check leaves the check with the choice kept when a restart pressed during it fails", async () => {
    const reply = deferred<QuestionAnswer>();
    const checkQuestion = vi.fn<CheckQuizQuestion>(() => reply.promise);
    renderStep({ checkQuestion, restart: async () => ({ kind: "failed" }) });
    pick("Option A");
    await press(mainButton());

    await pressRestart();

    expect(mainButton()).toHaveAccessibleName(runChecksLabel);
    expect(mainButton()).not.toHaveAttribute("aria-disabled");
    expect(checkedTexts()).toEqual(["Option A"]);
    expect(announced()).toBe(quizRestartErrorText);
    await act(async () => reply.resolve(FIRST_RIGHT));
    expect(mainButton()).toHaveAccessibleName(runChecksLabel);
    await press(mainButton());
    expect(checkQuestion.mock.calls[1]).toEqual(checkQuestion.mock.calls[0]);
  });

  it("QS-restart-failed-error returns to the check error when the check in flight was its retry", async () => {
    const checkQuestion = vi
      .fn<CheckQuizQuestion>()
      .mockResolvedValueOnce({ kind: "failed" })
      .mockReturnValueOnce(new Promise(() => undefined));
    renderStep({ checkQuestion, restart: async () => ({ kind: "failed" }) });
    pick("Option A");
    await press(mainButton());
    await press(mainButton());
    expect(screen.queryByText(quizCheckErrorText)).toBeNull();

    await pressRestart();

    expect(screen.getByText(quizCheckErrorText)).toBeInTheDocument();
    expect(announced()).toBe(quizRestartErrorText);
  });
});

describe("QuizStep draft", () => {
  it("QS-draft restores the choice not checked yet after the page is shown again", async () => {
    const initial = ordinaryQuizOf({ answers: { q1: ["a"] } });
    const first = renderStep({ initial });
    pick("Option C");
    first.unmount();

    renderStep({ initial });

    expect(screen.getByRole("heading", { level: 2, name: HEADING_2 })).toBeInTheDocument();
    await waitFor(() => expect(checkedTexts()).toEqual(["Option C"]));
  });

  it("QS-draft-other-attempt restores nothing for another attempt", () => {
    const first = renderStep({ initial: ordinaryQuizOf({ answers: { q1: ["a"] } }) });
    pick("Option C");
    first.unmount();

    renderStep({ initial: ordinaryQuizOf({ attemptId: "attempt-2", answers: { q1: ["b"] } }) });

    expect(checkedTexts()).toEqual([]);
  });

  it("QS-draft-sent clears the draft once the question is checked", async () => {
    renderStep({ checkQuestion: async () => FIRST_RIGHT });
    pick("Option A");
    expect(window.sessionStorage.getItem(DRAFT_KEY)).not.toBeNull();

    await press(mainButton());

    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("QS-exam keeps no draft on the exam screen of a quiz above twelve questions", () => {
    const long = quizOf(Array.from({ length: 13 }, () => ({ correct: ["a"] })));
    const progress = { failedCount: 0, hasPassed: false, isClosed: false };
    const view = toQuizView(quizViewData(long, STEP_CHECK, progress, null));
    renderStep({ initial: { mode: "exam", view } });

    pick("Option B");

    expect(screen.getByRole("group", { name: quizNavigatorTitle })).toBeInTheDocument();
    expect(window.sessionStorage.length).toBe(0);
  });
});

describe("QuizStep return from the router cache", () => {
  /** Shows a page once, so the next render with the same id is one the router restored. */
  function restoredPage(options: Partial<QuizStepPageProps>): Step {
    const renderId = newRenderId();
    renderStep({ renderId }).unmount();
    return renderStep({ ...options, renderId });
  }

  it("QS-reread replaces the view when the server holds one checked answer more, with that attempt's draft", async () => {
    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ attemptId: "attempt-1", questionId: "q2", optionIds: ["c"] }),
    );
    const read = vi.fn<ReadLessonQuiz>(async () => ordinaryQuizOf({ answers: { q1: ["a"] } }));

    restoredPage({ read });

    expect(await screen.findByRole("heading", { level: 2, name: HEADING_2 })).toBeInTheDocument();
    expect(checkedTexts()).toEqual(["Option C"]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("QS-reread-attempt replaces the view when the same answers belong to another attempt", async () => {
    const answers = { q1: ["a"] };
    const read = vi.fn<ReadLessonQuiz>(async () =>
      ordinaryQuizOf({ attemptId: "attempt-2", answers }),
    );
    const checkQuestion = vi.fn<CheckQuizQuestion>(() => new Promise(() => undefined));
    const reply = deferred<LessonQuizView | null>();
    read.mockReturnValueOnce(reply.promise);
    restoredPage({ initial: ordinaryQuizOf({ answers }), read, checkQuestion });
    pick("Option C");

    await act(async () => reply.resolve(ordinaryQuizOf({ attemptId: "attempt-2", answers })));

    expect(checkedTexts()).toEqual([]);
  });

  it("QS-reread-same keeps the choice and takes the read's id when nothing is checked on either side", async () => {
    const reply = deferred<LessonQuizView | null>();
    const checkQuestion = vi.fn<CheckQuizQuestion>(async () => FIRST_RIGHT);
    restoredPage({ read: () => reply.promise, checkQuestion });
    pick("Option A");

    await act(async () => reply.resolve(ordinaryQuizOf({ attemptId: "attempt-of-the-read" })));

    expect(checkedTexts()).toEqual(["Option A"]);
    await press(mainButton());
    expect(checkQuestion.mock.calls[0]?.[2].attemptId).toBe("attempt-of-the-read");
  });

  it("QS-reread-late changes nothing when its reply lands after a check was pressed", async () => {
    const reply = deferred<LessonQuizView | null>();
    const checkQuestion = vi.fn<CheckQuizQuestion>().mockResolvedValueOnce({ kind: "failed" });
    restoredPage({ read: () => reply.promise, checkQuestion });
    pick("Option A");
    await press(mainButton());

    await act(async () =>
      reply.resolve(ordinaryQuizOf({ attemptId: "older", answers: { q1: ["b"] } })),
    );

    expect(screen.getByRole("heading", { level: 2, name: HEADING_1 })).toBeInTheDocument();
    expect(checkedTexts()).toEqual(["Option A"]);
    checkQuestion.mockResolvedValueOnce(FIRST_RIGHT);
    await press(mainButton());
    expect(checkQuestion.mock.calls[1]?.[2].attemptId).toBe("attempt-1");
  });

  it("QS-reread-new reads nothing on a new server render", () => {
    const read = vi.fn<ReadLessonQuiz>(async () => ordinaryQuizOf());

    renderStep({ read });

    expect(read).not.toHaveBeenCalled();
  });
});

describe("QuizStep load error", () => {
  /** The page as a refresh leaves it: the header's arrival runs on every server render. */
  function pageOf(initial: LessonQuizView | null, renderId: string): React.ReactElement {
    return (
      <>
        <StepArrival targetId={STEP_TITLE_ID} renderId={renderId} />
        <QuizStepPage initial={initial} renderId={renderId} />
      </>
    );
  }

  it("QP-load shows the load error with no question, no send and no restart when the quiz could not be read", () => {
    renderStep({ initial: null });

    expect(screen.getByRole("heading", { level: 2, name: quizLoadErrorTitle })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: quizSendLabel })).toBeNull();
    expect(screen.queryByRole("button", { name: quizRetryLabel })).toBeNull();
    const retry = screen.getByRole("button", { name: retryLabel });
    expect(retry).toHaveAccessibleDescription(quizLoadErrorTitle);
    fireEvent.click(retry);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: "the step title when the quiz loads",
      initial: ordinaryQuizOf(),
      focused: "Step title",
    },
    { name: "the error's title when it fails again", initial: null, focused: quizLoadErrorTitle },
  ])("QP-load-retry focuses $name", async ({ initial, focused }) => {
    const page = render(pageOf(null, "load-1"));
    refresh.mockImplementationOnce(() => page.rerender(pageOf(initial, "load-2")));

    await pressByName(retryLabel);

    await waitFor(() => expect(screen.getByRole("heading", { name: focused })).toHaveFocus());
  });
});

describe("QuizStep task block", () => {
  const task = <p>Task body</p>;

  it("QS-task opens the Задание block on arrival above the question, its h2 trigger controlling the body", () => {
    renderStep({ task });

    const heading = screen.getByRole("heading", { level: 2, name: taskBlockLabel });
    const trigger = within(heading).getByRole("button", { name: taskBlockLabel });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const body = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
    expect(body).toHaveClass("prose", "task-block-body");
    expect(body).toContainElement(screen.getByText("Task body"));
    const question = screen.getByRole("heading", { level: 2, name: HEADING_1 });
    expect(heading.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
  });

  it("QS-task-fold shows the block above question 1 only and keeps it folded when the quiz starts again", async () => {
    const view = ordinaryQuizOf({ attemptId: "attempt-2" }).view;
    renderStep({
      task,
      checkQuestion: async () => FIRST_RIGHT,
      restart: async () => ({ kind: "restarted", view }),
    });
    await pressByName(taskBlockLabel);
    expect(screen.getByText("Task body")).not.toBeVisible();
    pick("Option A");
    await press(mainButton());

    await press(mainButton());
    expect(screen.queryByRole("heading", { level: 2, name: taskBlockLabel })).toBeNull();
    await pressRestart();

    expect(screen.getByRole("button", { name: taskBlockLabel })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("QS-task-none draws no block for a lesson with a practice step", () => {
    renderStep({ task: null });
    expect(screen.queryByRole("heading", { level: 2, name: taskBlockLabel })).toBeNull();
  });

  it("QS-task-review draws no block over the review of a passed quiz", () => {
    renderStep({ task, initial: ordinaryQuizOf({ newest: PASSED_RECORD, hasPassed: true }) });

    expect(screen.queryByRole("heading", { level: 2, name: taskBlockLabel })).toBeNull();
  });
});

describe("QuizStep quiz rules note", () => {
  it("QS-note shows the lesson sentence on question 1 of an exam, and an ordinary quiz none", () => {
    const long = quizOf(Array.from({ length: 13 }, () => ({ correct: ["a"] })));
    const progress = { failedCount: 0, hasPassed: false, isClosed: false };
    const view = toQuizView(quizViewData(long, STEP_CHECK, progress, null));
    const exam = renderStep({ initial: { mode: "exam", view }, lessonOutcome: "in-progress" });
    expect(screen.getByText(quizRulesLessonSentence).parentElement).toHaveClass("quiz-intro");
    exam.unmount();

    renderStep({ lessonOutcome: "in-progress" });

    expect(screen.queryByText(quizRulesLessonSentence)).toBeNull();
  });
});

describe("QuizStep task block over task.md", () => {
  const lessonDir = `${FIXTURE_COURSE_ID}/00-basics/01-first`;
  let fixture: CourseFixture;

  beforeEach(() => {
    fixture = createCourseFixture();
    useCourseRoot(fixture.root);
  });
  afterEach(() => fixture.remove());

  /** The body the block's h2 trigger controls. */
  function blockBody(): HTMLElement {
    const trigger = screen.getByRole("button", { name: taskBlockLabel });
    const body = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
    if (body === null) throw new Error(`the ${taskBlockLabel} trigger controls no element`);
    return body;
  }

  it("QS-task-text shows task.md inside the task block", async () => {
    renderStep({ task: await TaskBlockBody({ lessonDir }) });

    expect(within(blockBody()).getByText("Do the first task.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: lessonTextErrorTitle })).toBeNull();
  });

  it("QS-task-error shows the text error with its retry inside the task block when task.md cannot be read", async () => {
    rmSync(fixture.path(`${lessonDir}/task.md`));

    renderStep({ task: await TaskBlockBody({ lessonDir }) });

    const body = blockBody();
    expect(
      within(body).getByRole("heading", { level: 2, name: lessonTextErrorTitle }),
    ).toBeVisible();
    expect(within(body).getByRole("button", { name: retryLabel })).toBeInTheDocument();
  });
});
