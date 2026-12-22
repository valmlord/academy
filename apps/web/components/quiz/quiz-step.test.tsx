import { rmSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type StepState,
  StepStateProvider,
  useStepState,
} from "@/components/lesson-steps/step-state-context";
import {
  lessonTextErrorTitle,
  quizErrorEntry,
  quizFlagLabel,
  quizNavigatorTitle,
  quizNextLabel,
  quizPassedTitle,
  quizPreviousLabel,
  quizQuestionHeading,
  quizRequiredLine,
  quizRetryLabel,
  quizRulesAnswersSentence,
  quizRulesClosesLessonSentence,
  quizRulesLessonSentence,
  quizRulesScoreOnlySentence,
  quizScoreLine,
  quizSendLabel,
  quizUnansweredTitle,
  retryLabel,
  stepNextLabel,
  taskBlockLabel,
} from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { LessonOutcome } from "@/lib/progress/rules";
import { type QuizAnswer, type QuizView, toQuizView } from "@/lib/quiz/view";
import { type QuizProgress, type QuizRecord, quizViewData } from "@/lib/quiz/view-data";
import { type CourseFixture, createCourseFixture, FIXTURE_COURSE_ID } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import { quizCheckOf, quizOf } from "@/test/quiz-fixtures";
import { quizDraftKey } from "./quiz-draft";
import { QuizStep } from "./quiz-step";
import { TaskBlockBody } from "./task-block";
import type { LessonQuiz, ReadLessonQuiz, SendQuizAnswers } from "./use-quiz-session";

// U-quiz (#531): the quiz step in the ordinary mode (one question per screen, the send on the
// last), the "Задание" block of a lesson with no practice step, the draft, the quiz state it shares
// with "Далее" and the rail, and the one re-read of a page the router restores from its cache. The
// exam screen is quiz-panel.test.tsx's.

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// TaskBlockBody reads task.md through it; the fake reads a fixture root from disk.
vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);

const QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);
// passScore 0.8 of two questions needs both right.
const CHECK = quizCheckOf(0.8, 3);
const OPEN: QuizProgress = { failedCount: 0, hasPassed: false, isClosed: false };
const FAILED_ONCE: QuizProgress = { failedCount: 1, hasPassed: false, isClosed: false };
const PASSED: QuizProgress = { failedCount: 0, hasPassed: true, isClosed: false };
const FIRST: QuizRecord = {
  attemptNumber: 1,
  answers: { q1: ["a"], q2: ["a"] },
  correctCount: 1,
  questionCount: 2,
};
const ALL_RIGHT: QuizRecord = {
  attemptNumber: 1,
  answers: { q1: ["a"], q2: ["b"] },
  correctCount: 2,
  questionCount: 2,
};
const OPEN_VIEW = toQuizView(quizViewData(QUIZ, CHECK, OPEN, null));
const HEADING_1 = quizQuestionHeading(1, 2);
const HEADING_2 = quizQuestionHeading(2, 2);
const USER_ID = "user";
const DRAFT_KEY = quizDraftKey(USER_ID, "c", "l");
const PRACTICE: NextStepTarget = {
  kind: "step",
  lessonId: "l",
  step: "practice",
  href: "/courses/c/lessons/l/practice",
};

let renderSeq = 0;

function newRenderId(): string {
  renderSeq += 1;
  return `render-${renderSeq}`;
}

function viewOf(progress: QuizProgress, record: QuizRecord | null): QuizView {
  return toQuizView(quizViewData(QUIZ, CHECK, progress, record));
}

function answered(progress: QuizProgress, record: QuizRecord): QuizAnswer {
  return { kind: "answered", view: viewOf(progress, record) };
}

interface StepOptions {
  send?: SendQuizAnswers;
  read?: ReadLessonQuiz;
  initial?: QuizView | null;
  task?: ReactNode | null;
  renderId?: string;
  isPracticeLocked?: boolean;
  lessonOutcome?: LessonOutcome | null;
  hasPractice?: boolean;
}

interface Step {
  /** The page's shared step state as the last render left it. */
  state(): StepState | null;
  unmount(): void;
}

// Hands the test the provider's state: what "Далее" and the rail's quiz mark read.
function StateProbe({ onState }: { onState: (state: StepState | null) => void }): null {
  onState(useStepState());
  return null;
}

function renderStep({
  send = vi.fn<SendQuizAnswers>(),
  read = vi.fn<ReadLessonQuiz>(async () => OPEN_VIEW),
  initial = OPEN_VIEW,
  task = null,
  renderId = newRenderId(),
  isPracticeLocked = false,
  // A first visit to a lesson with practice: rules note row V4.
  lessonOutcome = "not-started",
  hasPractice = true,
}: StepOptions = {}): Step {
  const quiz: LessonQuiz = {
    courseId: "c",
    lessonId: "l",
    title: "Quiz title",
    initial,
    send,
    read,
  };
  let latest: StepState | null = null;
  const page: ReactElement = (
    <StepStateProvider
      initialQuizState={initial?.state ?? null}
      isPracticeLocked={isPracticeLocked}
    >
      <StateProbe
        onState={(state) => {
          latest = state;
        }}
      />
      <QuizStep
        quiz={quiz}
        userId={USER_ID}
        renderId={renderId}
        task={task}
        next={PRACTICE}
        lessonOutcome={lessonOutcome}
        hasPractice={hasPractice}
      />
    </StepStateProvider>
  );
  const { unmount } = render(page);
  return { state: () => latest, unmount };
}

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

