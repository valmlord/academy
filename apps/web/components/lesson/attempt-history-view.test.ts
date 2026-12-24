// @vitest-environment node

import type { CheckResultStatus } from "@academy/db";
import { describe, expect, it } from "vitest";
import type { HistoryAttemptView, HistoryResultView } from "@/lib/progress/attempt-history";
import {
  type AttemptDeepLinkInput,
  type AttemptDeepLinkTarget,
  attemptDeepLinkTarget,
  attemptSummary,
  formatAttemptDate,
  type HistoryStatus,
} from "./attempt-history-view";

// U-sum, U-date, U-dl (#713): what the attempt history says and where a deep link sends focus.

type ResultKind =
  | "passed"
  | "failed"
  | "timedOut"
  | "timedOutNotCounted"
  | "formatError"
  | "runnerError";

const RESULT_FIELDS: Record<
  ResultKind,
  { status: CheckResultStatus; isCounted: boolean; isFormatError: boolean }
> = {
  passed: { status: "passed", isCounted: true, isFormatError: false },
  failed: { status: "failed", isCounted: true, isFormatError: false },
  timedOut: { status: "timeout", isCounted: true, isFormatError: false },
  timedOutNotCounted: { status: "timeout", isCounted: false, isFormatError: false },
  formatError: { status: "failed", isCounted: false, isFormatError: true },
  runnerError: { status: "error", isCounted: false, isFormatError: false },
};

function results(...kinds: ResultKind[]): HistoryResultView[] {
  return kinds.map((kind, index) => ({
    checkId: `check-${index}`,
    title: `Check ${index}`,
    message: null,
    rawError: null,
    quizCounts: null,
    ...RESULT_FIELDS[kind],
  }));
}

describe("attemptSummary", () => {
  it.each<{ row: string; kinds: ResultKind[]; text: string; icon: string }>([
    {
      row: "(a) no result",
      kinds: [],
      text: "Сбой проверки, попытка не засчитана",
      icon: "warning",
    },
    {
      row: "(b) every result a runner error",
      kinds: ["runnerError", "runnerError"],
      text: "Сбой проверки, попытка не засчитана",
      icon: "warning",
    },
    {
      row: "(c) 1 of 3, two not counted",
      kinds: ["passed", "timedOutNotCounted", "formatError"],
      text: "Пройдено проверок: 1 из 3. Проверок с незасчитанной попыткой: 2",
      icon: "warning",
    },
    {
      row: "(c) 0 of 3, two not counted, one failure",
      kinds: ["failed", "runnerError", "formatError"],
      text: "Пройдено проверок: 0 из 3. Проверок с незасчитанной попыткой: 2",
      icon: "destructive",
    },
    {
      row: "(c) 0 of 3, three not counted",
      kinds: ["timedOutNotCounted", "formatError", "runnerError"],
      text: "Пройдено проверок: 0 из 3. Проверок с незасчитанной попыткой: 3",
      icon: "warning",
    },
    {
      row: "(c) 0 of 3, every one counted",
      kinds: ["failed", "failed", "timedOut"],
      text: "Пройдено проверок: 0 из 3",
      icon: "destructive",
    },
    {
      row: "(c) 1 of 2, one not counted",
      kinds: ["passed", "runnerError"],
      text: "Пройдено проверок: 1 из 2. Проверок с незасчитанной попыткой: 1",
      icon: "warning",
    },
    {
      row: "(c) 1 of 1",
      kinds: ["passed"],
      text: "Пройдено проверок: 1 из 1",
      icon: "success",
    },
  ])("U-sum $row reads $text with the $icon icon", ({ kinds, text, icon }) => {
    expect(attemptSummary(results(...kinds))).toEqual({ text, icon });
  });
});

describe("formatAttemptDate", () => {
  const ZONE = "Europe/Moscow";

  it.each([
    {
      row: "(a) the current year has no year",
      startedAt: "2026-11-04T11:05:00Z",
      now: "2026-11-05T09:00:00Z",
      text: "4 ноября, 14:05",
    },
    {
      row: "(b) another year shows it",
      startedAt: "2025-10-28T10:30:00Z",
      now: "2026-11-05T09:00:00Z",
      text: "28 октября 2025, 13:30",
    },
    {
      row: "(c) the zone's year, not UTC's, decides",
      startedAt: "2025-12-31T21:30:00Z",
      now: "2026-11-05T09:00:00Z",
      text: "1 января, 00:30",
    },
  ])("U-date $row: $text", ({ startedAt, now, text }) => {
    expect(formatAttemptDate(new Date(startedAt), new Date(now), ZONE)).toBe(text);
  });
});

