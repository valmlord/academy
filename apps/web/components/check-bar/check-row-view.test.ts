// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AttemptCheckView, CheckView, ResultView } from "@/lib/progress/check-state";
import { queuedRow, T1, T2 } from "@/test/check-bar-machine";
import {
  type CheckRowView,
  checkRowView,
  type RowMetaItem,
  type RowPanelItem,
} from "./check-row-view";

// CR (#424): each row compares the whole view, so a missing, extra or reordered item is red.
// Expected texts are copied from design/flows/checks.md and design/pages/lesson/acceptance.md, not
// imported from copy.ts, so a wrong copy string fails here.

const CHECK_ID = "cards";
const MESSAGE = "2 из 6 карточек неверны.";
const PASS_MESSAGE = "ok";
const RAW_ERROR = "exec: grader: not found";
const MS_PER_SECOND = 1000;

const LAST_ATTEMPT: RowMetaItem = { kind: "last-attempt", text: "Осталась 1 попытка" };
const CLOSED_NOTE: RowPanelItem = {
  kind: "closed-note",
  text: "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют.",
};
const PASSED_THEN_FAILED: RowPanelItem = {
  kind: "sticky-pass-note",
  text: "Проверка уже засчитана. Последний результат: не пройдено",
};
const PASSED_THEN_RUNNER_ERROR: RowPanelItem = {
  kind: "sticky-pass-note",
  text: "Проверка уже засчитана. Последний результат: сбой проверки",
};
const RAW: RowPanelItem = { kind: "raw-error", text: RAW_ERROR };

function runningTime(text: string): RowMetaItem {
  return { kind: "running-time", text };
}

function timeoutLimit(text: string): RowMetaItem {
  return { kind: "timeout-limit", text };
}

function message(text: string): RowPanelItem {
  return { kind: "grader-message", text };
}

function counter(text: string): RowPanelItem {
  return { kind: "attempt-counter", text };
}

/** A result of run a1; `isCounted` is the server's for a current check that had not passed yet. */
function resultOf(fields: Partial<ResultView> & Pick<ResultView, "status">): ResultView {
  const isFormatError = fields.isFormatError ?? false;
  return {
    attemptId: "a1",
    isCounted: fields.status !== "error" && !isFormatError,
    isFormatError,
    isBudgetExhausted: false,
    details: null,
    rawError: null,
    costUsd: null,
    finishedAt: T1,
    ...fields,
  };
}

function failed(fields: Partial<ResultView> = {}): ResultView {
  return resultOf({ status: "failed", details: MESSAGE, ...fields });
}

function timedOut(fields: Partial<ResultView> = {}): ResultView {
  return resultOf({ status: "timeout", ...fields });
}

function passed(): ResultView {
  return resultOf({ status: "passed", details: PASS_MESSAGE });
}

function runnerError(fields: Partial<ResultView> = {}): ResultView {
  return resultOf({ status: "error", rawError: RAW_ERROR, ...fields });
}

/** The check in the last read: two counted failures and no limit unless the row says otherwise. */
function read(latestResult: ResultView | null, fields: Partial<CheckView> = {}): CheckView {
  return {
    checkId: CHECK_ID,
    kind: "command",
    title: "Cards",
    timeoutSec: 30,
    isCounted: true,
    spendsTokens: false,
    maxSpendUsd: null,
    failedCount: 2,
    attemptLimit: null,
    mentorAfter: null,
    hasPassed: false,
    isClosed: false,
    isInNextRun: true,
    latestResult,
    ...fields,
  };
}

const NINE_OF_TEN = { failedCount: 9, attemptLimit: 10 };

/** The run's entry with the result of run a2, later than the read's a1. */
function done(result: ResultView): AttemptCheckView {
  return {
    checkId: CHECK_ID,
    state: "done",
    runningStartedAt: null,
    result: { ...result, attemptId: "a2", finishedAt: T2 },
  };
}

const RUNNING: AttemptCheckView = {
  checkId: CHECK_ID,
  state: "running",
  runningStartedAt: T2,
  result: null,
};

interface Row {
  id: string;
  behaviour: string;
  check: CheckView;
  attemptCheck?: AttemptCheckView;
  /** Seconds since RUNNING's start; 12 where the row does not depend on it. */
  elapsedSeconds?: number;
  view: CheckRowView;
}

function viewOf({ check, attemptCheck, elapsedSeconds = 12 }: Row): CheckRowView {
  const now = T2.getTime() + elapsedSeconds * MS_PER_SECOND;
  return checkRowView({ check, attemptCheck, now });
}