function checkedTexts(): (string | null | undefined)[] {
  return Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"]')).map(
    (radio) => radio.closest("label")?.textContent,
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

/** Answers both questions and sends from question 2. */
async function answerBothAndSend(first: string, second: string): Promise<void> {
  pick(first);
  await pressByName(quizNextLabel);
  pick(second);
  await pressByName(quizSendLabel);
}

function stepEndNext(): HTMLElement | null {
  return screen.queryByRole("link", { name: stepNextLabel });
}

afterEach(() => {
  window.sessionStorage.clear();
});

describe("QuizStep ordinary mode", () => {
  it("QS-views shows one question per screen with its own progress heading, no flag and no navigator", async () => {
    renderStep();

    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 3, name: HEADING_1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: quizPreviousLabel })).toBeNull();
    expect(screen.queryByRole("button", { name: quizSendLabel })).toBeNull();
    expect(screen.queryByRole("button", { name: quizFlagLabel })).toBeNull();
    expect(screen.queryByRole("group", { name: quizNavigatorTitle })).toBeNull();
    expect(document.querySelector(".question-progress > div")).toHaveAttribute(
      "aria-hidden",
      "true",
    );

    await pressByName(quizNextLabel);

    expect(screen.getByRole("heading", { level: 3, name: HEADING_2 })).toHaveFocus();
    expect(screen.getByRole("button", { name: quizPreviousLabel })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    expect(screen.getByRole("button", { name: quizSendLabel })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: quizNextLabel })).toBeNull();
  });

  it("QS-blocked sends nothing with question 1 unanswered: the error summary on question 2 takes focus, its entry the first option", async () => {
    const send = vi.fn<SendQuizAnswers>();
    renderStep({ send });
    await pressByName(quizNextLabel);
    pick("Option B");

    await pressByName(quizSendLabel);

    expect(send).not.toHaveBeenCalled();
    const summary = screen.getByRole("group", { name: quizUnansweredTitle(1) });
    expect(summary).toHaveFocus();
    const options = shownGroup();
    expect(summary.compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    await press(within(summary).getByRole("button", { name: quizErrorEntry(1, 2, "single") }));
    expect(shownGroup()).toHaveAccessibleName(HEADING_1);
    expect(within(shownGroup()).getAllByRole("radio")[0]).toHaveFocus();
  });

  it("QS-failed puts the result block above question 2 with the retry default and the send secondary, and the step end after it", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(FAILED_ONCE, FIRST));
    renderStep({ send });
    expect(stepEndNext()).toBeNull();

    await answerBothAndSend("Option A", "Option A");

    const result = await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });
    await waitFor(() => expect(result).toHaveFocus());
    const heading = screen.getByRole("heading", { level: 3, name: HEADING_2 });
    expect(result.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(within(result).getByRole("button", { name: quizRetryLabel })).toHaveAttribute(
      "data-variant",
      "default",
    );
    expect(screen.getByRole("button", { name: quizSendLabel })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    expect(stepEndNext()).toHaveAttribute("href", PRACTICE.href);

    await press(within(result).getByRole("button", { name: quizRetryLabel }));

    expect(screen.getByRole("heading", { level: 3, name: HEADING_1 })).toHaveFocus();
    expect(checkedTexts()).toEqual(["Option A"]);
    expect(screen.queryByRole("group", { name: quizScoreLine(1, 2, 2) })).toBeNull();
    expect(stepEndNext()).toBeNull();
  });

  it("QS-passed publishes the passed state at once and shows the review with the step end", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(PASSED, ALL_RIGHT));
    const step = renderStep({ send });
    expect(step.state()?.quizState).toBe("open");

    await answerBothAndSend("Option A", "Option B");

    await screen.findByText(quizPassedTitle);
    expect(step.state()?.quizState).toBe("passed");
    expect(step.state()?.nextVariant).toBe("default");
    expect(screen.getByText("Explanation 2")).toBeInTheDocument();
    expect(stepEndNext()).toHaveAttribute("data-variant", "default");
  });

  it("QS-gate lifts the gated step end on a send that passes, focus staying on the result block", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(PASSED, ALL_RIGHT));
    const step = renderStep({ send, isPracticeLocked: true });
    expect(step.state()?.isNextGated).toBe(true);

    await answerBothAndSend("Option A", "Option B");

    const result = await screen.findByRole("group", { name: quizPassedTitle });
    await waitFor(() => expect(result).toHaveFocus());
    expect(step.state()?.isNextGated).toBe(false);
    expect(stepEndNext()).toHaveAttribute("href", PRACTICE.href);
    expect(result).toHaveFocus();
  });
});

