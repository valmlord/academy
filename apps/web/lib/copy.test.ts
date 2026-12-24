// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  attemptNumberLabel,
  attemptSummaryNotCountedNote,
  attemptSummaryPassed,
  checkStateErrorTitle,
  checksEmptyText,
  checksHeading,
  checksPassedStatus,
  checksRunningTabSuffix,
  checksTabLabel,
  closedChecksNote,
  historyEmptyText,
  historyErrorHeading,
  historyHeading,
  historyRemovedCheckNote,
  InvalidLessonCountError,
  type KeyHintPart,
  lastAttemptChecksNote,
  lessonNotPassedStatus,
  lessonPassedCountStatus,
  mentorRemarksEmptyText,
  mentorRemarksErrorText,
  mentorRemarksHeading,
  moduleNavigationLabel,
  moduleUncountedLessonsNote,
  openQuizLabel,
  quizCheckErrorText,
  quizCheckingLabel,
  quizCheckRefusals,
  quizLeftStatus,
  quizNewAttemptLine,
  quizNextLabel,
  quizPassedResultLine,
  quizPreviousLabel,
  quizQuestionHints,
  quizRestartAfterSendReason,
  quizRestartErrorText,
  quizRetryLabel,
  quizRulesLessonSentence,
  quizVerdictLabel,
  railProgressLabel,
  regionKeyHint,
  regionKeyHintMac,
  regionKeyHintMacParts,
  regionKeyHintParts,
  runnerErrorChecksNote,
  signInAgainFirstReason,
  stepLinkLabels,
  stepTitle,
  tableOfContentsHeading,
  taskBlockLabel,
  theoryPageLinkLabel,
  theoryRowNote,
} from "./copy";

// The key hint is rendered from its parts with nothing between them, so the hint's textContent is the joined
// parts; e2e/terminal.spec.ts compares that textContent with the string exactly.

function joined(parts: readonly KeyHintPart[]): string {
  return parts.map((part) => part.text).join("");
}

describe("key hint parts", () => {
  it("join to the key hint exactly", () => {
    expect(joined(regionKeyHintParts)).toBe(regionKeyHint);
  });

  it("join to the macOS key hint exactly", () => {
    expect(joined(regionKeyHintMacParts)).toBe(regionKeyHintMac);
  });
});

// The expected strings are the examples of design/flows/checks.md "Check bar status line".
describe("check bar status builders", () => {
  it.each([
    {
      id: "U-copy-1a",
      call: "checksPassedStatus(0, 1)",
      text: checksPassedStatus(0, 1),
      example: "Пройдено: 0 из 1",
    },
    {
      id: "U-copy-1b",
      call: "lessonPassedCountStatus(1, 2)",
      text: lessonPassedCountStatus(1, 2),
      example: "Урок пройден. Пройдено: 1 из 2",
    },
    {
      id: "U-copy-1c",
      call: "lessonNotPassedStatus(2, 3)",
      text: lessonNotPassedStatus(2, 3),
      example: "Урок завершён: не пройден. Пройдено: 2 из 3",
    },
    {
      id: "U-copy-1d",
      call: "closedChecksNote(1)",
      text: closedChecksNote(1),
      example: "Закрытых проверок: 1",
    },
    {
      id: "U-copy-1e",
      call: "lastAttemptChecksNote(2)",
      text: lastAttemptChecksNote(2),
      example: "Проверок на последней попытке: 2",
    },
    {
      id: "U-copy-1f",
      call: "runnerErrorChecksNote(1)",
      text: runnerErrorChecksNote(1),
      example: "Проверок со сбоем: 1",
    },
  ])("$id $call equals the checks.md example", ({ text, example }) => {
    expect(text).toBe(example);
  });
});

