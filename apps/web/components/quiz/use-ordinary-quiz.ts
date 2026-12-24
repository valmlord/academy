"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { usePublishRestart } from "@/components/lesson-steps/step-state-context";
import {
  quizCheckErrorText,
  quizCheckRefusals,
  quizRestartErrorText,
  quizVerdictWords,
} from "@/lib/copy";
import type {
  CheckedQuestionView,
  LessonQuizView,
  OrdinaryQuizResultView,
  OrdinaryQuizView,
  QuestionAnswer,
  RestartAnswer,
} from "@/lib/quiz/view";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { clearQuizDraft, draftAttemptId, readQuizDraft, writeQuizDraft } from "./quiz-draft";

// The ordinary quiz's session (quiz.md "Ordinary mode (#525)"): one question at a time, each checked by
// the server. It takes the server's view once; after that only an answer of an action or the one
// re-read changes it, never new props, so the last verdict stays until the learner goes on although the
// page behind it has refreshed.

/** The server actions, passed down from the page so this module stays free of server code. */
export type CheckQuizQuestion = (
  courseId: string,
  lessonId: string,
  body: { attemptId: string; questionId: string; optionIds: readonly string[] },
) => Promise<QuestionAnswer>;
export type RestartQuiz = (
  courseId: string,
  lessonId: string,
  body: { attemptId: string },
) => Promise<RestartAnswer>;
export type ReadLessonQuiz = (courseId: string, lessonId: string) => Promise<LessonQuizView | null>;

export interface OrdinaryQuiz {
  courseId: string;
  lessonId: string;
  initial: OrdinaryQuizView;
  checkQuestion: CheckQuizQuestion;
  restart: RestartQuiz;
  read: ReadLessonQuiz;
}

export type OrdinaryScreen =
  /** `index` is 0-based. */
  { kind: "question"; index: number } | { kind: "result"; result: OrdinaryQuizResultView };

export type OrdinaryPhase =
  | { kind: "choosing" }
  /** `messageBefore` returns when a restart drops this check and then fails. */
  | { kind: "checking"; messageBefore: string | null }
  | { kind: "checked"; verdict: CheckedQuestionView }
  | { kind: "session-expired" };

interface OrdinaryState {
  view: OrdinaryQuizView;
  screen: OrdinaryScreen;
  chosen: readonly string[];
  phase: OrdinaryPhase;
  /** Right above "Проверить", or above the result a refusal brought. */
  message: string | null;
}

export type OrdinaryFocusTarget = "question" | "result";

export interface OrdinaryQuizSession extends OrdinaryState {
  /** What the step's status element says; each text once. */
  announcement: string;
  /** Counts focus requests, so the same target can be asked for twice. */
  focus: { target: OrdinaryFocusTarget; seq: number } | null;
  choose(optionIds: string[]): void;
  check(): void;
  /** After a verdict: the next question or the result. */
  goOn(): void;
  /** Reads the quiz again and shows what the server holds now, unless nothing changed. */
  reread(): void;
}

const NOTHING_CHOSEN: readonly string[] = [];

function screenOf(view: OrdinaryQuizView): OrdinaryScreen {
  if (view.result !== null) return { kind: "result", result: view.result };
  // The checked questions are a prefix, so their count is the first unchecked one.
  return { kind: "question", index: Math.min(view.checked.length, view.questions.length - 1) };
}

function arrivalAt(
  view: OrdinaryQuizView,
  screen: OrdinaryScreen,
  message: string | null = null,
): OrdinaryState {
  return { view, screen, chosen: NOTHING_CHOSEN, phase: { kind: "choosing" }, message };
}

function withDraft(state: OrdinaryState, draftKey: string): OrdinaryState {
  if (state.screen.kind !== "question") return state;
  const question = state.view.questions[state.screen.index];
  const chosen = question === undefined ? null : readQuizDraft(draftKey, state.view, question.id);
  return chosen === null ? state : { ...state, chosen };
}

