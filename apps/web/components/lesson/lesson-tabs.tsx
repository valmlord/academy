"use client";

import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useCheckRowsState } from "@/components/check-bar/check-rows-state";
import { QuizPanel } from "@/components/quiz/quiz-panel";
import { type LessonQuiz, useQuizSession } from "@/components/quiz/use-quiz-session";
import { StatusIcon } from "@/components/status-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isRunShown } from "@/lib/check-bar/status-line";
import {
  checksRunningTabSuffix,
  checksTabLabel,
  lessonTabsLabel,
  quizTabLabel,
  taskTabLabel,
  theoryTabLabel,
} from "@/lib/copy";
import { ChecksPanel } from "./checks-panel";
import { useLessonLayout } from "./lesson-layout-context";
import { LESSON_PANEL_IDS, LESSON_TRIGGER_IDS, type LessonTab, lessonTabOf } from "./lesson-panels";
import { useQuizBar } from "./quiz-bar-context";

export interface LessonTabsProps {
  initialTab: LessonTab;
  theory: ReactNode;
  task: ReactNode;
  /** Only a lesson with an environment and a counted check has the checks tab (AC2, AC103). */
  hasChecksTab: boolean;
  /** Only a lesson with a quiz check has the quiz tab (#36). */
  quiz: LessonQuiz | null;
  /** A lesson with no environment shows the quiz navigator as a rail beside the question (#521 D4). */
  hasEnvironment: boolean;
}

// design/pages/lesson F2.4, AC4, AC17: the tab comes from `?tab=` on arrival, and each selection replaces
// `?tab=` with history.replaceState (no new history entry), keeping the other parameters and the hash.
// Radix Tabs gives the roving tabindex, arrows, Home, End and automatic activation.
export function LessonTabs({
  initialTab,
  theory,
  task,
  hasChecksTab,
  quiz,
  hasEnvironment,
}: LessonTabsProps): ReactElement {
  const [tab, setTab] = useState<LessonTab>(initialTab);
  const layout = useLessonLayout();
  const showPane = layout?.showPane;
  const setOpenCheckResults = layout?.setOpenCheckResults;
  const checkView = layout?.checkView ?? null;
  // AC6: exactly while the check bar shows the run going, the trigger gains the running icon and
  // words that are read, not shown; the icon is `aria-hidden`, so only the words join the name.
  const isRunGoing = checkView !== null && isRunShown(checkView);
  const checkRows = useCheckRowsState(checkView);
  const checksHeading = usePendingHeadingFocus();
  const quizHeading = usePendingHeadingFocus();
  const quizBar = useQuizBar();
  const setIsQuizShown = quizBar?.setIsQuizShown;
  const setTakeQuiz = quizBar?.setTakeQuiz;
  // Called for every lesson, as hooks must be; a lesson without a quiz never renders the panel.
  const quizSession = useQuizSession(quiz, layout?.rereadCheckState);

  // AC7, AC18, B25: the check bar's results button shows the lesson pane first (one-pane mode),
  // selects the checks tab, writes `?tab=checks` and focuses the tab's heading. The bar draws the
  // button only while this is set, so a lesson without the tab never shows it.
  useEffect(() => {
    if (!hasChecksTab || showPane === undefined || setOpenCheckResults === undefined) return;
    setOpenCheckResults(() => {
      showPane("lesson");
      writeTabParam("checks");
      if (!checksHeading.focusNow()) setTab("checks");
    });
    return () => setOpenCheckResults(null);
  }, [hasChecksTab, showPane, setOpenCheckResults, checksHeading]);

  // quiz.md "Quiz check row in Проверки": "Пройти квиз" selects the quiz tab, writes `?tab=quiz` and
  // focuses its heading, which mounts only once the tab is selected.
  const takeQuiz = useCallback((): void => {
    writeTabParam("quiz");
    if (!quizHeading.focusNow()) setTab("quiz");
  }, [quizHeading]);

  // A lesson with no environment: its check bar is not drawn while Квиз is selected, and its "Пройти квиз"
  // is this tab list's own (AC131).
  useEffect(() => {
    setIsQuizShown?.(tab === "quiz");
  }, [tab, setIsQuizShown]);
  useEffect(() => {
    if (quiz === null || setTakeQuiz === undefined) return;
    setTakeQuiz(takeQuiz);
    return () => setTakeQuiz(null);
  }, [quiz, setTakeQuiz, takeQuiz]);

  function select(value: string): void {
    const selected = lessonTabOf(value);
    if (selected === undefined) return;
    setTab(selected);
    writeTabParam(selected);
  }

  return (
    <Tabs value={tab} onValueChange={select} activationMode="automatic">
      <TabsList variant="line" aria-label={lessonTabsLabel}>
        <TabTrigger value="theory">{theoryTabLabel}</TabTrigger>
        <TabTrigger value="task">{taskTabLabel}</TabTrigger>
        {hasChecksTab ? (
          <TabTrigger value="checks">
            {checksTabLabel}
            {isRunGoing ? (
              <>
                <StatusIcon kind="running" />
                <span className="sr-only">{checksRunningTabSuffix}</span>
              </>
            ) : null}
          </TabTrigger>
        ) : null}
        {quiz === null ? null : <TabTrigger value="quiz">{quizTabLabel}</TabTrigger>}
      </TabsList>
      <TabsContent
        value="theory"
        id={LESSON_PANEL_IDS.theory}
        aria-labelledby={LESSON_TRIGGER_IDS.theory}
      >
        {theory}
      </TabsContent>
      <TabsContent
        value="task"
        id={LESSON_PANEL_IDS.task}
        aria-labelledby={LESSON_TRIGGER_IDS.task}
      >
        {task}
      </TabsContent>
      {hasChecksTab ? (
        <TabsContent
          value="checks"
          id={LESSON_PANEL_IDS.checks}
          aria-labelledby={LESSON_TRIGGER_IDS.checks}
        >
          <ChecksPanel
            headingRef={checksHeading.attach}
            view={checkView}
            rows={checkRows}
            onTakeQuiz={quiz === null ? undefined : takeQuiz}
          />
        </TabsContent>
      ) : null}
      {quiz === null ? null : (
        <TabsContent
          value="quiz"
          id={LESSON_PANEL_IDS.quiz}
          aria-labelledby={LESSON_TRIGGER_IDS.quiz}
        >
          <QuizPanel
            title={quiz.title}
            headingRef={quizHeading.attach}
            session={quizSession}
            layout={hasEnvironment ? "stacked" : "rail"}
          />
        </TabsContent>
      )}
    </Tabs>
  );
}