// The expected strings are the rows of design/pages/lesson/acceptance.md "Copy" (#409).
describe("lesson checks tab copy", () => {
  it.each([
    {
      id: "U-copy-2a",
      constant: "checksTabLabel",
      text: checksTabLabel,
      row: "Проверки",
    },
    {
      id: "U-copy-2b",
      constant: "checksRunningTabSuffix",
      text: checksRunningTabSuffix,
      row: ", идёт проверка",
    },
    {
      id: "U-copy-2c",
      constant: "checksHeading",
      text: checksHeading,
      row: "Проверки",
    },
    {
      id: "U-copy-2e",
      constant: "checksEmptyText",
      text: checksEmptyText,
      row: 'Попыток пока нет. Нажмите "Проверить", когда будете готовы.',
    },
    {
      id: "U-copy-h1",
      constant: "historyHeading",
      text: historyHeading,
      row: "История попыток",
    },
    {
      id: "U-copy-h2",
      constant: "historyErrorHeading",
      text: historyErrorHeading,
      row: "История попыток недоступна",
    },
    {
      id: "U-copy-h3",
      constant: "historyEmptyText",
      text: historyEmptyText,
      row: "Попыток пока нет",
    },
    {
      id: "U-copy-h4",
      constant: "historyRemovedCheckNote",
      text: historyRemovedCheckNote,
      row: "Этой проверки больше нет в уроке",
    },
    {
      id: "U-copy-h5",
      constant: "attemptNumberLabel(3)",
      text: attemptNumberLabel(3),
      row: "№ 3",
    },
    {
      id: "U-copy-h6",
      constant: "attemptSummaryPassed(1, 3)",
      text: attemptSummaryPassed(1, 3),
      row: "Пройдено проверок: 1 из 3",
    },
    {
      id: "U-copy-h7",
      constant: "attemptSummaryNotCountedNote(2)",
      text: attemptSummaryNotCountedNote(2),
      row: "Проверок с незасчитанной попыткой: 2",
    },
    {
      id: "U-copy-2f",
      constant: "checkStateErrorTitle",
      text: checkStateErrorTitle,
      row: "Не удалось загрузить результаты проверок",
    },
    {
      id: "U-copy-2g",
      constant: "signInAgainFirstReason",
      text: signInAgainFirstReason,
      row: "Сначала войдите снова",
    },
    {
      id: "U-copy-q1",
      constant: "quizPreviousLabel",
      text: quizPreviousLabel,
      row: "Предыдущий вопрос",
    },
    {
      id: "U-copy-q2",
      constant: "quizNextLabel",
      text: quizNextLabel,
      row: "Следующий вопрос",
    },
    {
      id: "U-copy-q3",
      constant: "quizRetryLabel",
      text: quizRetryLabel,
      row: "Пройти заново",
    },
    {
      id: "U-copy-q4",
      constant: "taskBlockLabel",
      text: taskBlockLabel,
      row: "Задание",
    },
    {
      id: "U-copy-p1",
      constant: "openQuizLabel",
      text: openQuizLabel,
      row: "Открыть квиз",
    },
    {
      id: "U-copy-p2",
      constant: "quizLeftStatus",
      text: quizLeftStatus,
      row: "Проверки пройдены. Чтобы завершить урок, пройдите квиз",
    },
    {
      id: "U-copy-q6",
      constant: "quizRulesLessonSentence",
      text: quizRulesLessonSentence,
      row: "Если квиз закроется, урок уже не будет пройден.",
    },
  ])("$id $constant equals its acceptance.md copy row", ({ text, row }) => {
    expect(text).toBe(row);
  });
});

