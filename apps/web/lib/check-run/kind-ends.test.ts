// @vitest-environment node
import type { Check } from "@academy/lesson-schema/schema";
import { describe, expect, it } from "vitest";
import { collectingLog } from "@/test/log-absence";
import { verdictStdout } from "@/test/mentor-results";
import {
  bugHuntCheck,
  commandCheck,
  hiddenTaskCheck,
  lessonWith,
  quizCheck,
  rubricCheck,
} from "@/test/progress-facts";
import { endOfKind } from "./kind-ends";
import type { CheckEnd, GradedEnd } from "./result";
import type { CheckRun } from "./start";

// U-ke: the seam between a check's kind and the end the writer stores.

const COURSE_ID = "course";

function runOf(checks: Check[]): CheckRun {
  return {
    attemptId: "6a1f0c2e-93b4-4d57-8e21-0f5d7c3a9b64",
    userId: "user",
    courseId: COURSE_ID,
    lesson: lessonWith(checks),
    includedChecks: checks.map((check) => ({ checkId: check.id, checkKind: check.kind })),
    startedAt: new Date(0),
    previousStartedAt: null,
  };
}

const PASSING_EXIT: CheckEnd = { end: "exit", exitCode: 0, stdout: "all good" };

const NO_VERDICT: GradedEnd = {
  end: "graded",
  status: "error",
  message: null,
  rawError: "mentor: no-verdict",
  score: null,
  costUsd: null,
  isBudgetExhausted: false,
};

function noVerdictRecord(checkId: string) {
  return {
    event: "mentor-failed",
    courseId: COURSE_ID,
    lessonId: "lesson",
    checkId,
    reason: "no-verdict",
  };
}

describe("endOfKind fails closed on an exit end it cannot map", () => {
  it("stores error mentor: no-verdict, not passed, for exit 0 of a check id the lesson lacks", () => {
    const collected = collectingLog();

    const end = endOfKind(runOf([commandCheck("a")]), "gone", PASSING_EXIT, collected.log);

    expect(end).toEqual(NO_VERDICT);
    expect(collected.records).toEqual([noVerdictRecord("gone")]);
  });

  it("stores error mentor: no-verdict, not passed, for exit 0 of a kind with no mapping", () => {
    const collected = collectingLog();

    const end = endOfKind(runOf([quizCheck("q", { limit: 3 })]), "q", PASSING_EXIT, collected.log);

    expect(end).toEqual(NO_VERDICT);
    expect(collected.records).toEqual([noVerdictRecord("q")]);
  });
});

describe("endOfKind passes on what classifyResult already reads", () => {
  it("returns a command check's exit end unchanged and logs nothing", () => {
    const collected = collectingLog();

    const end = endOfKind(runOf([commandCheck("a")]), "a", PASSING_EXIT, collected.log);

    expect(end).toBe(PASSING_EXIT);
    expect(collected.records).toEqual([]);
  });

  it("returns a bug-hunt check's exit end unchanged and logs nothing", () => {
    const collected = collectingLog();

    const end = endOfKind(runOf([bugHuntCheck("hunt")]), "hunt", PASSING_EXIT, collected.log);

    expect(end).toBe(PASSING_EXIT);
    expect(collected.records).toEqual([]);
  });

  it("returns a rubric check's timeout-kill end unchanged and logs nothing", () => {
    const collected = collectingLog();
    const timeout: CheckEnd = { end: "timeout-kill" };

    const end = endOfKind(runOf([rubricCheck("review")]), "review", timeout, collected.log);

    expect(end).toBe(timeout);
    expect(collected.records).toEqual([]);
  });
});

describe("endOfKind maps a rubric check's exit end by the mentor's result", () => {
  it("grades a passed verdict against the check's passScore and logs nothing", () => {
    const collected = collectingLog();
    const stdout = verdictStdout({ passed: true, score: 0.69, feedback: "Missing a criterion." });

    const end = endOfKind(
      runOf([rubricCheck("review")]),
      "review",
      { end: "exit", exitCode: 0, stdout },
      collected.log,
    );

    expect(end).toMatchObject({ end: "graded", status: "failed", score: 0.69 });
    expect(collected.records).toEqual([]);
  });

  it("logs mentor-failed with the cost in millionths of a dollar for a budget stop", () => {
    const collected = collectingLog();
    const stdout = JSON.stringify({
      subtype: "error_max_budget_usd",
      is_error: true,
      total_cost_usd: 1.25,
    });

    endOfKind(
      runOf([rubricCheck("review")]),
      "review",
      { end: "exit", exitCode: 1, stdout },
      collected.log,
    );

    expect(collected.lines).toEqual([
      "web: check run mentor-failed course=course lesson=lesson check=review reason=budget-exceeded cost-micro-usd=1250000",
    ]);
  });
});

describe("endOfKind maps a hidden-task check's exit end by the service's object (#39)", () => {
  it("W-ke maps a hidden-task exit end through hiddenTaskEnd", () => {
    const collected = collectingLog();
    const stdout = JSON.stringify({
      agent: "finished",
      verify: { exitCode: 1, stdout: "probe 3 failed\n", truncated: false },
    });

    const end = endOfKind(
      runOf([hiddenTaskCheck("task", 2)]),
      "task",
      { end: "exit", exitCode: 0, stdout },
      collected.log,
    );

    expect(end).toEqual({ end: "exit", exitCode: 1, stdout: "probe 3 failed\n" });
    expect(collected.records).toEqual([]);
  });
});