describe("a check with no entry in a run", () => {
  it.each<Row>([
    {
      id: "CR-1",
      behaviour: "says a check without a result was not run, with a zero counter",
      check: read(null, { failedCount: 0 }),
      view: {
        icon: "muted",
        word: "Не запускалась",
        meta: [],
        panel: [counter("Неудачных попыток: 0")],
      },
    },
    {
      id: "CR-2",
      behaviour: "warns about the last attempt before any run when the limit is one",
      check: read(null, { failedCount: 0, attemptLimit: 1 }),
      view: {
        icon: "muted",
        word: "Не запускалась",
        meta: [LAST_ATTEMPT],
        panel: [counter("Неудачных попыток: 0 из 1")],
      },
    },
    {
      id: "CR-11",
      behaviour:
        "keeps a passed check passed after a timeout, with a failure note and no time limit",
      check: read(timedOut({ isCounted: false }), { hasPassed: true }),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [PASSED_THEN_FAILED, counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-12",
      behaviour: "keeps a passed check passed after a format error, with a failure note",
      check: read(failed({ isFormatError: true }), { hasPassed: true }),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [PASSED_THEN_FAILED, message(MESSAGE), counter("Неудачных попыток: 2")],
      },
    },
    {
      // A contract row, not a state the server sends: check-run/result.ts stores a message for a
      // grader that exited, and no exit is a runner error.
      id: "CR-13",
      behaviour: "keeps a passed check passed after a runner error, with its note and raw error",
      check: read(runnerError({ details: MESSAGE }), { hasPassed: true }),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [PASSED_THEN_RUNNER_ERROR, message(MESSAGE), RAW, counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-14",
      behaviour: "shows a pass with its message and no note when the latest result is the pass",
      check: read(passed(), { hasPassed: true }),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [message(PASS_MESSAGE), counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-15",
      behaviour: "shows a counted failure with its message and no warning with seven attempts left",
      check: read(failed(), { failedCount: 3, attemptLimit: 10 }),
      view: {
        icon: "destructive",
        word: "Не пройдено",
        meta: [],
        panel: [message(MESSAGE), counter("Неудачных попыток: 3 из 10")],
      },
    },
    {
      id: "CR-16",
      behaviour: "shows a counted timeout with the time limit, then the last-attempt warning",
      check: read(timedOut(), { ...NINE_OF_TEN, timeoutSec: 120 }),
      view: {
        icon: "warning",
        word: "Время вышло",
        meta: [timeoutLimit("лимит 2:00"), LAST_ATTEMPT],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-17",
      behaviour: "says a timeout did not count, and keeps the last-attempt warning",
      check: read(timedOut({ isCounted: false }), NINE_OF_TEN),
      view: {
        icon: "warning",
        word: "Время вышло, попытка не засчитана",
        meta: [timeoutLimit("лимит 0:30"), LAST_ATTEMPT],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-18",
      behaviour: "shows no limit after a timeout when the time limit is not known",
      check: read(timedOut(), { timeoutSec: null }),
      view: {
        icon: "warning",
        word: "Время вышло",
        meta: [],
        panel: [counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-19",
      behaviour: "says a format error did not count, and keeps the last-attempt warning",
      check: read(failed({ isFormatError: true }), NINE_OF_TEN),
      view: {
        icon: "warning",
        word: "Ошибка формата, попытка не засчитана",
        meta: [LAST_ATTEMPT],
        panel: [message(MESSAGE), counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-21",
      behaviour: "shows a closed check with the closed note and the closing result's message",
      check: read(failed(), { isClosed: true, failedCount: 10, attemptLimit: 10 }),
      view: {
        icon: "closed",
        word: "Закрыта: не пройдено",
        meta: [],
        panel: [CLOSED_NOTE, message(MESSAGE), counter("Неудачных попыток: 10 из 10")],
      },
    },
    {
      id: "CR-22",
      behaviour: "counts without a limit on a closed check whose limit is not known",
      check: read(failed(), { isClosed: true, failedCount: 10 }),
      view: {
        icon: "closed",
        word: "Закрыта: не пройдено",
        meta: [],
        panel: [CLOSED_NOTE, message(MESSAGE), counter("Неудачных попыток: 10")],
      },
    },
    {
      id: "CR-23",
      behaviour: "shows neither the raw error nor the last-attempt warning on a closed check",
      check: read(runnerError(), { ...NINE_OF_TEN, isClosed: true }),
      view: {
        icon: "closed",
        word: "Закрыта: не пройдено",
        meta: [],
        panel: [CLOSED_NOTE, counter("Неудачных попыток: 9 из 10")],
      },
    },
  ])("$id $behaviour", (row) => {
    expect(viewOf(row)).toEqual(row.view);
  });
});

describe("a check queued or running in a run", () => {
  it.each<Row>([
    {
      id: "CR-3",
      behaviour: "says queued with the last-attempt warning, without the previous message",
      check: read(failed(), NINE_OF_TEN),
      attemptCheck: queuedRow(CHECK_ID),
      view: {
        icon: "queued",
        word: "В очереди",
        meta: [LAST_ATTEMPT],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-4",
      behaviour: "says running with the whole seconds gone, without the previous message",
      check: read(failed(), NINE_OF_TEN),
      attemptCheck: RUNNING,
      elapsedSeconds: 12.9,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [runningTime("0:12 из 0:30"), LAST_ATTEMPT],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-5",
      behaviour: "says a passed check is running, with no last-attempt warning and no pass note",
      check: read(timedOut({ isCounted: false }), { ...NINE_OF_TEN, hasPassed: true }),
      attemptCheck: RUNNING,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [runningTime("0:12 из 0:30")],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-5q",
      behaviour: "says a passed check is queued, with no last-attempt warning and no pass note",
      check: read(timedOut({ isCounted: false }), { ...NINE_OF_TEN, hasPassed: true }),
      attemptCheck: queuedRow(CHECK_ID),
      view: {
        icon: "queued",
        word: "В очереди",
        meta: [],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-6",
      behaviour: "shows no running time when the time limit is not known",
      check: read(failed(), { timeoutSec: null }),
      attemptCheck: RUNNING,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [],
        panel: [counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-26",
      behaviour: "says a closed check is running, with no closed note and no last-attempt warning",
      check: read(failed(), { ...NINE_OF_TEN, isClosed: true }),
      attemptCheck: RUNNING,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [runningTime("0:12 из 0:30")],
        panel: [counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-T1",
      behaviour: "lets the minutes grow past 59 and past the check's own limit",
      check: read(failed()),
      attemptCheck: RUNNING,
      elapsedSeconds: 75 * 60,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [runningTime("75:00 из 0:30")],
        panel: [counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-T2",
      behaviour: "shows 0:00, not a negative time, when the browser's clock is behind the start",
      check: read(failed()),
      attemptCheck: RUNNING,
      elapsedSeconds: -5,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [runningTime("0:00 из 0:30")],
        panel: [counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-T3",
      behaviour: "writes the seconds with two digits",
      check: read(failed()),
      attemptCheck: RUNNING,
      elapsedSeconds: 65,
      view: {
        icon: "running",
        word: "Идёт",
        meta: [runningTime("1:05 из 0:30")],
        panel: [counter("Неудачных попыток: 2")],
      },
    },
  ])("$id $behaviour", (row) => {
    expect(viewOf(row)).toEqual(row.view);
  });
});

describe("a check with a result in the run", () => {
  it.each<Row>([
    {
      id: "CR-7",
      behaviour: "shows the run's failure over the read's older runner error, counter unchanged",
      check: read(runnerError()),
      attemptCheck: done(failed()),
      view: {
        icon: "destructive",
        word: "Не пройдено",
        meta: [],
        panel: [message(MESSAGE), counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-8",
      behaviour: "keeps the read's counter and last-attempt warning after the run's failure",
      check: read(failed(), NINE_OF_TEN),
      attemptCheck: done(failed()),
      view: {
        icon: "destructive",
        word: "Не пройдено",
        meta: [LAST_ATTEMPT],
        panel: [message(MESSAGE), counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-9",
      behaviour: "shows the run's pass at once, with no last-attempt warning",
      check: read(failed(), NINE_OF_TEN),
      attemptCheck: done(passed()),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [message(PASS_MESSAGE), counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-10",
      behaviour: "keeps a passed check passed and says its later run failed",
      check: read(passed(), { hasPassed: true }),
      attemptCheck: done(failed({ isCounted: false })),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [PASSED_THEN_FAILED, message(MESSAGE), counter("Неудачных попыток: 2")],
      },
    },
    {
      // A contract row, not a state the server sends: check-run/result.ts stores a message for a
      // grader that exited, and no exit is a runner error.
      id: "CR-20",
      behaviour: "says a runner error did not count, and keeps the last-attempt warning",
      check: read(failed(), NINE_OF_TEN),
      attemptCheck: done(runnerError({ details: MESSAGE })),
      view: {
        icon: "warning",
        word: "Сбой проверки, попытка не засчитана",
        meta: [LAST_ATTEMPT],
        panel: [message(MESSAGE), RAW, counter("Неудачных попыток: 9 из 10")],
      },
    },
    {
      id: "CR-24",
      behaviour: "says closed, not passed, when a read closed the check before the run's pass",
      check: read(failed(), { isClosed: true }),
      attemptCheck: done(passed()),
      view: {
        icon: "closed",
        word: "Закрыта: не пройдено",
        meta: [],
        panel: [CLOSED_NOTE, message(PASS_MESSAGE), counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-25",
      behaviour: "shows the read's newer timeout, not the failure of the run still on the page",
      check: read(timedOut({ attemptId: "a3", finishedAt: new Date(T2.getTime() + 1) })),
      attemptCheck: done(failed()),
      view: {
        icon: "warning",
        word: "Время вышло",
        meta: [timeoutLimit("лимит 0:30")],
        panel: [counter("Неудачных попыток: 2")],
      },
    },
    {
      id: "CR-27",
      behaviour:
        "shows an uncounted failure as passed by decision, although the read does not call the check passed",
      check: read(failed(), NINE_OF_TEN),
      attemptCheck: done(failed({ isCounted: false })),
      view: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [PASSED_THEN_FAILED, message(MESSAGE), counter("Неудачных попыток: 9 из 10")],
      },
    },
  ])("$id $behaviour", (row) => {
    expect(viewOf(row)).toEqual(row.view);
  });
});

describe("the grader message of a failed check", () => {
  it.each<{ id: string; behaviour: string; details: string; messages: RowPanelItem[] }>([
    { id: "CR-M1", behaviour: "is not shown when empty", details: "", messages: [] },
    { id: "CR-M2", behaviour: "is not shown when a lone newline", details: "\n", messages: [] },
    { id: "CR-M3", behaviour: "is not shown when only whitespace", details: " \n\t", messages: [] },
    {
      id: "CR-M4",
      behaviour: "is shown with its own spaces and line breaks",
      details: "  a\n b\n",
      messages: [message("  a\n b\n")],
    },
  ])("$id $behaviour", ({ details, messages }) => {
    const view = checkRowView({
      check: read(failed({ details })),
      attemptCheck: undefined,
      now: T2.getTime(),
    });

    expect(view).toEqual({
      icon: "destructive",
      word: "Не пройдено",
      meta: [],
      panel: [...messages, counter("Неудачных попыток: 2")],
    });
  });
});

describe("a hidden-task budget stop in the run (#39)", () => {
  // The expectation is the row of the same stop counted, so this test adds no copy string of its own.
  it("W-rv-1 does not read an uncounted budget stop as an earlier pass", () => {
    const budgetStop = (isCounted: boolean): ResultView =>
      failed({ isCounted, isBudgetExhausted: true, details: null });
    const check = read(failed(), { kind: "hidden-task", ...NINE_OF_TEN });

    const now = T2.getTime();

    const uncounted = checkRowView({ check, attemptCheck: done(budgetStop(false)), now });
    const counted = checkRowView({ check, attemptCheck: done(budgetStop(true)), now });

    expect(uncounted.icon).toBe("destructive");
    expect(uncounted).toEqual(counted);
  });
});

describe('checkRowView for a quiz check (#36, quiz.md "Quiz check row in Проверки")', () => {
  const TAKE_QUIZ: RowPanelItem = { kind: "take-quiz", text: "Пройти квиз" };
  const QUIZ = { kind: "quiz", timeoutSec: null, isInNextRun: false, attemptLimit: 3 } as const;

  it.each<{ why: string; check: CheckView; expected: CheckRowView }>([
    {
      why: "no answers sent",
      check: read(null, { ...QUIZ, failedCount: 0 }),
      expected: {
        icon: "muted",
        word: "Ответы не отправлялись",
        meta: [],
        panel: [counter("Неудачных попыток: 0 из 3"), TAKE_QUIZ],
      },
    },
    {
      why: "the last attempt failed with one left",
      check: read(resultOf({ status: "failed" }), QUIZ),
      expected: {
        icon: "destructive",
        word: "Не пройдено",
        meta: [LAST_ATTEMPT],
        panel: [counter("Неудачных попыток: 2 из 3"), TAKE_QUIZ],
      },
    },
    {
      why: "closed, with no closed note and no take action",
      check: read(resultOf({ status: "failed" }), { ...QUIZ, failedCount: 3, isClosed: true }),
      expected: {
        icon: "closed",
        word: "Закрыта: не пройдено",
        meta: [],
        panel: [counter("Неудачных попыток: 3 из 3")],
      },
    },
    {
      why: "passed, with no take action",
      check: read(resultOf({ status: "passed" }), { ...QUIZ, failedCount: 1, hasPassed: true }),
      expected: {
        icon: "success",
        word: "Пройдено",
        meta: [],
        panel: [counter("Неудачных попыток: 1 из 3")],
      },
    },
  ])("says what a quiz row says when $why", ({ check, expected }) => {
    const view = checkRowView({ check, attemptCheck: undefined, now: null });

    expect(view).toEqual(expected);
  });
});
