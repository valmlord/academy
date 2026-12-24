import { describe, expect, it } from "vitest";
import type { CheckStateView, CheckView } from "@/lib/progress/check-state";
import type { TerminalStatus } from "@/lib/terminal/state";
import { idleState, stateResult, T1 } from "@/test/check-bar-machine";
import type { CheckBarPhase, CheckBarStatus, CheckBarView, RefusalReread } from "./machine";
import {
  actionsDisabledReason,
  type CheckBarDisplay,
  type CheckBarEnvironment,
  type CheckBarInput,
  checkBarDisplay,
  checkBarEnvironment,
  endLine,
  firstReadLine,
  initialStatusLine,
  isNothingToRun,
  type LineChange,
  type LineSummary,
  type StatusLine,
  sessionExpiredLine,
  shouldRefreshPage,
  statusLineChange,
} from "./status-line";

// Expected texts are copied from design/flows/ia.md and checks.md, not imported from copy.ts, so a
// wrong copy string fails here.
const RUNNING = "Идёт проверка";
const RECONNECTING = "Соединение с проверкой потеряно. Переподключаемся...";
const RESULT_UNAVAILABLE = "Не удалось получить результат проверки";
const RUNNER_ERROR = "Сбой проверки, попытка не засчитана";
const MAINTENANCE = "Проверка не началась: окружение перезапускается";
const WAIT = "Дождитесь окончания проверки";
const PENDING = "Результат проверки ещё не получен";
const FINISHED = "Проверки завершены";
const ENV_STARTING = "Окружение запускается, проверка станет доступна после запуска";
const ENV_FIRST = "Сначала запустите окружение";
const ENV_NOT_RUNNING = "Доступно, когда окружение работает";
const SIGN_IN = "Сначала войдите снова";
const QUIZ_LEFT = "Проверки пройдены. Чтобы завершить урок, пройдите квиз";
const QUIZ_OPEN_REASON = "Все проверки, кроме квиза, завершены";

/** Counts without `checks` stand for that many command checks, the passed ones first, then the closed ones. */
function lesson(fields: Partial<CheckStateView>): CheckStateView {
  const state = { ...idleState(), ...fields };
  if (fields.checks !== undefined) return state;
  const checks = Array.from({ length: state.countedCount }, (_, index) =>
    checkRead({
      checkId: `c${index}`,
      hasPassed: index < state.passedCount,
      isClosed: index >= state.passedCount && index < state.passedCount + state.closedCount,
    }),
  );
  return { ...state, checks };
}

/** The latest finished run: `included` checks, `errors` of them ended in a runner error. */
function lastRun(included: number, errors: number): CheckStateView["latestFinishedAttempt"] {
  return {
    attemptId: "a0",
    finishedAt: T1,
    includedCheckIds: Array.from({ length: included }, (_, index) => `c${index}`),
    errorCheckCount: errors,
  };
}

const S3 = lesson({ outcome: "not-passed", passedCount: 0, countedCount: 1, closedCount: 1 });
const S12 = lesson({ outcome: "passed", passedCount: 1, countedCount: 1, hasNextRun: false });
const NO_COUNTED = lesson({ outcome: "passed", countedCount: 0, hasNextRun: false });
const NOT_PASSED_TEXT = "Урок завершён: не пройден. Пройдено: 0 из 1";

function checkRead(fields: Partial<CheckView>): CheckView {
  return {
    checkId: "c1",
    kind: "command",
    title: "Check",
    timeoutSec: 30,
    isCounted: true,
    spendsTokens: false,
    maxSpendUsd: null,
    failedCount: 0,
    attemptLimit: null,
    mentorAfter: null,
    hasPassed: false,
    isClosed: false,
    isInNextRun: true,
    latestResult: null,
    ...fields,
  };
}

const CLOSED_RUN_CHECK = checkRead({
  failedCount: 10,
  attemptLimit: 10,
  isClosed: true,
  isInNextRun: false,
});
// S11: a passed token-spending check leaves the next run.
const PASSED_TOKEN_CHECK = checkRead({
  kind: "hidden-task",
  spendsTokens: true,
  hasPassed: true,
  isInNextRun: false,
});
const OPEN_QUIZ = checkRead({ checkId: "q1", kind: "quiz", attemptLimit: 3, isInNextRun: false });
const PASSED_QUIZ = { ...OPEN_QUIZ, hasPassed: true };
const CLOSED_QUIZ = { ...OPEN_QUIZ, failedCount: 3, isClosed: true };
const UNCOUNTED_OPEN_QUIZ = { ...OPEN_QUIZ, isCounted: false };

// FU8 corner (#36): the run check is closed and the quiz, counted but never in a run, is open, so the
// stored outcome is in progress and a run would include no check (the third case of checks.md
// "Nothing to run").
const QUIZ_OPEN_RUN_CLOSED = lesson({
  checks: [CLOSED_RUN_CHECK, OPEN_QUIZ],
  outcome: "in-progress",
  passedCount: 0,
  countedCount: 2,
  closedCount: 1,
  hasNextRun: false,
});
// S12 with a quiz added after the lesson was passed.
const S12_QUIZ_OPEN = lesson({
  checks: [PASSED_TOKEN_CHECK, OPEN_QUIZ],
  outcome: "passed",
  passedCount: 1,
  countedCount: 2,
  hasNextRun: false,
});
const S12_QUIZ_PASSED = lesson({
  checks: [PASSED_TOKEN_CHECK, PASSED_QUIZ],
  outcome: "passed",
  passedCount: 2,
  countedCount: 2,
  hasNextRun: false,
});
const S12_QUIZ_CLOSED = lesson({
  checks: [PASSED_TOKEN_CHECK, CLOSED_QUIZ],
  outcome: "passed",
  passedCount: 1,
  countedCount: 2,
  closedCount: 1,
  hasNextRun: false,
});
const S12_UNCOUNTED_QUIZ_OPEN = lesson({
  checks: [PASSED_TOKEN_CHECK, UNCOUNTED_OPEN_QUIZ],
  outcome: "passed",
  passedCount: 1,
  countedCount: 1,
  hasNextRun: false,
});
// S3 with a quiz a deploy added after the lesson was finished not passed.
const S3_QUIZ_OPEN = lesson({
  checks: [CLOSED_RUN_CHECK, OPEN_QUIZ],
  outcome: "not-passed",
  passedCount: 0,
  countedCount: 2,
  closedCount: 1,
  hasNextRun: false,
});
const S3_QUIZ_PASSED = lesson({
  checks: [CLOSED_RUN_CHECK, PASSED_QUIZ],
  outcome: "not-passed",
  passedCount: 1,
  countedCount: 2,
  closedCount: 1,
  hasNextRun: false,
});