/** What two reads of one attempt share; rendered text is left out. */
function progressOf({ attemptId, checked, result }: OrdinaryQuizView): string {
  return JSON.stringify([
    // With nothing checked every read shows a fresh id, which says nothing about the attempt.
    checked.length === 0 ? null : attemptId,
    checked.map(({ questionId, optionIds }) => [questionId, optionIds]),
    result === null
      ? null
      : [
          result.isPassed,
          result.correctCount,
          result.questionCount,
          result.requiredCorrect,
          result.isPassed ? result.answers : null,
        ],
  ]);
}

export function useOrdinaryQuiz(quiz: OrdinaryQuiz, draftKey: string): OrdinaryQuizSession {
  // The step builds `quiz` anew on every render, so the callbacks below depend on its fields.
  const { courseId, lessonId, checkQuestion, restart: sendRestart, read } = quiz;
  const router = useRouter();
  const [state, setState] = useState<OrdinaryState>(() =>
    arrivalAt(quiz.initial, screenOf(quiz.initial)),
  );
  const [restartError, setRestartError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [focus, setFocus] = useState<OrdinaryQuizSession["focus"]>(null);
  // Orders the replies: every check and every restart raises it, and a reply counts only while it is
  // still the value its request started with. The re-read notes the value and never raises it, so a
  // press made meanwhile drops the re-read's older state. That is enough only because Next sends server
  // actions one after another: a re-read by a plain fetch would need the replies to raise it too.
  const requestSeqRef = useRef(0);
  const isRestartingRef = useRef(false);

  // After mount, so the server HTML and the first client render agree.
  const isDraftReadRef = useRef(false);
  useEffect(() => {
    if (isDraftReadRef.current) return;
    isDraftReadRef.current = true;
    setState((current) => withDraft(current, draftKey));
  }, [draftKey]);

  const requestFocus = useCallback((target: OrdinaryFocusTarget): void => {
    setFocus((previous) => ({ target, seq: (previous?.seq ?? 0) + 1 }));
  }, []);

  // The rail's statuses are server-rendered. A transition, so the answer's own updates commit first.
  const refreshPage = useCallback((): void => {
    startTransition(() => {
      router.refresh();
    });
  }, [router]);

  const { view, screen, chosen, phase, message } = state;

  const choose = useCallback(
    (optionIds: string[]): void => {
      if (screen.kind !== "question" || phase.kind !== "choosing") return;
      const question = view.questions[screen.index];
      if (question === undefined) return;
      setState((current) => ({ ...current, chosen: optionIds }));
      writeQuizDraft(draftKey, {
        attemptId: draftAttemptId(view),
        questionId: question.id,
        optionIds,
      });
    },
    [view, screen, phase, draftKey],
  );

  const showCheckAnswer = useCallback(
    (answer: QuestionAnswer): void => {
      switch (answer.kind) {
        case "answered": {
          const { verdict } = answer;
          clearQuizDraft(draftKey);
          setState((current) => ({
            ...current,
            view: answer.view,
            phase: { kind: "checked", verdict },
          }));
          setAnnouncement(verdict.isCorrect ? quizVerdictWords.correct : quizVerdictWords.wrong);
          if (answer.view.result !== null) refreshPage();
          return;
        }
        case "refused": {
          const text = quizCheckRefusals[answer.reason];
          const next = screenOf(answer.view);
          clearQuizDraft(draftKey);
          setState(arrivalAt(answer.view, next, text));
          setAnnouncement(text);
          if (next.kind === "result") {
            // The button that held focus is gone with the question.
            requestFocus("result");
            refreshPage();
          }
          return;
        }
        case "unauthenticated":
          setState((current) => ({ ...current, phase: { kind: "session-expired" } }));
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
          return;
        default:
          setState((current) => ({
            ...current,
            phase: { kind: "choosing" },
            message: quizCheckErrorText,
          }));
          setAnnouncement(quizCheckErrorText);
      }
    },
    [draftKey, requestFocus, refreshPage],
  );

  const check = useCallback((): void => {
    if (screen.kind !== "question" || phase.kind !== "choosing" || chosen.length === 0) return;
    const question = view.questions[screen.index];
    if (question === undefined || isRestartingRef.current) return;
    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;
    setState((current) => ({
      ...current,
      phase: { kind: "checking", messageBefore: message },
      message: null,
    }));
    setRestartError(null);
    setAnnouncement("");
    const body = { attemptId: view.attemptId, questionId: question.id, optionIds: chosen };
    checkQuestion(courseId, lessonId, body)
      .catch((): QuestionAnswer => ({ kind: "failed" }))
      .then((answer) => {
        if (requestSeqRef.current === seq) showCheckAnswer(answer);
      });
  }, [courseId, lessonId, checkQuestion, view, screen, phase, chosen, message, showCheckAnswer]);

  const goOn = useCallback((): void => {
    if (phase.kind !== "checked" || isRestartingRef.current) return;
    const next = screenOf(view);
    setState(arrivalAt(view, next));
    setRestartError(null);
    setAnnouncement("");
    requestFocus(next.kind);
  }, [view, phase, requestFocus]);

  const showRestartAnswer = useCallback(
    (answer: RestartAnswer): void => {
      if (answer.kind === "restarted") {
        clearQuizDraft(draftKey);
        // The view still holds the last finished result until question 1 is checked; a restart is past it.
        setState(arrivalAt(answer.view, { kind: "question", index: 0 }));
        requestFocus("question");
        // A dropped reply of the last check may have finished the attempt.
        refreshPage();
        return;
      }
      if (answer.kind === "refused") {
        clearQuizDraft(draftKey);
        setState(arrivalAt(answer.view, screenOf(answer.view)));
      } else {
        // The reply of a check in flight was dropped by the press, so nothing else ends "checking".
        setState((current) =>
          current.phase.kind === "checking"
            ? { ...current, phase: { kind: "choosing" }, message: current.phase.messageBefore }
            : current,
        );
      }
      if (answer.kind === "unauthenticated") {
        setState((current) =>
          current.phase.kind === "choosing"
            ? { ...current, phase: { kind: "session-expired" } }
            : current,
        );
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        return;
      }
      setRestartError(quizRestartErrorText);
      setAnnouncement(quizRestartErrorText);
    },
    [draftKey, requestFocus, refreshPage],
  );

  const attemptId = view.attemptId;
  const restart = useCallback((): void => {
    if (isRestartingRef.current) return;
    isRestartingRef.current = true;
    requestSeqRef.current += 1;
    setState((current) => ({ ...current, message: null }));
    setRestartError(null);
    setAnnouncement("");
    sendRestart(courseId, lessonId, { attemptId })
      .catch((): RestartAnswer => ({ kind: "failed" }))
      .then((answer) => {
        isRestartingRef.current = false;
        showRestartAnswer(answer);
      });
  }, [courseId, lessonId, sendRestart, attemptId, showRestartAnswer]);
  usePublishRestart(null, restart, restartError);

  const reread = useCallback((): void => {
    const seq = requestSeqRef.current;
    void read(courseId, lessonId).then(
      (answer) => {
        if (answer === null || answer.mode !== "ordinary" || requestSeqRef.current !== seq) return;
        const next = answer.view;
        const replacement = withDraft(arrivalAt(next, screenOf(next)), draftKey);
        setState((current) =>
          progressOf(current.view) === progressOf(next)
            ? // The server may hold a row a restart emptied, and the next check needs that row's id.
              { ...current, view: { ...current.view, attemptId: next.attemptId } }
            : replacement,
        );
      },
      // A read that fails keeps what shows; the next check still meets the server's state.
      () => undefined,
    );
  }, [courseId, lessonId, read, draftKey]);

  return { ...state, announcement, focus, choose, check, goOn, reread };
}
