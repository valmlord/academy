// @vitest-environment node
import type { Check } from "@academy/lesson-schema/schema";
import { describe, expect, it } from "vitest";
import { type CollectingLog, collectingLog } from "@/test/log-absence";
import { commandCheck, hiddenTaskCheck, lessonWith, quizCheck } from "@/test/progress-facts";
import { manualTimers } from "@/test/run-deadline-timers";
import type { DeadlineOutcome } from "./deadline";
import type { DriverOutcome } from "./driver";
import type { CheckRunLog, CheckRunLogEvent } from "./log";
import { type AttemptEnd, type CheckRunEvent, CheckRunRegistry } from "./registry";
import {
  armRunDeadline,
  MAX_TIMER_DELAY_MS,
  RUN_DEADLINE_SETTINGS,
  type RunDeadlineEnd,
  type RunDeadlineSettings,
  runDeadlineMs,
} from "./run-deadline";
import type { CheckRun } from "./start";

// U-rd: armRunDeadline over manual timers, a scripted driver handle and a scripted deadline
// transaction. No test waits real time beyond one setImmediate turn, except U-rd-10, which checks
// the production timers.

const ATTEMPT_ID = "attempt-1";
const IDS = { courseId: "course", lessonId: "lesson" };
const MARGIN_MS = 70_000;
const RETRY_MS = 30_000;
const WAIT_RECORD_MS = 60_000;
// One command check of 60 s plus its margin.
const ONE_CHECK_BUDGET_MS = 130_000;

const END: AttemptEnd = { status: "failed", finishedAt: new Date("2026-12-07T09:00:00Z") };
const FINISHED: DeadlineOutcome = { kind: "finished", end: END };
const ALREADY_FINISHED: DeadlineOutcome = { kind: "already-finished", end: END };
const GONE: DeadlineOutcome = { kind: "attempt-gone" };
const NO_INCLUDED: DeadlineOutcome = { kind: "attempt-unfinishable", reason: "no-included-checks" };
const UNKNOWN_KIND: DeadlineOutcome = {
  kind: "attempt-unfinishable",
  reason: "unknown-stored-kind",
};
const FAILED_TRY: DeadlineOutcome = {
  kind: "deadline-failed",
  failure: "connection-failure",
  constraint: "none",
};
const LOST: DriverOutcome = { kind: "left-to-deadline", cause: "result-lost" };
const GIVEN_UP_RECORD = { event: "deadline-given-up", ...IDS };
const WAITING_RECORD = { event: "deadline-waiting", ...IDS };

type Answer = DeadlineOutcome | "reject" | "hold";

/** The log sink failed; thrown by throwingOn. */
class SinkDownError extends Error {
  constructor(readonly event: CheckRunLogEvent) {
    super(`the log sink refused ${event}`);
    this.name = "SinkDownError";
  }
}

/** A run of the given checks, all of them included, in lesson order. */
function runOf(checks: Check[], includedIds?: string[]): CheckRun {
  const lesson = lessonWith(checks);
  const kindOf = new Map(checks.map((check) => [check.id, check.kind]));
  const ids = includedIds ?? checks.map((check) => check.id);
  return {
    attemptId: ATTEMPT_ID,
    userId: "user",
    courseId: IDS.courseId,
    lesson,
    includedChecks: ids.map((id) => ({ checkId: id, checkKind: kindOf.get(id) ?? "command" })),
    startedAt: new Date("2026-12-07T08:00:00Z"),
    previousStartedAt: null,
  };
}

function commandOf(id: string, timeoutSec: number): Check {
  return { id, title: `Check ${id}`, weight: 1, kind: "command", run: "true", timeoutSec };
}

/** A sink that collects every record but `event`, on which it throws. */
function throwingOn(event: CheckRunLogEvent, collected: CollectingLog): CheckRunLog {
  return (record) => {
    if (record.event === event) throw new SinkDownError(event);
    collected.log(record);
  };
}

class ScriptedHandle {
  aborts = 0;
  resolve: (outcome: DriverOutcome) => void = () => undefined;
  readonly done = new Promise<DriverOutcome>((resolve) => {
    this.resolve = resolve;
  });

  abort(): void {
    this.aborts += 1;
  }
}

/** Answers in script order; a call past the script rejects. */
class ScriptedFinish {
  calls = 0;
  /** Settles the held answer. */
  release: (answer: DeadlineOutcome) => void = () => undefined;

  constructor(private readonly answers: readonly Answer[]) {}

  readonly call = (): Promise<DeadlineOutcome> => {
    const answer = this.answers[this.calls];
    this.calls += 1;
    if (answer === undefined || answer === "reject") {
      return Promise.reject(new Error(`deadline call ${this.calls} was not scripted`));
    }
    if (answer !== "hold") return Promise.resolve(answer);
    return new Promise((resolve) => {
      this.release = resolve;
    });
  };
}