// A passed command check stays in the next run, so something is left to run here.
const GREEN_RUN_CHECK = checkRead({ hasPassed: true });
const GREEN_QUIZ_OPEN = lesson({
  checks: [GREEN_RUN_CHECK, OPEN_QUIZ],
  passedCount: 1,
  countedCount: 2,
});
const EXAM_LIMIT = 2;
const GREEN_EXAM_OPEN = lesson({
  checks: [GREEN_RUN_CHECK, { ...OPEN_QUIZ, attemptLimit: EXAM_LIMIT, failedCount: 1 }],
  passedCount: 1,
  countedCount: 2,
  lastAttemptCount: 1,
});
const GREEN_EXAM_CLOSED = lesson({
  checks: [
    GREEN_RUN_CHECK,
    { ...OPEN_QUIZ, attemptLimit: EXAM_LIMIT, failedCount: EXAM_LIMIT, isClosed: true },
  ],
  outcome: "not-passed",
  passedCount: 1,
  countedCount: 2,
  closedCount: 1,
});
const FAILED_QUIZ_OPEN = lesson({ checks: [checkRead({}), OPEN_QUIZ], countedCount: 2 });
const QUIZ_ONLY = lesson({ checks: [OPEN_QUIZ], countedCount: 1, hasNextRun: false });

function line(summary: LineSummary, text = ""): StatusLine {
  return { summary, text };
}

function barView(phase: CheckBarPhase, fields: Partial<CheckBarView> = {}): CheckBarView {
  return {
    phase,
    attemptId: null,
    runStartedAt: null,
    state: idleState(),
    attemptChecks: [],
    isStateUnreadable: false,
    ...fields,
  };
}

function change(summary: LineSummary, text: string, isReannounce = false): LineChange {
  return { line: { summary, text }, isReannounce };
}

describe("statusLineChange", () => {
  const ended: CheckBarStatus = {
    kind: "ended",
    attemptId: "a1",
    state: lesson({ latestFinishedAttempt: lastRun(1, 0) }),
  };

  it.each<{ id: string; status: CheckBarStatus; expected: LineChange }>([
    { id: "U-line-1", status: { kind: "running" }, expected: change("running", RUNNING) },
    {
      id: "U-line-2",
      status: { kind: "reconnecting" },
      expected: change("reconnecting", RECONNECTING),
    },
    {
      id: "U-line-3a",
      status: { kind: "stream-failed", cause: "too-many-streams" },
      expected: change("result-unavailable", RESULT_UNAVAILABLE),
    },
    {
      id: "U-line-3b",
      status: { kind: "stream-not-found" },
      expected: change("result-unavailable", RESULT_UNAVAILABLE),
    },
    {
      id: "U-line-3c",
      status: { kind: "end-unreadable", attemptId: "a1" },
      expected: change("result-unavailable", RESULT_UNAVAILABLE),
    },
    {
      id: "U-line-4",
      status: { kind: "start-failed" },
      expected: change("runner-error", RUNNER_ERROR, true),
    },
    {
      id: "U-line-8",
      status: { kind: "start-refused", reason: "environment-maintenance" },
      expected: change("environment-maintenance", MAINTENANCE, true),
    },
    { id: "U-line-E", status: ended, expected: change("checks-count", "Пройдено: 0 из 1") },
    {
      id: "U-line-E2",
      status: { ...ended, isReannounce: true },
      expected: change("checks-count", "Пройдено: 0 из 1", true),
    },
    {
      id: "U-line-R1",
      status: { kind: "restored", state: lesson({ ...S3, latestFinishedAttempt: lastRun(1, 1) }) },
      expected: change("lesson-not-passed", NOT_PASSED_TEXT),
    },
    {
      id: "U-line-R2",
      status: { kind: "restored", state: lesson({ latestFinishedAttempt: lastRun(1, 0) }) },
      expected: change("empty", ""),
    },
  ])("$id maps $status.kind to its line", ({ status, expected }) => {
    const decided = statusLineChange(status);

    expect(decided).toEqual(expected);
  });

  it.each<{ id: string; why: string; reread: RefusalReread | undefined; expected: LineChange }>([
    {
      id: "U-line-B31a",
      why: "nothing to run in S3, from the outcome even when the last run errored",
      reread: {
        kind: "nothing-to-run",
        state: lesson({ ...S3, latestFinishedAttempt: lastRun(1, 1) }),
      },
      expected: change("lesson-not-passed", NOT_PASSED_TEXT, true),
    },
    {
      id: "U-line-B31b",
      why: "nothing to run in S12",
      reread: { kind: "nothing-to-run", state: S12 },
      expected: change("lesson-passed", "Урок пройден", true),
    },
    {
      id: "U-line-B31c",
      why: "a state with something to run",
      reread: { kind: "state", state: S3 },
      expected: change("runner-error", RUNNER_ERROR, true),
    },
    {
      id: "U-line-B31d",
      why: "a read that failed",
      reread: { kind: "failed" },
      expected: change("runner-error", RUNNER_ERROR, true),
    },
    {
      id: "U-line-B31e",
      why: "no re-read",
      reread: undefined,
      expected: change("runner-error", RUNNER_ERROR, true),
    },
  ])("$id answers a press refused with nothing to run, for $why (B31)", ({ reread, expected }) => {
    const decided = statusLineChange({
      kind: "start-refused",
      reason: "no-check-in-next-run",
      reread,
    });

    expect(decided).toEqual(expected);
  });
});