// The expected strings are the rows of design/pages/lesson-quiz/acceptance.md "Copy" and of
// design/flows/quiz.md "Ordinary mode (#525)".
describe("ordinary quiz copy", () => {
  it.each([
    { text: quizQuestionHints.single, row: "Вопрос с одним верным ответом" },
    {
      text: quizQuestionHints.multiple,
      row: "Вопрос с несколькими верными ответами, засчитывается точный набор",
    },
    { text: quizCheckingLabel, row: "Проверяем..." },
    { text: quizVerdictLabel(true, false), row: "Верно. Следующий вопрос" },
    { text: quizVerdictLabel(false, false), row: "Неверно. Следующий вопрос" },
    { text: quizVerdictLabel(true, true), row: "Верно. Показать результат" },
    { text: quizVerdictLabel(false, true), row: "Неверно. Показать результат" },
    { text: quizPassedResultLine(4, 5, 4), row: "Квиз пройден. Верно 4 из 5. Нужно 4." },
    { text: quizNewAttemptLine, row: "В новой попытке будут все вопросы." },
    { text: quizCheckErrorText, row: "Ответ не отправлен. Попробуйте снова." },
    { text: quizCheckRefusals["quiz-changed"], row: "Ответ не принят: квиз изменился." },
    {
      text: quizCheckRefusals["other-tab"],
      row: "Ответ не принят: квиз изменился в другой вкладке.",
    },
    { text: quizRestartErrorText, row: "Квиз не начат заново. Попробуйте снова." },
    { text: quizRestartAfterSendReason, row: "Доступно после отправки ответов" },
  ])("reads $row", ({ text, row }) => {
    expect(text).toBe(row);
  });
});

// The expected strings are design/flows/ia.md's row "dashboard, mentor remarks (F39, #102)", which the Copy rows of
// design/pages/dashboard/acceptance.md repeat (#741).
describe("dashboard mentor remarks copy", () => {
  it.each([
    {
      id: "U-copy-mr1",
      constant: "mentorRemarksHeading",
      text: mentorRemarksHeading,
      row: "Замечания ментора",
    },
    {
      id: "U-copy-mr2",
      constant: "mentorRemarksEmptyText",
      text: mentorRemarksEmptyText,
      row: "Замечаний ментора пока нет. Они появятся после проверок с оценкой ментора.",
    },
    {
      id: "U-copy-mr3",
      constant: "mentorRemarksErrorText",
      text: mentorRemarksErrorText,
      row: "Не удалось загрузить замечания ментора. Обновите страницу, чтобы попробовать ещё раз.",
    },
  ])("$id $constant equals its ia.md copy row", ({ text, row }) => {
    expect(text).toBe(row);
  });
});

// The expected strings are the "rail" rows of design/pages/lesson-{theory,quiz,practice}/acceptance.md "Copy".
describe("rail copy", () => {
  it.each([
    { text: moduleNavigationLabel, row: "Навигация по модулю" },
    { text: railProgressLabel, row: "Завершено" },
    { text: theoryRowNote, row: "Освежить, если забылось" },
    { text: theoryPageLinkLabel, row: "Открыть страницу теории" },
    { text: tableOfContentsHeading, row: "Содержание урока" },
  ])("reads $row", ({ text, row }) => {
    expect(text).toBe(row);
  });
});

describe("step titles", () => {
  it.each(["theory", "quiz", "practice"] as const)(
    "names the %s step by its link label before the lesson title",
    (step) => {
      expect(stepTitle(step, "Hooks")).toBe(`${stepLinkLabels[step]}: Hooks`);
    },
  );
});

describe("moduleUncountedLessonsNote", () => {
  const SINGULAR = "поэтому он не входит в прогресс модуля";
  const PLURAL = "поэтому они не входят в прогресс модуля";

  it.each<[number, string, string]>([
    [1, "1 урок", SINGULAR],
    [2, "2 урока", PLURAL],
    [4, "4 урока", PLURAL],
    [5, "5 уроков", PLURAL],
    [11, "11 уроков", PLURAL],
    [12, "12 уроков", PLURAL],
    [14, "14 уроков", PLURAL],
    [21, "21 урок", PLURAL],
    [22, "22 урока", PLURAL],
    [25, "25 уроков", PLURAL],
    [101, "101 урок", PLURAL],
    [111, "111 уроков", PLURAL],
  ])("names %i lessons by the Russian plural rule", (count, lessons, tail) => {
    expect(moduleUncountedLessonsNote(count)).toBe(
      `Платформа пока не проверяет ${lessons}, ${tail}`,
    );
  });

  it.each([0, -1, 1.5])("refuses a count of %d, for which no caption is shown", (count) => {
    expect(() => moduleUncountedLessonsNote(count)).toThrow(InvalidLessonCountError);
  });
});