interface Observed {
  value: RunDeadlineEnd | "pending" | "rejected";
}

function observe(end: Promise<RunDeadlineEnd>): Observed {
  const holder: Observed = { value: "pending" };
  end.then(
    (value) => Object.assign(holder, { value }),
    () => Object.assign(holder, { value: "rejected" }),
  );
  return holder;
}

/** Every scripted promise settles in microtasks, which drain before this turn. */
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface HarnessOptions {
  script?: readonly Answer[];
  checks?: Check[];
  settings?: Partial<Omit<RunDeadlineSettings, "timers">>;
  isProduction?: boolean;
  throwOn?: CheckRunLogEvent;
}

function arm(options: HarnessOptions = {}) {
  const timers = manualTimers();
  const collected = collectingLog();
  const log =
    options.throwOn === undefined ? collected.log : throwingOn(options.throwOn, collected);
  const registry = new CheckRunRegistry(log);
  registry.openAttempt(ATTEMPT_ID);
  const events: CheckRunEvent[] = [];
  registry.subscribe(ATTEMPT_ID, (event) => events.push(event));
  const base: RunDeadlineSettings = options.isProduction
    ? { ...RUN_DEADLINE_SETTINGS, timers }
    : { timers, marginPerCheckMs: MARGIN_MS, retryIntervalMs: RETRY_MS, tries: 3 };
  const settings = { ...base, ...options.settings };
  const handle = new ScriptedHandle();
  const finish = new ScriptedFinish(options.script ?? []);
  const run = runOf(options.checks ?? [commandCheck("a")]);
  const end = observe(armRunDeadline(handle, run, { registry, log }, settings, finish.call));
  // The pending list before each fire of drive().
  const snapshots: number[][] = [];
  const drive = async (): Promise<void> => {
    for (let fired = 0; fired < 25 && timers.pending().length > 0; fired += 1) {
      snapshots.push(timers.pending());
      timers.fireNext();
      await flush();
    }
  };
  return { timers, handle, finish, registry, events, collected, end, snapshots, drive };
}

type Harness = ReturnType<typeof arm>;

async function fire(h: Harness): Promise<void> {
  h.timers.fireNext();
  await flush();
}

/** Fires the deadline, lets the driver end stopped, and lets the first try answer. */
async function fireAndStop(h: Harness): Promise<void> {
  await fire(h);
  h.handle.resolve({ kind: "stopped" });
  await flush();
}

function eventTypes(events: readonly CheckRunEvent[]): string[] {
  return events.map((event) => event.type);
}

/** Narrows a timer handle to Node's Timeout without an assertion. */
function isTimeout(value: unknown): value is NodeJS.Timeout {
  return typeof value === "object" && value !== null && "hasRef" in value && "unref" in value;
}

describe("runDeadlineMs", () => {
  it.each<[string, Check[], string[] | undefined, number]>([
    ["one command check of 60 s gives 130_000", [commandCheck("a")], undefined, 130_000],
    [
      "commands of 60 s and 1800 s give 2_000_000",
      [commandCheck("a"), commandOf("b", 1800)],
      undefined,
      2_000_000,
    ],
    [
      "only the included check of 1800 s counts, 1_870_000",
      [commandCheck("a"), commandCheck("b"), commandOf("c", 1800)],
      ["c"],
      1_870_000,
    ],
    ["a quiz check counts 3600 s, 3_670_000", [quizCheck("q")], undefined, 3_670_000],
    ["a hidden-task of 600 s gives 670_000", [hiddenTaskCheck("h", 1)], undefined, 670_000],
    [
      "an included id missing from the lesson counts 3600 s, 3_670_000",
      [commandCheck("a")],
      ["z"],
      3_670_000,
    ],
  ])("U-rd-1 %s", (_title, checks, included, expected) => {
    const run = runOf(checks, included);

    const budget = runDeadlineMs(run, MARGIN_MS);

    expect(budget).toBe(expected);
  });
});