describe("shouldRefreshPage", () => {
  const PASSED = lesson({
    outcome: "passed",
    passedCount: 1,
    countedCount: 1,
    hasNextRun: false,
    latestFinishedAttempt: lastRun(1, 0),
  });
  const NOT_PASSED = lesson({ ...S3, latestFinishedAttempt: lastRun(1, 0) });
  const COUNTED = lesson({ latestFinishedAttempt: lastRun(1, 0) });
  const ALL_ERRORED = lesson({ latestFinishedAttempt: lastRun(1, 1) });

  function endedWith(state: CheckStateView): Extract<CheckBarStatus, { kind: "ended" }> {
    return { kind: "ended", attemptId: "a1", state };
  }

  // `summary` is the line the row's status sets, asserted too, so a fixture that drifts to another
  // summary fails here instead of testing a different row than its name says.
  it.each<{ why: string; status: CheckBarStatus; summary: LineSummary }>([
    {
      why: "an end with the lesson passed (5)",
      status: endedWith(PASSED),
      summary: "lesson-passed",
    },
    {
      why: "an end with the lesson not passed (6)",
      status: endedWith(NOT_PASSED),
      summary: "lesson-not-passed",
    },
    {
      why: "an end with the checks count (7)",
      status: endedWith(COUNTED),
      summary: "checks-count",
    },
    {
      why: "an end with the checks count found by a visibility read (7, re-announced)",
      status: { ...endedWith(COUNTED), isReannounce: true },
      summary: "checks-count",
    },
    {
      why: "a restored page whose read found a newer end",
      status: { kind: "restored", state: NOT_PASSED },
      summary: "lesson-not-passed",
    },
    {
      why: "an end that leaves only the quiz",
      status: endedWith({ ...GREEN_QUIZ_OPEN, latestFinishedAttempt: lastRun(1, 0) }),
      summary: "quiz-left",
    },
  ])("SR1 refreshes the page for $why", ({ status, summary }) => {
    const isRefreshed = shouldRefreshPage(status);

    expect(statusLineChange(status).line.summary).toBe(summary);
    expect(isRefreshed).toBe(true);
  });

  it.each<{ why: string; status: CheckBarStatus; summary: LineSummary }>([
    {
      why: "an end where every check errored (4)",
      status: endedWith(ALL_ERRORED),
      summary: "runner-error",
    },
    { why: "a running run", status: { kind: "running" }, summary: "running" },
    {
      why: "a lost stream reconnecting",
      status: { kind: "reconnecting" },
      summary: "reconnecting",
    },
    {
      why: "a stream that failed unreachable",
      status: { kind: "stream-failed", cause: "unreachable" },
      summary: "result-unavailable",
    },
    {
      why: "a stream that failed with too many streams",
      status: { kind: "stream-failed", cause: "too-many-streams" },
      summary: "result-unavailable",
    },
    {
      why: "a stream not found",
      status: { kind: "stream-not-found" },
      summary: "result-unavailable",
    },
    {
      why: "an end whose read failed",
      status: { kind: "end-unreadable", attemptId: "a1" },
      summary: "result-unavailable",
    },
    { why: "a start that failed", status: { kind: "start-failed" }, summary: "runner-error" },
    {
      why: "a start refused for maintenance",
      status: { kind: "start-refused", reason: "environment-maintenance" },
      summary: "environment-maintenance",
    },
    {
      why: "a start refused with nothing to run",
      status: {
        kind: "start-refused",
        reason: "no-check-in-next-run",
        reread: { kind: "nothing-to-run", state: S12 },
      },
      summary: "lesson-passed",
    },
    {
      why: "a start refused whose read shows something to run",
      status: {
        kind: "start-refused",
        reason: "no-check-in-next-run",
        reread: { kind: "state", state: S3 },
      },
      summary: "runner-error",
    },
    {
      why: "a start refused whose read failed",
      status: {
        kind: "start-refused",
        reason: "no-check-in-next-run",
        reread: { kind: "failed" },
      },
      summary: "runner-error",
    },
  ])("SR2 refreshes nothing for $why", ({ status, summary }) => {
    const isRefreshed = shouldRefreshPage(status);

    expect(statusLineChange(status).line.summary).toBe(summary);
    expect(isRefreshed).toBe(false);
  });
});

describe("firstReadLine", () => {
  const unread = barView("idle", { state: null, isStateUnreadable: true });

  it.each<{ id: string; why: string; previous: CheckBarView; next: CheckBarView }>([
    {
      id: "U-first-2",
      why: "an earlier read succeeded",
      previous: barView("idle", { state: S3 }),
      next: barView("idle", { state: S3 }),
    },
    {
      id: "U-first-3",
      why: "the read failed",
      previous: unread,
      next: unread,
    },
    {
      id: "U-first-4",
      why: "the read answers a refused press",
      previous: barView("starting", { state: null }),
      next: barView("idle", { state: S3 }),
    },
    {
      id: "U-first-5",
      why: "the read found a run going",
      previous: unread,
      next: barView("following", { attemptId: "a1", state: { ...S12, runningAttemptId: "a1" } }),
    },
    {
      id: "U-first-6",
      why: "something is left to run",
      previous: unread,
      next: barView("idle", { state: lesson({ latestFinishedAttempt: lastRun(1, 0) }) }),
    },
  ])("$id sets nothing when $why", ({ previous, next }) => {
    const decided = firstReadLine(previous, next);

    expect(decided).toBeNull();
  });

  it.each([
    { id: "U-first-1a", state: S3, expected: line("lesson-not-passed", NOT_PASSED_TEXT) },
    { id: "U-first-1b", state: S12, expected: line("lesson-passed", "Урок пройден") },
    { id: "U-first-1c", state: GREEN_QUIZ_OPEN, expected: line("quiz-left", QUIZ_LEFT) },
  ])(
    "$id sets the text of a page with no run from the first read that succeeds in idle (B29)",
    ({ state, expected }) => {
      const decided = firstReadLine(unread, barView("idle", { state }));

      expect(decided).toEqual(expected);
    },
  );
});