const WITH_RESULTS = "0b0e8a52-5a8b-4c0e-9c55-6a3d2f1e0a01";
const PLAIN = "0b0e8a52-5a8b-4c0e-9c55-6a3d2f1e0a02";
const RUNNING = "0b0e8a52-5a8b-4c0e-9c55-6a3d2f1e0a03";
const UNKNOWN = "0b0e8a52-5a8b-4c0e-9c55-6a3d2f1e0a04";
const OTHER_LESSON = "0b0e8a52-5a8b-4c0e-9c55-6a3d2f1e0a05";

function attempt(attemptId: string, number: number, kinds: ResultKind[]): HistoryAttemptView {
  return {
    attemptId,
    number,
    startedAt: new Date("2026-11-04T11:05:00Z"),
    results: results(...kinds),
  };
}

const LOADED: HistoryStatus = {
  kind: "loaded",
  history: { attempts: [attempt(PLAIN, 2, []), attempt(WITH_RESULTS, 1, ["failed"])] },
};
const EMPTY: HistoryStatus = { kind: "loaded", history: { attempts: [] } };

describe("attemptDeepLinkTarget", () => {
  it.each<{ row: string; input: Partial<AttemptDeepLinkInput>; target: AttemptDeepLinkTarget }>([
    {
      row: "row 1: an attempt with results",
      input: { attempt: WITH_RESULTS },
      target: { kind: "attempt-button", attemptId: WITH_RESULTS },
    },
    {
      row: "row 2: an attempt with no result",
      input: { attempt: PLAIN },
      target: { kind: "plain-item", attemptId: PLAIN },
    },
    {
      row: "row 3: the running attempt with a list",
      input: { attempt: RUNNING },
      target: { kind: "history-heading" },
    },
    {
      row: "row 3: the running attempt with an empty list",
      input: { attempt: RUNNING, history: EMPTY },
      target: { kind: "history-heading" },
    },
    {
      row: "row 4: the running attempt with the history unreadable",
      input: { attempt: RUNNING, history: { kind: "error" } },
      target: { kind: "history-heading" },
    },
    {
      row: "row 4: an unknown uuid with the history unreadable",
      input: { attempt: UNKNOWN, history: { kind: "error" } },
      target: { kind: "history-heading" },
    },
    {
      row: "row 4: a malformed value with the history unreadable",
      input: { attempt: "x", history: { kind: "error" } },
      target: { kind: "history-heading" },
    },
    { row: "row 5: an unknown uuid", input: { attempt: UNKNOWN }, target: { kind: "none" } },
    { row: "row 5: a malformed value", input: { attempt: "x" }, target: { kind: "none" } },
    {
      row: "row 5: another lesson's attempt",
      input: { attempt: OTHER_LESSON },
      target: { kind: "none" },
    },
    { row: "no attempt", input: { attempt: null }, target: { kind: "none" } },
    {
      row: "an unread history",
      input: { attempt: WITH_RESULTS, history: { kind: "unread" } },
      target: { kind: "none" },
    },
    {
      row: "another tab on mount, an attempt with results",
      input: { attempt: WITH_RESULTS, isChecksTabOnMount: false },
      target: { kind: "none" },
    },
    {
      row: "another tab on mount, the running attempt",
      input: { attempt: RUNNING, isChecksTabOnMount: false },
      target: { kind: "none" },
    },
    {
      row: "another tab on mount, the history unreadable",
      input: { attempt: UNKNOWN, isChecksTabOnMount: false, history: { kind: "error" } },
      target: { kind: "none" },
    },
  ])("U-dl $row -> $target.kind", ({ input, target }) => {
    const full: AttemptDeepLinkInput = {
      attempt: null,
      isChecksTabOnMount: true,
      history: LOADED,
      runningAttemptId: RUNNING,
      ...input,
    };

    expect(attemptDeepLinkTarget(full)).toEqual(target);
  });
});
