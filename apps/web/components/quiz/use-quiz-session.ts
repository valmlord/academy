"use client";

import { useCallback, useState } from "react";
import type { QuizAnswer, QuizView } from "@/lib/quiz/view";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { type QuizAnswers, unansweredIndexes } from "./quiz-derive";

// The quiz panel's state (#36 design 6.0, #521 design 3). Radix unmounts an inactive tab panel, so the state
// lives in LessonTabs, which stays mounted, and the panel is controlled: answers chosen, the shown question or
// summary, flags, a result shown or a send error survive a switch to another tab and back. Nothing is stored
// across a load (#521 D1): every load of an open quiz shows question 1 with no flags.

/** The server action sendQuizAnswers, passed down from the page so this module stays free of server code. */
export type SendQuizAnswers = (
  courseId: string,
  lessonId: string,
  body: { attemptNumber: number; answers: QuizAnswers },
) => Promise<QuizAnswer>;

/** A lesson's quiz as the page hands it to the tabs. */
export interface LessonQuiz {
  courseId: string;
  lessonId: string;
  /** The quiz check's title, the panel heading. */
  title: string;
  /** Null when the page could not read the quiz: the panel shows its load error. */
  initial: QuizView | null;
  send: SendQuizAnswers;
}

export type QuizStatus = "idle" | "blocked" | "sending" | "send-error" | "session-expired";
export type QuizFocusTarget =
  | "result"
  | "error-summary"
  | "send-error"
  | "question-heading"
  | "question-option"
  | "summary-heading";
/** What an open quiz shows under its strip; `index` is 0-based. */
export type QuizShown = { kind: "question"; index: number } | { kind: "summary" };
/** Which questions the review lists: the wrong ones, or every one (AC130). */
export type QuizReviewMode = "wrong" | "all";

export interface QuizSession {
  /** Null when the quiz could not be read on load (the panel's load error). */
  view: QuizView | null;
  answers: QuizAnswers;
  status: QuizStatus;
  /** Whether the result block says the last send was refused. */
  isRefused: boolean;
  /** Read only while the quiz is open; a passed or closed quiz shows its review. */
  shown: QuizShown;
  /** The flagged question ids; never sent. */
  flags: ReadonlySet<string>;
  reviewMode: QuizReviewMode;
  /** Counts focus requests, so a panel mounted later does not take an old one. */
  focus: { target: QuizFocusTarget; seq: number } | null;
  choose(questionId: string, optionIds: string[]): void;
  send(): void;
  /** Shows question `index` and focuses its heading, or its first option (a summary entry). */
  showQuestion(index: number, focusOn: "heading" | "option"): void;
  showSummary(): void;
  toggleFlag(questionId: string): void;
  setReviewMode(mode: QuizReviewMode): void;
}

const FIRST_QUESTION: QuizShown = { kind: "question", index: 0 };
const NO_FLAGS: ReadonlySet<string> = new Set();

export function useQuizSession(
  quiz: LessonQuiz | null,
  onAnswered: (() => void) | undefined,
): QuizSession {
  const [view, setView] = useState(quiz?.initial ?? null);
  const [answers, setAnswers] = useState<QuizAnswers>(quiz?.initial?.lastAnswers ?? {});
  const [status, setStatus] = useState<QuizStatus>("idle");
  const [isRefused, setIsRefused] = useState(false);
  const [shown, setShown] = useState<QuizShown>(FIRST_QUESTION);
  const [flags, setFlags] = useState<ReadonlySet<string>>(NO_FLAGS);
  const [reviewMode, setReviewMode] = useState<QuizReviewMode>("wrong");
  const [focus, setFocus] = useState<QuizSession["focus"]>(null);
  // quiz.md "Sending": an answer or a view changed during a send would differ from what the server scores
  // and from the view its answer lands on.
  const isSending = status === "sending";

  const requestFocus = useCallback((target: QuizFocusTarget): void => {
    setFocus((previous) => ({ target, seq: (previous?.seq ?? 0) + 1 }));
  }, []);

  const choose = useCallback(
    (questionId: string, optionIds: string[]): void => {
      if (isSending) return;
      const next = { ...answers, [questionId]: optionIds };
      setAnswers(next);
      // The error summary and the messages go once nothing is left unanswered, and an answer taken back later
      // does not bring them back before the next send.
      if (status === "blocked" && view !== null && unansweredIndexes(view, next).length === 0) {
        setStatus("idle");
      }
    },
    [isSending, answers, status, view],
  );

  const showQuestion = useCallback(
    (index: number, focusOn: "heading" | "option"): void => {
      if (isSending) return;
      setShown({ kind: "question", index });
      requestFocus(focusOn === "option" ? "question-option" : "question-heading");
    },
    [isSending, requestFocus],
  );

  const showSummary = useCallback((): void => {
    if (isSending) return;
    setShown({ kind: "summary" });
    requestFocus("summary-heading");
  }, [isSending, requestFocus]);

  const toggleFlag = useCallback(
    (questionId: string): void => {
      if (isSending) return;
      setFlags((previous) => {
        const next = new Set(previous);
        if (!next.delete(questionId)) next.add(questionId);
        return next;
      });
    },
    [isSending],
  );

  const send = useCallback((): void => {
    if (quiz === null || view === null || isSending || status === "session-expired") return;
    if (unansweredIndexes(view, answers).length > 0) {
      setStatus("blocked");
      requestFocus("error-summary");
      return;
    }
    setStatus("sending");
    quiz
      .send(quiz.courseId, quiz.lessonId, { attemptNumber: view.attemptNumber, answers })
      .then((answer) => {
        if (answer.kind === "answered" || answer.kind === "refused") {
          setView(answer.view);
          setAnswers(answer.view.lastAnswers ?? {});
          // AC127: after an answered send every question is unflagged.
          setFlags(NO_FLAGS);
          // A review brought by a send opens on the wrong questions.
          setReviewMode("wrong");
          setIsRefused(answer.kind === "refused");
          setStatus("idle");
          requestFocus("result");
          // The quiz row in Проверки reads the check state; the bar's baseline does not move (design 6.2).
          onAnswered?.();
          return;
        }
        if (answer.kind === "unauthenticated") {
          setStatus("session-expired");
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
          return;
        }
        setStatus("send-error");
        requestFocus("send-error");
      })
      .catch(() => {
        setStatus("send-error");
        requestFocus("send-error");
      });
  }, [quiz, view, isSending, status, answers, onAnswered, requestFocus]);

  return {
    view,
    answers,
    status,
    isRefused,
    shown,
    flags,
    reviewMode,
    focus,
    choose,
    send,
    showQuestion,
    showSummary,
    toggleFlag,
    setReviewMode,
  };
}