// The examples of checks.md "Check bar status line", plus the order rules around them.
describe("endLine", () => {
  it.each<{ id: string; state: CheckStateView; summary: LineSummary; text: string }>([
    {
      id: "U-end-1",
      state: lesson({ latestFinishedAttempt: lastRun(1, 0) }),
      summary: "checks-count",
      text: "Пройдено: 0 из 1",
    },
    {
      id: "U-end-2",
      state: lesson({ lastAttemptCount: 1, latestFinishedAttempt: lastRun(1, 0) }),
      summary: "checks-count",
      text: "Пройдено: 0 из 1. Осталась 1 попытка",
    },
    {
      id: "U-end-3",
      state: lesson({ ...S3, latestFinishedAttempt: lastRun(1, 0) }),
      summary: "lesson-not-passed",
      text: "Урок завершён: не пройден. Пройдено: 0 из 1",
    },
    {
      id: "U-end-4",
      state: lesson({
        passedCount: 1,
        countedCount: 4,
        closedCount: 1,
        lastAttemptCount: 2,
        latestFinishedAttempt: lastRun(3, 1),
      }),
      summary: "checks-count",
      text:
        "Пройдено: 1 из 4. Закрытых проверок: 1. " +
        "Проверок на последней попытке: 2. Проверок со сбоем: 1",
    },
    {
      id: "U-end-5",
      state: lesson({
        outcome: "not-passed",
        passedCount: 2,
        countedCount: 3,
        closedCount: 1,
        latestFinishedAttempt: lastRun(2, 0),
      }),
      summary: "lesson-not-passed",
      text: "Урок завершён: не пройден. Пройдено: 2 из 3",
    },
    {
      id: "U-end-6",
      state: lesson({ outcome: "passed", passedCount: 1, latestFinishedAttempt: lastRun(1, 0) }),
      summary: "lesson-passed",
      text: "Урок пройден",
    },
    {
      id: "U-end-7",
      state: lesson({
        outcome: "passed",
        passedCount: 1,
        countedCount: 2,
        closedCount: 1,
        latestFinishedAttempt: lastRun(1, 0),
      }),
      summary: "lesson-passed",
      text: "Урок пройден. Пройдено: 1 из 2. Закрытых проверок: 1",
    },
    {
      id: "U-end-8",
      state: lesson({
        outcome: "passed",
        passedCount: 1,
        countedCount: 2,
        lastAttemptCount: 1,
        latestFinishedAttempt: lastRun(2, 0),
      }),
      summary: "lesson-passed",
      text: "Урок пройден. Пройдено: 1 из 2. Осталась 1 попытка",
    },
    {
      id: "U-end-9",
      state: lesson({ latestFinishedAttempt: lastRun(1, 1) }),
      summary: "runner-error",
      text: RUNNER_ERROR,
    },
    {
      id: "U-end-10",
      state: lesson({ outcome: "passed", passedCount: 1, latestFinishedAttempt: lastRun(2, 2) }),
      summary: "runner-error",
      text: RUNNER_ERROR,
    },
    {
      id: "U-end-11",
      state: lesson({
        ...S3,
        closedCount: 1,
        lastAttemptCount: 0,
        latestFinishedAttempt: lastRun(2, 1),
      }),
      summary: "lesson-not-passed",
      text: "Урок завершён: не пройден. Пройдено: 0 из 1",
    },
  ])("$id reads $text", ({ state, summary, text }) => {
    const ended = endLine(state);

    expect(ended).toEqual({ summary, text });
  });
});

describe("initialStatusLine", () => {
  it.each([
    {
      id: "U-init-1",
      why: "the check state could not be read (B28)",
      initial: { kind: "failed" as const },
    },
    { id: "U-init-2", why: "the session ended", initial: { kind: "unauthenticated" as const } },
    {
      id: "U-init-3",
      why: "no run is going and runs are left (B1)",
      initial: stateResult(lesson({})),
    },
    {
      id: "U-init-4",
      why: "a run is going on a nothing-to-run lesson (B3)",
      initial: stateResult(lesson({ ...S3, runningAttemptId: "a1" })),
    },
    {
      id: "U-init-5",
      why: "a passed lesson still has a run to make",
      initial: stateResult(lesson({ outcome: "passed", passedCount: 1 })),
    },
    {
      id: "U-init-6",
      why: "a passed lesson has no counted check",
      initial: stateResult(NO_COUNTED),
    },
  ])("$id is empty when $why", ({ initial }) => {
    const initialLine = initialStatusLine(initial);

    expect(initialLine).toEqual({ summary: "empty", text: "" });
  });

  it("U-init-7 holds summary 6 in S3, also when the last run errored (B2)", () => {
    const initialLine = initialStatusLine(
      stateResult(lesson({ ...S3, latestFinishedAttempt: lastRun(1, 1) })),
    );

    expect(initialLine).toEqual({
      summary: "lesson-not-passed",
      text: "Урок завершён: не пройден. Пройдено: 0 из 1",
    });
  });

  it("U-init-8 holds summary 5 in S12 (B2)", () => {
    const initialLine = initialStatusLine(stateResult(S12));

    expect(initialLine).toEqual({ summary: "lesson-passed", text: "Урок пройден" });
  });

  it("U-init-9 holds summary 6 in S3 with an open quiz", () => {
    const initialLine = initialStatusLine(stateResult(S3_QUIZ_OPEN));

    expect(initialLine).toEqual({
      summary: "lesson-not-passed",
      text: NOT_PASSED_TEXT,
    });
  });
});

