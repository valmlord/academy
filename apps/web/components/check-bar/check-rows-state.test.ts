// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { AttemptCheckView, CheckView, ResultView } from "@/lib/progress/check-state";
import { finishedState, passedResult, T1, T2 } from "@/test/check-bar-machine";
import { ROWS_NOT_DRAWN, type RowsMemory, rememberRowResults } from "./check-rows-state";

// CRS (#697): which rows the memory opens, by design/flows/checks.md "When a row is open". The
// page tests (checks-tab.test.tsx, CW-open-*) cover the paths a page can reach; these test the rule
// itself, including the fallback to an older result (CRS-3), which a page reaches only after a
// failed end read and another tab's run.

const CARDS = "cards";
const TESTS = "tests";
const QUIZ = "quiz";
const EARLIER = T1;
const LATER = T2;
const LATEST = new Date(T2.getTime() + 5000);

function checkOf(checkId: string, latestResult: ResultView | null): CheckView {
  return {
    checkId,
    kind: "command",
    title: `Title of ${checkId}`,
    timeoutSec: 30,
    isCounted: true,
    spendsTokens: false,
    maxSpendUsd: null,
    failedCount: 1,
    attemptLimit: 10,
    mentorAfter: null,
    hasPassed: false,
    isClosed: false,
    isInNextRun: true,
    latestResult,
  };
}

function failure(attemptId: string, finishedAt: Date): ResultView {
  return { ...passedResult(attemptId), status: "failed", finishedAt };
}

function doneEntry(checkId: string, result: ResultView): AttemptCheckView {
  return { checkId, state: "done", runningStartedAt: null, result };
}

function viewOf(checks: CheckView[] | null, attemptChecks: AttemptCheckView[] = []): CheckBarView {
  return {
    phase: "idle",
    attemptId: null,
    runStartedAt: null,
    state: checks === null ? null : { ...finishedState("a0"), checks },
    attemptChecks,
    isStateUnreadable: checks === null,
  };
}

function closedAll(memory: RowsMemory): RowsMemory {
  return { ...memory, openCheckIds: new Set() };
}

describe("the rows' memory of results (AC132)", () => {
  it("CRS-1 takes the defaults from the first view with a state, and none from a view without one", () => {
    const unreadable = rememberRowResults(ROWS_NOT_DRAWN, viewOf(null));
    expect(unreadable, "a view with no state").toBe(ROWS_NOT_DRAWN);

    const drawn = rememberRowResults(
      unreadable,
      viewOf([
        checkOf(CARDS, failure("a0", LATER)),
        checkOf(TESTS, passedResult("a0")),
        checkOf(QUIZ, null),
      ]),
    );

    expect([...drawn.openCheckIds]).toEqual([CARDS]);
  });

  // The hook sets state while the result differs by reference, so a memory that stayed undrawn
  // would take the defaults again on every render and never settle.
  it("CRS-1b draws rows with no result once, and the same view again changes nothing", () => {
    const drawn = rememberRowResults(ROWS_NOT_DRAWN, viewOf([checkOf(CARDS, null)]));

    expect(drawn.newestSeen).toEqual(new Map());
    expect(rememberRowResults(drawn, viewOf([checkOf(CARDS, null)]))).toBe(drawn);
  });

  it("CRS-2 counts the same result reached twice once", () => {
    const streamed = rememberRowResults(
      ROWS_NOT_DRAWN,
      viewOf([checkOf(CARDS, null)], [doneEntry(CARDS, failure("a1", LATER))]),
    );
    expect([...streamed.openCheckIds], "after the stream's result").toEqual([CARDS]);
    const closed = closedAll(streamed);

    const reread = rememberRowResults(closed, viewOf([checkOf(CARDS, failure("a1", LATER))]));

    expect(reread).toBe(closed);
  });

  it("CRS-3 does not count an older result the cleared run rows fall back to (rule 4)", () => {
    const seen = rememberRowResults(
      ROWS_NOT_DRAWN,
      viewOf([checkOf(CARDS, failure("a0", EARLIER))], [doneEntry(CARDS, failure("a1", LATER))]),
    );
    const closed = closedAll(seen);

    const fellBack = rememberRowResults(closed, viewOf([checkOf(CARDS, failure("a0", EARLIER))]));
    expect(fellBack, "the older result a0").toBe(closed);
    const cameBack = rememberRowResults(fellBack, viewOf([checkOf(CARDS, failure("a1", LATER))]));
    expect(cameBack, "the seen result a1 again").toBe(closed);
    const next = rememberRowResults(cameBack, viewOf([checkOf(CARDS, failure("a2", LATEST))]));

    expect([...next.openCheckIds], "the next result a2").toEqual([CARDS]);
  });
});