describe("QuizStep draft", () => {
  it("QS-draft returns to the shown question and its answers after the page is shown again", async () => {
    const first = renderStep();
    pick("Option C");
    await pressByName(quizNextLabel);
    first.unmount();

    renderStep();

    expect(await screen.findByRole("heading", { level: 3, name: HEADING_2 })).toBeInTheDocument();
    await pressByName(quizPreviousLabel);
    expect(checkedTexts()).toEqual(["Option C"]);
  });

  it("QS-draft-sent clears the draft once a send is answered with a result", async () => {
    const send = vi.fn<SendQuizAnswers>().mockResolvedValueOnce(answered(FAILED_ONCE, FIRST));
    renderStep({ send });
    await answerBothAndSend("Option A", "Option A");

    await screen.findByRole("group", { name: quizScoreLine(1, 2, 2) });

    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("QS-exam keeps no draft on the exam screen of a quiz above twelve questions", async () => {
    const long = quizOf(Array.from({ length: 13 }, () => ({ correct: ["a"] })));
    renderStep({ initial: toQuizView(quizViewData(long, CHECK, OPEN, null)) });

    pick("Option B");

    expect(screen.getByRole("group", { name: quizNavigatorTitle })).toBeInTheDocument();
    expect(window.sessionStorage.length).toBe(0);
  });
});

describe("QuizStep return from the router cache", () => {
  it("QS-reread reads the quiz once when the same render shows again and shows the state the server holds now", async () => {
    const renderId = newRenderId();
    const first = renderStep({ renderId });
    first.unmount();
    const read = vi.fn<ReadLessonQuiz>(async () => viewOf(PASSED, ALL_RIGHT));

    renderStep({ renderId, read });

    expect(await screen.findByText(quizPassedTitle)).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("QS-reread-new reads nothing on a new server render", () => {
    const read = vi.fn<ReadLessonQuiz>(async () => OPEN_VIEW);

    renderStep({ read });

    expect(read).not.toHaveBeenCalled();
  });
});

describe("QuizStep task block", () => {
  const task = <p>Task body</p>;

  it("QS-task opens the Задание block on arrival above the check title, its h2 trigger controlling the body", () => {
    renderStep({ task });

    const heading = screen.getByRole("heading", { level: 2, name: taskBlockLabel });
    const trigger = within(heading).getByRole("button", { name: taskBlockLabel });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const body = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
    expect(body).toHaveClass("prose", "task-block-body");
    expect(body).toContainElement(screen.getByText("Task body"));
    const title = screen.getByRole("heading", { level: 2, name: "Quiz title" });
    expect(heading.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it("QS-task-fold shows the block above question 1 only and keeps it folded when question 1 shows again", async () => {
    renderStep({ task });
    await pressByName(taskBlockLabel);
    expect(screen.getByText("Task body")).not.toBeVisible();

    await pressByName(quizNextLabel);
    expect(screen.queryByRole("heading", { level: 2, name: taskBlockLabel })).toBeNull();
    await pressByName(quizPreviousLabel);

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
    renderStep({ task, initial: viewOf(PASSED, ALL_RIGHT) });

    expect(screen.queryByRole("heading", { level: 2, name: taskBlockLabel })).toBeNull();
  });
});

describe("QuizStep quiz rules note", () => {
  const V4_NOTE = [
    quizRulesScoreOnlySentence,
    quizRulesAnswersSentence,
    quizRulesClosesLessonSentence,
  ].join(" ");

  function isBefore(first: Element, second: Element): boolean {
    return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  }

  it("QS-note shows the lesson's note right after the quiz header on question 1 and hides it on question 2", async () => {
    renderStep();

    const note = screen.getByText(V4_NOTE);
    expect(note.parentElement).toHaveClass("quiz-intro");
    expect(isBefore(screen.getByText(quizRequiredLine(2, 2)), note)).toBe(true);
    expect(isBefore(note, screen.getByRole("heading", { level: 3, name: HEADING_1 }))).toBe(true);

    await pressByName(quizNextLabel);

    expect(screen.queryByText(V4_NOTE)).toBeNull();
  });

  it("QS-note-no-practice shows only the lesson sentence below the task block on a lesson with no practice", () => {
    renderStep({ task: <p>Task body</p>, hasPractice: false, lessonOutcome: "in-progress" });

    const note = screen.getByText(quizRulesLessonSentence);
    expect(isBefore(screen.getByText("Task body"), note)).toBe(true);
  });

  it("QS-note-load-error shows no note while the quiz failed to load", () => {
    renderStep({ initial: null });

    expect(screen.queryByText(quizRulesScoreOnlySentence, { exact: false })).toBeNull();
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