describe("the line of a lesson whose run checks are done and whose quiz is not", () => {
  const COUNT_CLOSED = "Пройдено: 0 из 1. Закрытых проверок: 1";

  it.each<{ lessonIs: string; state: CheckStateView; afterRun: StatusLine; onArrival: StatusLine }>(
    [
      {
        lessonIs: "green, quiz open",
        state: GREEN_QUIZ_OPEN,
        afterRun: line("quiz-left", QUIZ_LEFT),
        onArrival: line("quiz-left", QUIZ_LEFT),
      },
      {
        lessonIs: "run check closed, quiz open",
        state: QUIZ_OPEN_RUN_CLOSED,
        afterRun: line("checks-count", COUNT_CLOSED),
        onArrival: line("checks-count", COUNT_CLOSED),
      },
      {
        lessonIs: "run check failed, quiz open",
        state: FAILED_QUIZ_OPEN,
        afterRun: line("checks-count", "Пройдено: 0 из 1"),
        onArrival: line("empty"),
      },
      {
        lessonIs: "green, exam open on its last attempt",
        state: GREEN_EXAM_OPEN,
        afterRun: line("quiz-left", `${QUIZ_LEFT}. Осталась 1 попытка`),
        onArrival: line("quiz-left", `${QUIZ_LEFT}. Осталась 1 попытка`),
      },
      {
        lessonIs: "green, exam closed",
        state: GREEN_EXAM_CLOSED,
        afterRun: line("lesson-not-passed", "Урок завершён: не пройден. Пройдено: 1 из 1"),
        onArrival: line("lesson-not-passed", "Урок завершён: не пройден. Пройдено: 1 из 1"),
      },
      {
        lessonIs: "already passed, quiz added later",
        state: S12_QUIZ_OPEN,
        afterRun: line("lesson-passed", "Урок пройден"),
        onArrival: line("lesson-passed", "Урок пройден"),
      },
      {
        lessonIs: "already passed with a check still to run, quiz added later",
        state: { ...GREEN_QUIZ_OPEN, outcome: "passed" },
        afterRun: line("lesson-passed", "Урок пройден"),
        onArrival: line("empty"),
      },
    ],
  )(
    "says after a run and on arrival what is left when the lesson is $lessonIs",
    ({ state, afterRun, onArrival }) => {
      const ended = endLine({ ...state, latestFinishedAttempt: lastRun(1, 0) });
      const loaded = initialStatusLine(stateResult(state));

      expect(ended).toEqual(afterRun);
      expect(loaded).toEqual(onArrival);
    },
  );

  it("counts only the listed checks: neither a closed quiz nor one not counted", () => {
    const state = lesson({
      checks: [
        checkRead({ checkId: "c1", hasPassed: true }),
        checkRead({ checkId: "c2" }),
        checkRead({ checkId: "c3", isCounted: false, hasPassed: true }),
        CLOSED_QUIZ,
      ],
      passedCount: 1,
      countedCount: 3,
      closedCount: 1,
      latestFinishedAttempt: lastRun(2, 0),
    });

    expect(endLine(state).text).toBe("Пройдено: 1 из 2");
  });

  it("does not speak of passed checks on a quiz-only lesson", () => {
    expect(initialStatusLine(stateResult(QUIZ_ONLY)).summary).not.toBe("quiz-left");
  });

  it("still mentions a runner error of the latest run", () => {
    const state = { ...GREEN_QUIZ_OPEN, latestFinishedAttempt: lastRun(2, 1) };

    expect(endLine(state).text).toBe(`${QUIZ_LEFT}. Проверок со сбоем: 1`);
  });

  it("is empty on arrival while a run is going", () => {
    const state = { ...GREEN_QUIZ_OPEN, runningAttemptId: "a1" };

    expect(initialStatusLine(stateResult(state))).toEqual(line("empty"));
  });
});

describe("sessionExpiredLine", () => {
  it("U-exp-1 sets summary 3 when a followed run's result is lost (B35)", () => {
    const expired = sessionExpiredLine(barView("session-expired", { attemptId: "a1" }));

    expect(expired).toEqual({ summary: "result-unavailable", text: RESULT_UNAVAILABLE });
  });

  it("U-exp-2 leaves the line when no run was followed", () => {
    const expired = sessionExpiredLine(barView("session-expired"));

    expect(expired).toBeNull();
  });
});

describe("checkBarEnvironment", () => {
  const starting: TerminalStatus = {
    kind: "starting",
    copy: "starting",
    startedAt: 0,
    isSlow: false,
  };
  const stopped: TerminalStatus = { kind: "stopped", isMemoryLimit: false };
  const running: TerminalStatus = { kind: "running" };

  it.each<{ id: string; status: TerminalStatus | null; environment: CheckBarEnvironment }>([
    { id: "U-env-1", status: null, environment: "starting" },
    { id: "U-env-2", status: starting, environment: "starting" },
    { id: "U-env-3", status: running, environment: "running" },
    { id: "U-env-4", status: { kind: "taken-over" }, environment: "running" },
    { id: "U-env-5", status: stopped, environment: "not-running" },
    {
      id: "U-env-6",
      status: { kind: "failed", failure: { kind: "docker-down" } },
      environment: "not-running",
    },
    {
      id: "U-env-7",
      status: { kind: "failed", failure: { kind: "reconnect-failed" } },
      environment: "running",
    },
    {
      id: "U-env-8",
      status: { kind: "session-expired", shown: starting },
      environment: "starting",
    },
    {
      id: "U-env-9",
      status: { kind: "session-expired", shown: stopped },
      environment: "not-running",
    },
  ])("$id reads $status.kind as $environment", ({ status, environment }) => {
    const read = checkBarEnvironment(status);

    expect(read).toBe(environment);
  });
});

type ShownControl = "environment" | "reconnect" | "results" | "spinner" | "timer";

function shown(runChecksReason: string | null, ...controls: ShownControl[]): CheckBarDisplay {
  return {
    runChecksReason,
    isToEnvironmentShown: controls.includes("environment"),
    isReconnectShown: controls.includes("reconnect"),
    isOpenResultsShown: controls.includes("results"),
    isSpinnerShown: controls.includes("spinner"),
    isTimerShown: controls.includes("timer"),
  };
}

interface BarRow {
  id: string;
  behaviour: string;
  view: CheckBarView;
  line: StatusLine;
  environment: CheckBarEnvironment;
  expected: CheckBarDisplay;
}

function bar(
  id: string,
  behaviour: string,
  view: CheckBarView,
  summary: LineSummary,
  environment: CheckBarEnvironment,
  expected: CheckBarDisplay,
): BarRow {
  return { id, behaviour, view, line: line(summary), environment, expected };
}

