"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useState } from "react";
import { usePublishRestart } from "@/components/lesson-steps/step-state-context";
import { restartDisabledReason } from "@/lib/quiz/restart-state";
import type { QuizAnswer, QuizView } from "@/lib/quiz/view";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { type QuizAnswers, unansweredIndexes } from "./quiz-derive";
import type { ReadLessonQuiz } from "./use-ordinary-quiz";

// The exam's state (#36 design 6.0, #521 design 3): answers chosen, the shown question or summary,
// flags, a result shown or a send error. Nothing is stored, so every load of an open exam shows
// question 1 with no flags.

/** The server action sendQuizAnswers, passed down from the page so this module stays free of server code. */
export type SendQuizAnswers = (
  courseId: string,
  lessonId: string,
  body: { attemptNumber: number; answers: QuizAnswers },
) => Promise<QuizAnswer>;

/** A lesson's exam as the quiz step hands it to its session. */
export interface ExamQuiz {
  courseId: string;
  lessonId: string;
  /** The quiz check's title, the panel heading. */
  title: string;
  initial: QuizView;
  send: SendQuizAnswers;
  read: ReadLessonQuiz;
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
  view: QuizView;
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
  /** Reads the quiz again and shows what the server holds now, as a load would. */
  reread(): void;
}

const FIRST_QUESTION: QuizShown = { kind: "question", index: 0 };
const NO_FLAGS: ReadonlySet<string> = new Set();

export function useQuizSession(quiz: ExamQuiz): QuizSession {
  const router = useRouter();
  const [view, setView] = useState(quiz.initial);
  const [answers, setAnswers] = useState<QuizAnswers>(quiz.initial.lastAnswers ?? {});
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
      if (status === "blocked" && unansweredIndexes(view, next).length === 0) {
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

  const showView = useCallback((next: QuizView, isRefusal: boolean): void => {
    setView(next);
    setAnswers(next.lastAnswers ?? {});
    // AC127: after an answered send every question is unflagged.
    setFlags(NO_FLAGS);
    // A review brought by a send opens on the wrong questions.
    setReviewMode("wrong");
    setIsRefused(isRefusal);
    setStatus("idle");
  }, []);

  const send = useCallback((): void => {
    if (isSending || status === "session-expired") return;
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
          showView(answer.view, answer.kind === "refused");
          requestFocus("result");
          // The rail's "Завершено", check icon and module dialog are server-rendered, and this answer
          // holds a quiz state newer than the page's render. The refresh is a transition asked after
          // the result's updates, so the result block commits first and never waits for a page
          // render (#608).
          startTransition(() => {
            router.refresh();
          });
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
  }, [quiz, view, isSending, status, answers, showView, requestFocus, router]);

  // A page the router restored from its cache shows the quiz as it was then; one read brings what
  // the server holds now. A send pressed before it lands is answered as the existing refusal.
  const reread = useCallback((): void => {
    void quiz.read(quiz.courseId, quiz.lessonId).then(
      (read) => {
        if (read === null || read.mode !== "exam") return;
        const next = read.view;
        const isSameAttempt =
          view.state === next.state && view.attemptNumber === next.attemptNumber;
        if (isSameAttempt) return;
        showView(next, false);
        setShown(FIRST_QUESTION);
      },
      // A read that fails keeps what shows; the next send still meets the server's state.
      () => undefined,
    );
  }, [quiz, view, showView]);

  // "Пройти заново" sends nothing: it opens question 1 with the answers kept.
  const retry = useCallback((): void => showQuestion(0, "heading"), [showQuestion]);
  const disabledReason = restartDisabledReason({ mode: "exam", view }, { isRefused, isSending });
  usePublishRestart(disabledReason, disabledReason === null ? retry : null, null);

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
    reread,
  };
}