function TabTrigger({ value, children }: { value: LessonTab; children: ReactNode }): ReactElement {
  return (
    <TabsTrigger
      variant="line"
      value={value}
      id={LESSON_TRIGGER_IDS[value]}
      aria-controls={LESSON_PANEL_IDS[value]}
    >
      {children}
    </TabsTrigger>
  );
}

interface PendingHeadingFocus {
  attach(heading: HTMLHeadingElement | null): void;
  /** Focuses the heading when it is mounted, else leaves the focus pending; says which. */
  focusNow(): boolean;
}

// Radix renders an inactive panel empty, so a tab's heading exists only once its tab is selected: a
// focus asked for before that is taken by the heading when it mounts.
function usePendingHeadingFocus(): PendingHeadingFocus {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const isPendingRef = useRef(false);
  const attach = useCallback((heading: HTMLHeadingElement | null): void => {
    headingRef.current = heading;
    if (heading === null || !isPendingRef.current) return;
    isPendingRef.current = false;
    heading.focus();
  }, []);
  const focusNow = useCallback((): boolean => {
    const heading = headingRef.current;
    if (heading !== null) {
      heading.focus();
      return true;
    }
    isPendingRef.current = true;
    return false;
  }, []);
  return useMemo(() => ({ attach, focusNow }), [attach, focusNow]);
}

/** Replaces `?tab=` (AC17, AC18), keeping the other parameters and the hash. */
function writeTabParam(tab: LessonTab): void {
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);
  // State null on purpose: Next's patched replaceState treats a state carrying its own `__NA`
  // marker as an internal call and skips syncing useSearchParams, which the sign-in-again link
  // reads (AC17).
  window.history.replaceState(null, "", url);
}