const IDLE = barView("idle");
const FOLLOWING = barView("following", { attemptId: "a1", runStartedAt: T1 });
const RESULT_LOST = { attemptId: "a1", runStartedAt: T1 };

describe("checkBarDisplay", () => {
  it.each<BarRow>([
    bar(
      "U-bar-1",
      "enables run checks with no run and the environment running",
      IDLE,
      "empty",
      "running",
      shown(null),
    ),
    bar(
      "U-bar-2",
      "gives the environment-starting reason and no environment button while it starts",
      IDLE,
      "empty",
      "starting",
      shown(ENV_STARTING),
    ),
    bar(
      "U-bar-3",
      "offers the environment button and the results after an end text, environment stopped",
      IDLE,
      "checks-count",
      "not-running",
      shown(ENV_FIRST, "environment", "results"),
    ),
    bar(
      "U-bar-4",
      "says the checks are finished in S3 and offers the results",
      barView("idle", { state: S3 }),
      "lesson-not-passed",
      "not-running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-5",
      "says the checks are finished in S12 with the environment running",
      barView("idle", { state: S12 }),
      "lesson-passed",
      "running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-6",
      "keeps run checks enabled on a passed lesson with no counted check",
      barView("idle", { state: NO_COUNTED }),
      "empty",
      "running",
      shown(null),
    ),
    bar(
      "U-bar-7",
      "disables run checks with the wait reason while a start answer is pending",
      barView("starting"),
      "checks-count",
      "running",
      shown(WAIT, "results"),
    ),
    bar(
      "U-bar-8",
      "shows the spinner and the timer with the wait reason while following",
      FOLLOWING,
      "running",
      "running",
      shown(WAIT, "spinner", "timer"),
    ),
    bar(
      "U-bar-9",
      "hides the timer while the run's start time is unknown",
      barView("following", { attemptId: "a1" }),
      "running",
      "running",
      shown(WAIT, "spinner"),
    ),
    bar(
      "U-bar-10",
      "puts the wait reason before the stopped environment while reconnecting",
      barView("reconnecting", RESULT_LOST),
      "reconnecting",
      "not-running",
      shown(WAIT, "spinner", "timer"),
    ),
    bar(
      "U-bar-11",
      "keeps the run shown going while the end read is pending",
      barView("ending", RESULT_LOST),
      "running",
      "running",
      shown(WAIT, "spinner", "timer"),
    ),
    bar(
      "U-bar-12",
      "puts the wait reason before the finished checks while following",
      barView("following", { ...RESULT_LOST, state: S3 }),
      "running",
      "running",
      shown(WAIT, "spinner", "timer"),
    ),
    bar(
      "U-bar-13",
      "offers reconnect with the result-pending reason after the stream failed",
      barView("stream-failed", RESULT_LOST),
      "result-unavailable",
      "running",
      shown(PENDING, "reconnect"),
    ),
    bar(
      "U-bar-14",
      "offers reconnect with the result-pending reason after the stream was not found",
      barView("stream-not-found", RESULT_LOST),
      "result-unavailable",
      "running",
      shown(PENDING, "reconnect"),
    ),
    bar(
      "U-bar-15",
      "puts result pending before the finished checks and the environment after an unreadable end",
      barView("end-unreadable", { ...RESULT_LOST, state: S3 }),
      "result-unavailable",
      "not-running",
      shown(PENDING, "reconnect"),
    ),
    bar(
      "U-bar-16",
      "gives the result-pending reason and no reconnect after the session expired during a run",
      barView("session-expired", RESULT_LOST),
      "result-unavailable",
      "running",
      shown(PENDING),
    ),
    bar(
      "U-bar-17",
      "gives the sign-in reason over a stopped environment, without the environment button, after the session expired with no run followed",
      barView("session-expired"),
      "checks-count",
      "not-running",
      shown(SIGN_IN, "results"),
    ),
    bar(
      "U-bar-18",
      "keeps run checks enabled and offers the results after summary 8",
      IDLE,
      "environment-maintenance",
      "running",
      shown(null, "results"),
    ),
    bar(
      "U-bar-19",
      "keeps run checks enabled and offers the results after summary 4",
      IDLE,
      "runner-error",
      "running",
      shown(null, "results"),
    ),
    bar(
      "U-bar-20",
      "enables run checks with no results button when the check state could not be read",
      barView("idle", { state: null, isStateUnreadable: true }),
      "empty",
      "running",
      shown(null),
    ),
    bar(
      "U-bar-21",
      "gives the sign-in reason with the environment running after the session expired with no run followed",
      barView("session-expired"),
      "checks-count",
      "running",
      shown(SIGN_IN, "results"),
    ),
    bar(
      "U-bar-22",
      "puts the sign-in reason before the starting environment after the session expired with no run followed",
      barView("session-expired"),
      "empty",
      "starting",
      shown(SIGN_IN),
    ),
    bar(
      "U-bar-23",
      "keeps the finished reason over the sign-in reason after the session expired with nothing left to run",
      barView("session-expired", { state: S3 }),
      "lesson-not-passed",
      "not-running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-24",
      "names the quiz in the reason, with no environment button, when only the quiz is open in progress",
      barView("idle", { state: QUIZ_OPEN_RUN_CLOSED }),
      "checks-count",
      "not-running",
      shown(QUIZ_OPEN_REASON, "results"),
    ),
    bar(
      "U-bar-25",
      "names the quiz in the reason on a passed lesson whose quiz is open",
      barView("idle", { state: S12_QUIZ_OPEN }),
      "lesson-passed",
      "running",
      shown(QUIZ_OPEN_REASON, "results"),
    ),
    bar(
      "U-bar-26",
      "says the checks are finished on a passed lesson whose quiz is passed",
      barView("idle", { state: S12_QUIZ_PASSED }),
      "lesson-passed",
      "running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-27",
      "says the checks are finished on a passed lesson whose quiz is closed",
      barView("idle", { state: S12_QUIZ_CLOSED }),
      "lesson-passed",
      "running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-28",
      "keeps the finished reason in S3 with an open quiz",
      barView("idle", { state: S3_QUIZ_OPEN }),
      "lesson-not-passed",
      "not-running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-29",
      "keeps the finished reason in S3 with a passed quiz",
      barView("idle", { state: S3_QUIZ_PASSED }),
      "lesson-not-passed",
      "not-running",
      shown(FINISHED, "results"),
    ),
    bar(
      "U-bar-30",
      "puts the quiz reason before the sign-in and environment reasons after the session expired with no run followed",
      barView("session-expired", { state: S12_QUIZ_OPEN }),
      "lesson-passed",
      "not-running",
      shown(QUIZ_OPEN_REASON, "results"),
    ),
    bar(
      "U-bar-31",
      "says the checks are finished on a passed lesson whose open quiz is not counted",
      barView("idle", { state: S12_UNCOUNTED_QUIZ_OPEN }),
      "lesson-passed",
      "running",
      shown(FINISHED, "results"),
    ),
  ])("$id $behaviour", ({ view, line: decided, environment, expected }) => {
    const display = checkBarDisplay({ view, line: decided, environment });

    expect(display).toEqual(expected);
  });
});