describe("armRunDeadline", () => {
  it("U-rd-2 arms one timer at the budget and calls nothing before it fires", () => {
    const h = arm({ isProduction: true });

    expect(h.timers.pending()).toEqual([ONE_CHECK_BUDGET_MS]);
    expect(h.handle.aborts).toBe(0);
    expect(h.finish.calls).toBe(0);
    expect(h.end.value).toBe("pending");
  });

  it.each<[string, number[]]>([
    ["MAX in one segment", [MAX_TIMER_DELAY_MS]],
    ["MAX + 1 in segments MAX and 1", [MAX_TIMER_DELAY_MS, 1]],
    ["2 x MAX + 5 in segments MAX, MAX and 5", [MAX_TIMER_DELAY_MS, MAX_TIMER_DELAY_MS, 5]],
  ])("U-rd-3 waits a deadline of %s and aborts only after the last", async (_title, segments) => {
    const budget = segments.reduce((sum, segment) => sum + segment, 0);
    const h = arm({ settings: { marginPerCheckMs: budget - 60_000 } });
    const seen: number[][] = [];
    const abortsBeforeLast: number[] = [];

    for (const _segment of segments.slice(0, -1)) {
      seen.push(h.timers.pending());
      await fire(h);
      abortsBeforeLast.push(h.handle.aborts);
    }
    seen.push(h.timers.pending());
    h.timers.fireNext();

    expect(seen).toEqual(segments.map((segment) => [segment]));
    expect(abortsBeforeLast).toEqual(segments.slice(0, -1).map(() => 0));
    expect(h.handle.aborts).toBe(1);
  });

  it.each<[string, DriverOutcome, number[], RunDeadlineEnd | "pending"]>([
    ["finished clears the timer and ends run-finished", { kind: "finished" }, [], "run-finished"],
    ["left-to-deadline result-lost keeps the timer armed", LOST, [ONE_CHECK_BUDGET_MS], "pending"],
    ["stopped keeps the timer armed", { kind: "stopped" }, [ONE_CHECK_BUDGET_MS], "pending"],
    ["failed keeps the timer armed", { kind: "failed" }, [ONE_CHECK_BUDGET_MS], "pending"],
  ])("U-rd-4 a driver that ends before the fire: %s", async (_title, outcome, pending, end) => {
    const h = arm();

    h.handle.resolve(outcome);
    await flush();

    expect(h.timers.pending()).toEqual(pending);
    expect(h.end.value).toBe(end);
    expect(h.handle.aborts).toBe(0);
    expect(h.finish.calls).toBe(0);
  });

  it("U-rd-4b a driver finished in a later segment clears the live segment", async () => {
    const h = arm({ settings: { marginPerCheckMs: 2 * MAX_TIMER_DELAY_MS - 60_000 } });
    await fire(h);

    h.handle.resolve({ kind: "finished" });
    await flush();

    expect(h.timers.pending()).toEqual([]);
    expect(h.end.value).toBe("run-finished");
  });

  it("U-rd-5 aborts, records the wait, then calls the deadline once the driver ended", async () => {
    const h = arm({ script: [FINISHED] });
    await fire(h);
    const before = { aborts: h.handle.aborts, calls: h.finish.calls, pending: h.timers.pending() };

    h.handle.resolve({ kind: "stopped" });
    await flush();

    expect(before).toEqual({ aborts: 1, calls: 0, pending: [WAIT_RECORD_MS] });
    expect(h.finish.calls).toBe(1);
    expect(h.end.value).toBe("finished");
    expect(h.timers.pending()).toEqual([]);
  });

  it("U-rd-6 a driver that finished after the fire ends run-finished with no deadline call", async () => {
    const h = arm({ script: [] });
    await fire(h);

    h.handle.resolve({ kind: "finished" });
    await flush();

    expect(h.finish.calls).toBe(0);
    expect(h.end.value).toBe("run-finished");
    expect(h.timers.pending()).toEqual([]);
  });

  it.each<[string, DeadlineOutcome, RunDeadlineEnd, string[]]>([
    ["finished ends finished and keeps the entry", FINISHED, "finished", []],
    ["already-finished ends already-finished", ALREADY_FINISHED, "already-finished", []],
    ["attempt-gone drops the entry", GONE, "attempt-gone", ["dropped"]],
    ["no-included-checks drops the entry", NO_INCLUDED, "attempt-unfinishable", ["dropped"]],
    ["unknown-stored-kind drops the entry", UNKNOWN_KIND, "attempt-unfinishable", ["dropped"]],
  ])("U-rd-7 a first answer %s, with no retry", async (_title, answer, end, events) => {
    const h = arm({ script: [answer] });

    await fireAndStop(h);

    expect(h.end.value).toBe(end);
    expect(h.finish.calls).toBe(1);
    expect(h.timers.pending()).toEqual([]);
    expect(eventTypes(h.events)).toEqual(events);
    expect(h.registry.startedChecks(ATTEMPT_ID)).toEqual(events.length === 0 ? new Set() : null);
    expect(h.collected.records).toEqual([]);
  });

  it.each<[string, DeadlineOutcome, RunDeadlineEnd, string[]]>([
    ["finished ends finished", FINISHED, "finished", []],
    ["already-finished ends already-finished", ALREADY_FINISHED, "already-finished", []],
    ["gone ends attempt-gone and drops the entry", GONE, "attempt-gone", ["dropped"]],
    ["unfinishable ends so and drops the entry", NO_INCLUDED, "attempt-unfinishable", ["dropped"]],
  ])("U-rd-8 a failed try is retried 30 s later, then %s", async (_t, answer, end, events) => {
    const h = arm({ script: [FAILED_TRY, answer] });
    await fireAndStop(h);

    await h.drive();

    expect(h.snapshots).toEqual([[RETRY_MS]]);
    expect(h.finish.calls).toBe(2);
    expect(h.end.value).toBe(end);
    expect(eventTypes(h.events)).toEqual(events);
    expect(h.collected.records).toEqual([]);
    expect(h.timers.pending()).toEqual([]);
  });

  it.each<[string, HarnessOptions, number]>([
    ["3 failed tries", {}, 3],
    ["its only try failed", { settings: { tries: 1 } }, 1],
    ["20 failed tries under the production settings", { isProduction: true }, 20],
  ])("U-rd-8 gives up after %s, 30 s apart, and drops the entry", async (_t, options, tries) => {
    const h = arm({ ...options, script: Array.from({ length: tries }, () => FAILED_TRY) });
    await fireAndStop(h);

    await h.drive();

    expect(h.snapshots).toEqual(Array.from({ length: tries - 1 }, () => [RETRY_MS]));
    expect(h.finish.calls).toBe(tries);
    expect(h.end.value).toBe("given-up");
    expect(eventTypes(h.events)).toEqual(["dropped"]);
    expect(h.collected.records).toEqual([GIVEN_UP_RECORD]);
    expect(h.timers.pending()).toEqual([]);
  });

  it.each<[string, HarnessOptions]>([
    ["a rejected try", { script: ["reject"] }],
    [
      "a sink that throws on the given-up record",
      { script: [FAILED_TRY], settings: { tries: 1 }, throwOn: "deadline-given-up" },
    ],
  ])(
    "U-rd-9 %s ends crashed with the entry dropped and nothing logged",
    async (_title, options) => {
      const h = arm(options);

      await fireAndStop(h);

      expect(h.end.value).toBe("crashed");
      expect(h.timers.pending()).toEqual([]);
      expect(eventTypes(h.events)).toEqual(["dropped"]);
      expect(h.registry.startedChecks(ATTEMPT_ID)).toBeNull();
      expect(h.collected.records).toEqual([]);
    },
  );

  it("U-rd-10 production timers fire, clear and do not keep the process alive", async () => {
    const { timers } = RUN_DEADLINE_SETTINGS;
    let firstCalls = 0;
    let secondCalls = 0;

    const first = timers.set(() => {
      firstCalls += 1;
    }, 5);
    const second = timers.set(() => {
      secondCalls += 1;
    }, 5);
    timers.clear(second);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(0);
    expect(isTimeout(first)).toBe(true);
    expect(isTimeout(first) && first.hasRef()).toBe(false);
  });

  it.each<[string, CheckRunLogEvent | undefined, object[]]>([
    ["records it when the sink accepts", undefined, [WAITING_RECORD]],
    ["swallows a sink that throws on it", "deadline-waiting", []],
  ])(
    "U-rd-11 a driver that has not ended after the stop %s, once",
    async (_title, throwOn, records) => {
      const h = arm({ script: [FINISHED], throwOn });
      await fire(h);

      expect(() => h.timers.fireNext()).not.toThrow();
      await flush();
      const afterRecord = {
        pending: h.timers.pending(),
        calls: h.finish.calls,
        records: [...h.collected.records],
      };
      h.handle.resolve({ kind: "stopped" });
      await flush();

      expect(afterRecord).toEqual({ pending: [], calls: 0, records });
      expect(h.finish.calls).toBe(1);
      expect(h.end.value).toBe("finished");
      expect(h.timers.pending()).toEqual([]);
      expect(h.collected.records).toEqual(records);
    },
  );

  it("U-rd-12 a try that has not answered is recorded once and still waited for", async () => {
    const h = arm({ script: ["hold"] });
    await fireAndStop(h);
    const whileHeld = { calls: h.finish.calls, pending: h.timers.pending() };

    await fire(h);
    const afterRecord = {
      records: [...h.collected.records],
      pending: h.timers.pending(),
      end: h.end.value,
    };
    h.finish.release(FINISHED);
    await flush();

    expect(whileHeld).toEqual({ calls: 1, pending: [WAIT_RECORD_MS] });
    expect(afterRecord).toEqual({ records: [WAITING_RECORD], pending: [], end: "pending" });
    expect(h.end.value).toBe("finished");
    expect(h.timers.pending()).toEqual([]);
    expect(h.collected.records).toEqual([WAITING_RECORD]);
  });
});
