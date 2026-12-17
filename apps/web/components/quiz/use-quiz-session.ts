"use client";

import { useCallback, useState } from "react";
import type { QuizAnswer, QuizView } from "@/lib/quiz/view";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";

// The quiz panel's state (#36 design 6.0). Radix unmounts an inactive tab panel, so the state lives in
// LessonTabs, which stays mounted, and the panel is controlled: answers chosen, a result shown or a send
// error survive a switch to another tab and back.

/** The server action sendQuizAnswers, passed down from the page so this module stays free of server code. */
export type SendQuizAnswers = (
  courseId: string,
  lessonId: string,
  body: { attemptNumber: number; answers: QuizSession["answers"] },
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
export type QuizFocusTarget = "result" | "summary" | "send-error";

export interface QuizSession {
  /** Null when the quiz could not be read on load (the panel's load error). */
  view: QuizView | null;
  answers: Readonly<Record<string, readonly string[]>>;
  status: QuizStatus;
  /** Whether the result block says the last send was refused. */
  isRefused: boolean;
  /** Counts focus requests, so a panel mounted later does not take an old one. */
  focus: { target: QuizFocusTarget; seq: number } | null;
  choose(questionId: string, optionIds: string[]): void;
  send(): void;
}

export function unansweredCount(view: QuizView, answers: QuizSession["answers"]): number {
  return view.questions.filter((question) => (answers[question.id] ?? []).length === 0).length;
}

export function useQuizSession(
  quiz: LessonQuiz | null,
  onAnswered: (() => void) | undefined,
): QuizSession {
  const [view, setView] = useState(quiz?.initial ?? null);
  const [answers, setAnswers] = useState<QuizSession["answers"]>(quiz?.initial?.lastAnswers ?? {});
  const [status, setStatus] = useState<QuizStatus>("idle");
  const [isRefused, setIsRefused] = useState(false);
  const [focus, setFocus] = useState<QuizSession["focus"]>(null);

  const requestFocus = useCallback((target: QuizFocusTarget): void => {
    setFocus((previous) => ({ target, seq: (previous?.seq ?? 0) + 1 }));
  }, []);

  const choose = useCallback(
    (questionId: string, optionIds: string[]): void => {
      // quiz.md "Sending": an answer changed during a send would differ from the one the server scores.
      if (status === "sending") return;
      setAnswers((previous) => ({ ...previous, [questionId]: optionIds }));
    },
    [status],
  );

  const send = useCallback((): void => {
    if (quiz === null || view === null || status === "sending" || status === "session-expired") {
      return;
    }
    if (unansweredCount(view, answers) > 0) {
      setStatus("blocked");
      requestFocus("summary");
      return;
    }
    setStatus("sending");
    quiz
      .send(quiz.courseId, quiz.lessonId, { attemptNumber: view.attemptNumber, answers })
      .then((answer) => {
        if (answer.kind === "answered" || answer.kind === "refused") {
          setView(answer.view);
          setAnswers(answer.view.lastAnswers ?? {});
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
  }, [quiz, view, status, answers, onAnswered, requestFocus]);

  return { view, answers, status, isRefused, focus, choose, send };
}