interface ActionsRow {
  id: string;
  behaviour: string;
  view: CheckBarView | null;
  environment: CheckBarEnvironment;
  /** A restart's or reset's own request was answered 401. */
  isMaintenanceUnauthenticated: boolean;
  expected: string | null;
}

describe("actionsDisabledReason", () => {
  it.each<ActionsRow>([
    {
      id: "U-act-1",
      behaviour:
        "enables restart and reset on a page without a check bar while the environment runs",
      view: null,
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: null,
    },
    {
      id: "U-act-2",
      behaviour:
        "gives the not-running reason on a page without a check bar while the environment starts",
      view: null,
      environment: "starting",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-3",
      behaviour:
        "gives the not-running reason on a page without a check bar when the environment stopped",
      view: null,
      environment: "not-running",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-4",
      behaviour: "enables them with no run",
      view: IDLE,
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: null,
    },
    {
      id: "U-act-5",
      behaviour: "gives the not-running reason while the environment starts",
      view: IDLE,
      environment: "starting",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-6",
      behaviour: "gives the not-running reason when the environment stopped",
      view: IDLE,
      environment: "not-running",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-7",
      behaviour: "keeps them enabled while a start answer is pending",
      view: barView("starting"),
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: null,
    },
    {
      id: "U-act-8",
      behaviour: "gives the wait reason while a run is followed",
      view: FOLLOWING,
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: WAIT,
    },
    {
      id: "U-act-9",
      behaviour: "puts the wait reason before the environment one while reconnecting",
      view: barView("reconnecting", RESULT_LOST),
      environment: "not-running",
      isMaintenanceUnauthenticated: false,
      expected: WAIT,
    },
    {
      id: "U-act-10",
      behaviour: "gives the wait reason while the end is read",
      view: barView("ending", RESULT_LOST),
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: WAIT,
    },
    {
      id: "U-act-11",
      behaviour: "enables them after the stream failed",
      view: barView("stream-failed", RESULT_LOST),
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: null,
    },
    {
      id: "U-act-12",
      behaviour: "enables them after a 404",
      view: barView("stream-not-found", RESULT_LOST),
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: null,
    },
    {
      id: "U-act-13",
      behaviour: "gives the not-running reason after an unreadable end",
      view: barView("end-unreadable", RESULT_LOST),
      environment: "not-running",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-14",
      behaviour: "enables them after the session expired with a run followed",
      view: barView("session-expired", RESULT_LOST),
      environment: "running",
      isMaintenanceUnauthenticated: false,
      expected: null,
    },
    {
      id: "U-act-15",
      behaviour: "gives the not-running reason after the session expired, environment stopped",
      view: barView("session-expired"),
      environment: "not-running",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-16",
      behaviour: "gives the not-running reason after the session expired, environment starting",
      view: barView("session-expired"),
      environment: "starting",
      isMaintenanceUnauthenticated: false,
      expected: ENV_NOT_RUNNING,
    },
    {
      id: "U-act-17",
      behaviour:
        "gives the sign-in reason after the restart or reset answered 401, environment starting",
      view: IDLE,
      environment: "starting",
      isMaintenanceUnauthenticated: true,
      expected: SIGN_IN,
    },
    {
      id: "U-act-18",
      behaviour:
        "gives the sign-in reason after the restart or reset answered 401, environment stopped",
      view: IDLE,
      environment: "not-running",
      isMaintenanceUnauthenticated: true,
      expected: SIGN_IN,
    },
    {
      id: "U-act-19",
      behaviour:
        "gives the sign-in reason after the restart or reset answered 401, environment running",
      view: IDLE,
      environment: "running",
      isMaintenanceUnauthenticated: true,
      expected: SIGN_IN,
    },
    {
      id: "U-act-20",
      behaviour: "keeps the wait reason over the sign-in reason while a run is shown",
      view: FOLLOWING,
      environment: "running",
      isMaintenanceUnauthenticated: true,
      expected: WAIT,
    },
  ])("$id $behaviour", ({ view, environment, isMaintenanceUnauthenticated, expected }) => {
    const reason = actionsDisabledReason(view, environment, isMaintenanceUnauthenticated);

    expect(reason).toBe(expected);
  });
});

const PHASES: readonly CheckBarPhase[] = [
  "idle",
  "starting",
  "following",
  "reconnecting",
  "ending",
  "stream-failed",
  "stream-not-found",
  "end-unreadable",
  "session-expired",
];
const SUMMARIES: readonly LineSummary[] = [
  "empty",
  "running",
  "reconnecting",
  "result-unavailable",
  "runner-error",
  "lesson-passed",
  "lesson-not-passed",
  "checks-count",
  "quiz-left",
  "environment-maintenance",
];
// The display reads the state only through null, nothing-to-run and an open counted quiz: these
// seven cover all three.
const STATES: readonly (CheckStateView | null)[] = [
  null,
  idleState(),
  S3,
  S12,
  QUIZ_OPEN_RUN_CLOSED,
  S12_QUIZ_OPEN,
  S3_QUIZ_OPEN,
];
const ENVIRONMENTS: readonly CheckBarEnvironment[] = ["starting", "running", "not-running"];
// 9 phases x 2 attempt ids x 2 start times x 7 states x 2 unreadable flags x 10 lines
// x 3 environments.
const EVERY_BAR_INPUT_COUNT = 15120;

function everyBarView(): CheckBarView[] {
  return PHASES.flatMap((phase) =>
    [null, "a1"].flatMap((attemptId) =>
      [null, T1].flatMap((runStartedAt) =>
        STATES.flatMap((state) =>
          [false, true].map((isStateUnreadable) =>
            barView(phase, { attemptId, runStartedAt, state, isStateUnreadable }),
          ),
        ),
      ),
    ),
  );
}

const EVERY_BAR_INPUT: readonly CheckBarInput[] = everyBarView().flatMap((view) =>
  SUMMARIES.flatMap((summary) =>
    ENVIRONMENTS.map((environment) => ({ view, line: line(summary), environment })),
  ),
);

function violations(holds: (display: CheckBarDisplay) => boolean): CheckBarInput[] {
  return EVERY_BAR_INPUT.filter((input) => !holds(checkBarDisplay(input)));
}

function violationsAmong(
  isIncluded: (input: CheckBarInput) => boolean,
  holds: (display: CheckBarDisplay) => boolean,
): CheckBarInput[] {
  return EVERY_BAR_INPUT.filter((input) => isIncluded(input) && !holds(checkBarDisplay(input)));
}

function isExpiredWithNoRunFollowed(input: CheckBarInput): boolean {
  return input.view.phase === "session-expired" && input.view.attemptId === null;
}

// The five nothing-to-run states (S3, S12, QUIZ_OPEN_RUN_CLOSED, S12_QUIZ_OPEN, S3_QUIZ_OPEN) are
// matched by identity, not by isNothingToRun, so the expectation does not lean on the code under
// test.
const NOTHING_TO_RUN_STATES: ReadonlySet<CheckStateView> = new Set([
  S3,
  S12,
  QUIZ_OPEN_RUN_CLOSED,
  S12_QUIZ_OPEN,
  S3_QUIZ_OPEN,
]);

function isNothingLeftToRun(input: CheckBarInput): boolean {
  return input.view.state !== null && NOTHING_TO_RUN_STATES.has(input.view.state);
}

// By identity too: the quiz reason only where the quiz is the one open check and the lesson is not
// finished not passed.
function expectedNothingToRunReason(state: CheckStateView | null): string {
  return state === QUIZ_OPEN_RUN_CLOSED || state === S12_QUIZ_OPEN ? QUIZ_OPEN_REASON : FINISHED;
}

describe("checkBarDisplay over every input", () => {
  it("U-bar-P0 enumerates every combination of the listed values", () => {
    const count = EVERY_BAR_INPUT.length;

    expect(count).toBe(EVERY_BAR_INPUT_COUNT);
  });

  it("U-bar-P1 never shows the environment button and the reconnect button together", () => {
    const found = violations(
      (display) => !(display.isToEnvironmentShown && display.isReconnectShown),
    );

    expect(found).toEqual([]);
  });

  it("U-bar-P2 shows the reconnect button only with the result-pending reason", () => {
    const found = violations(
      (display) => !display.isReconnectShown || display.runChecksReason === PENDING,
    );

    expect(found).toEqual([]);
  });

  it("U-bar-P3 makes the run reason win on both controls while the run is shown going", () => {
    const found = EVERY_BAR_INPUT.filter((input) => {
      const display = checkBarDisplay(input);
      return (
        display.isSpinnerShown &&
        !(
          display.runChecksReason === WAIT &&
          actionsDisabledReason(input.view, input.environment, false) === WAIT
        )
      );
    });

    expect(found).toEqual([]);
  });

  it("U-bar-P4 shows the timer only with the spinner", () => {
    const found = violations((display) => !display.isTimerShown || display.isSpinnerShown);

    expect(found).toEqual([]);
  });

  it("U-bar-P5 gives the sign-in reason and no environment button whenever the session expired with no run followed and something is left to run", () => {
    const found = violationsAmong(
      (input) => isExpiredWithNoRunFollowed(input) && !isNothingLeftToRun(input),
      (display) => display.runChecksReason === SIGN_IN && !display.isToEnvironmentShown,
    );

    expect(found).toEqual([]);
  });

  it("U-bar-P6 keeps the nothing-to-run reason of the state after the session expired with nothing left to run", () => {
    const found = EVERY_BAR_INPUT.filter(
      (input) =>
        isExpiredWithNoRunFollowed(input) &&
        isNothingLeftToRun(input) &&
        checkBarDisplay(input).runChecksReason !== expectedNothingToRunReason(input.view.state),
    );

    expect(found).toEqual([]);
  });
});

describe("isNothingToRun", () => {
  it("U-line-FU8 answers the refused press in the quiz corner with the counts, not a runner error, and names the quiz in the reason", () => {
    const isNothing = isNothingToRun(QUIZ_OPEN_RUN_CLOSED);
    const decided = statusLineChange({
      kind: "start-refused",
      reason: "no-check-in-next-run",
      reread: isNothing
        ? { kind: "nothing-to-run", state: QUIZ_OPEN_RUN_CLOSED }
        : { kind: "state", state: QUIZ_OPEN_RUN_CLOSED },
    });

    const display = checkBarDisplay({
      view: barView("idle", { state: QUIZ_OPEN_RUN_CLOSED }),
      line: decided.line,
      environment: "running",
    });

    expect(isNothing).toBe(true);
    expect(decided.line.text).toBe("Пройдено: 0 из 1. Закрытых проверок: 1");
    expect(display.runChecksReason).toBe(QUIZ_OPEN_REASON);
  });

  it("keeps something to run while a run would include a check, and nothing before the start", () => {
    const inProgress = lesson({ outcome: "in-progress", countedCount: 2, hasNextRun: true });
    const notStarted = lesson({ outcome: "not-started", countedCount: 2, hasNextRun: false });

    expect([isNothingToRun(inProgress), isNothingToRun(notStarted)]).toEqual([false, false]);
  });
});
