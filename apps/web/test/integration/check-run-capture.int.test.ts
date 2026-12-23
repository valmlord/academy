import type { Database } from "@academy/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isAccountDeletionStarted,
  recordAccountDeletionStart,
} from "@/lib/account/deletion-record";
import { type DriverOutcome, launchCheckRun, type RunHandle } from "@/lib/check-run/driver";
import type { CheckRunLog, CheckRunLogRecord } from "@/lib/check-run/log";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import { RUN_DEADLINE_SETTINGS } from "@/lib/check-run/run-deadline";
import { startCheckRun } from "@/lib/check-run/start";
import { captureAfterRun } from "@/lib/check-run/transcript-capture";
import type {
  CaptureAnswer,
  CaptureRequest,
  TranscriptCapturePort,
} from "@/lib/workspace/transcript-client";
import { collectingLog, expectNoSecretInLog, STDOUT_MARKER } from "@/test/log-absence";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import { manualTimers } from "@/test/run-deadline-timers";
import { collectEvents } from "./check-run-helpers";
import {
  closeLoopbackServices,
  commitAnswerLostOnce,
  loopbackService,
  type ScriptedCapture,
  type Step,
  scriptedCapture,
  scriptedPort,
  settleWithin,
  startDepsFor,
} from "./check-run-port";
import { type TestDatabase, testDatabase } from "./db";
import {
  COURSE_ID,
  insertAttempt,
  type SeededLesson,
  seedProgress,
  seedUser,
} from "./progress-seed";

// The marker throws outside Next's server layers; I-cap-9 drives the real client.
vi.mock("server-only", () => ({}));

const { createTranscriptCaptureClient } = await import("@/lib/workspace/transcript-client");

// I-cap: the transcript capture after a run's end, against a migrated database, one fresh database
// per test: a real start, then the real driver on a scripted check port and a run deadline whose
// timers fire only when the test says; I-cap-7 calls captureAfterRun itself. `captured` never
// rejects, so a capture port called too often would not fail a test by itself: every test also
// asserts the number of calls.

// Uuid-like and found in no course, lesson or check id, so the absence check can look for it.
const USER_ID = "2f7b9c4d-1e6a-4b83-9d05-c8a3f1e7b642";
const OTHER_USER_ID = "8c3e5a71-4d2f-4906-b1e8-7f9a0c6d3b25";
const LESSON_ID = lessonWith([]).id;
const KEY: SeededLesson = { userId: USER_ID, courseId: COURSE_ID, lessonId: LESSON_ID };
const OTHER_LESSON: SeededLesson = { ...KEY, lessonId: "other-lesson" };
const OTHER_COURSE: SeededLesson = { ...KEY, courseId: "other-course" };
const OTHER_USER: SeededLesson = { ...KEY, userId: OTHER_USER_ID };
const IDS = { courseId: COURSE_ID, lessonId: LESSON_ID };
const EPOCH = new Date("1970-01-01T00:00:00Z");
// No path web could have built from the run's ids.
const STORED_PATH = "store-x/kept-y";
const STORED: CaptureAnswer = { kind: "answered", transcriptPath: STORED_PATH };
// The canary of expectLogged's absence check: the bearer secret of I-cap-9 and the text of the lost
// commit answer in I-cap-5. I-cap-8 puts it into a rejection too, but compares every record
// instead.
const SECRET = "canary-capture-wire-secret".padEnd(40, "x");
const WAIT_MS = 5_000;
const RETRY_MS = RUN_DEADLINE_SETTINGS.retryIntervalMs;

const FINISHED: DriverOutcome = { kind: "finished" };
const NEVER: Promise<void> = new Promise(() => undefined);

function exitStep(exitCode: number, gate?: Promise<void>): Step {
  const end = { end: "exit", exitCode, stdout: STDOUT_MARKER } as const;
  return { started: true, gate, answer: { kind: "end", end, hasStarted: true } };
}
const PASS = exitStep(0);
const HELD = exitStep(0, NEVER);

let database: TestDatabase | undefined;
// Every handle launch() returned, in launch order; afterEach empties it.
const launched: RunHandle[] = [];

afterEach(async () => {
  // Taken out first, so the next test starts with an empty list even when this one throws.
  let unsettled = 0;
  for (const handle of launched.splice(0)) {
    handle.abort();
    if ((await settleWithin(handle.done, WAIT_MS)) === "timed-out") unsettled += 1;
  }
  const db = database;
  database = undefined;
  try {
    await closeLoopbackServices();
  } finally {
    await db?.drop();
  }
  if (unsettled > 0) throw new Error(`${unsettled} runs did not settle within ${WAIT_MS} ms`);
});

async function fresh(): Promise<TestDatabase> {
  const db = await testDatabase();
  database = db;
  await seedUser(db.db, USER_ID);
  return db;
}

/** A started run of the lesson's one command check. */
async function startRun(db: TestDatabase, sink?: CheckRunLog) {
  const collected = collectingLog();
  const log = sink ?? collected.log;
  const registry = new CheckRunRegistry(log);
  const deps = startDepsFor(registry, log);
  const target = { userId: USER_ID, courseId: COURSE_ID, lesson: lessonWith([commandCheck("a")]) };
  const outcome = await startCheckRun(db.db, target, deps);
  if (outcome.kind !== "started") throw new Error(`the run did not start: ${outcome.kind}`);
  const { run } = outcome;
  return { db, target, run, deps, registry, collected, timers: manualTimers() };
}

type Started = Awaited<ReturnType<typeof startRun>>;

interface LaunchOptions {
  step?: Step;
  launchDb?: Database;
}

/** Launches the run and resolves once the scripted service reported its check started. */
async function launch(
  s: Started,
  capturePort: TranscriptCapturePort,
  { step = PASS, launchDb = s.db.db }: LaunchOptions = {},
): Promise<RunHandle> {
  const port = scriptedPort(s.db, { a: step });
  const settings = { ...RUN_DEADLINE_SETTINGS, timers: s.timers };
  const handle = launchCheckRun(launchDb, s.run, s.deps, port, capturePort, settings);
  launched.push(handle);
  expect(await settleWithin(port.started("a"), WAIT_MS)).not.toBe("timed-out");
  return handle;
}

async function expectCaptured(handle: RunHandle): Promise<void> {
  expect(await settleWithin(handle.captured, WAIT_MS)).toBeUndefined();
}

/** One answer, given after `work`: what happens while the service captures. */
function captureDuring(work: () => Promise<void>, answer: CaptureAnswer): ScriptedCapture {
  const { requests, capture } = scriptedCapture([answer]);
  return {
    requests,
    capture: async (request) => {
      const answered = await capture(request);
      await work();
      return answered;
    },
  };
}

function requestOf(s: Started, since: Date): CaptureRequest {
  return { key: { userId: USER_ID, ...IDS }, attemptId: s.run.attemptId, since };
}

/** Every attempt's stored path by attempt id. */
async function paths(db: TestDatabase): Promise<Record<string, unknown>> {
  const rows = await db.rows("SELECT id, transcript_path FROM attempts");
  return Object.fromEntries(rows.map((row) => [String(row.id), row.transcript_path]));
}

function expectLogged(s: Started, records: unknown[], since: Date = EPOCH): void {
  expect(s.collected.records).toEqual(records);
  expectNoSecretInLog(s.collected.lines, [
    USER_ID,
    OTHER_USER_ID,
    s.run.attemptId,
    STORED_PATH,
    since.toISOString(),
    SECRET,
  ]);
}

interface EarlierAttempt {
  key: SeededLesson;
  status: "passed" | "error";
  startedAt: Date;
}

/** The attempts in the given order, each lesson with its progress row; returns the attempt ids. */
async function seedEarlier(db: TestDatabase, earlier: EarlierAttempt[]): Promise<string[]> {
  for (const key of new Set(earlier.map((attempt) => attempt.key))) await seedProgress(db.db, key);
  const ids: string[] = [];
  for (const { key, status, startedAt } of earlier) {
    const included = [{ checkId: "a", checkKind: "command" as const }];
    ids.push(await insertAttempt(db.db, key, { status, startedAt, included }));
  }
  return ids;
}

const EARLY = new Date("2026-12-14T08:00:00.250Z");
const LATE = new Date("2026-12-14T09:00:00.750Z");

describe("the transcript capture of a run its driver finished", () => {
  it("I-cap-1 stores the service's path as it is, on the run's own attempt only", async () => {
    const db = await fresh();
    const others = await seedEarlier(db, [
      { key: OTHER_LESSON, status: "passed", startedAt: EARLY },
      { key: OTHER_USER, status: "passed", startedAt: LATE },
    ]);
    const s = await startRun(db);
    const port = scriptedCapture([STORED]);

    await expectCaptured(await launch(s, port));

    expect(port.requests).toEqual([requestOf(s, EPOCH)]);
    expect(await paths(db)).toEqual({
      ...Object.fromEntries(others.map((id) => [id, null])),
      [s.run.attemptId]: STORED_PATH,
    });
    expectLogged(s, []);
  });

  const earlier = (key: SeededLesson): EarlierAttempt[] => [
    { key, status: "passed", startedAt: EARLY },
  ];
  it.each([
    { since: EPOCH, name: "the epoch", given: "no earlier attempt", attempts: [] },
    {
      since: LATE,
      name: "the later start",
      given: "two earlier attempts, the later one an error",
      attempts: [{ key: KEY, status: "error" as const, startedAt: LATE }, ...earlier(KEY)],
    },
    ...[
      { given: "an attempt of another lesson only", attempts: earlier(OTHER_LESSON) },
      { given: "an attempt of another course only", attempts: earlier(OTHER_COURSE) },
      { given: "an attempt of another user only", attempts: earlier(OTHER_USER) },
    ].map((row) => ({ since: EPOCH, name: "the epoch", ...row })),
  ])("I-cap-2 sends $name as since for $given", async ({ since, attempts }) => {
    const db = await fresh();
    await seedEarlier(db, attempts);
    const s = await startRun(db);
    const port = scriptedCapture();

    await expectCaptured(await launch(s, port));

    expect(port.requests).toEqual([requestOf(s, since)]);
    expectLogged(s, [], since);
  });

  it("I-cap-3 asks for the capture only after the attempt's finish is committed", async () => {
    const s = await startRun(await fresh());
    let seen: unknown;
    const port = captureDuring(async () => {
      // Its own statement, outside the finish's transaction: it sees only what is committed.
      seen = await s.db.rows("SELECT status, finished_at IS NOT NULL AS is_finished FROM attempts");
    }, STORED);

    await expectCaptured(await launch(s, port));

    expect(port.requests).toHaveLength(1);
    expect(seen).toEqual([{ status: "passed", is_finished: true }]);
    expectLogged(s, []);
  });

  it("I-cap-4 a capture without an answer holds back neither the end event, nor done, nor the deadline's timer, nor the next start", async () => {
    const s = await startRun(await fresh());
    const events = collectEvents(s.registry, s.run.attemptId);
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const port = captureDuring(() => released, STORED);
    try {
      // Exit 1, so the lesson's next run has a check to include.
      const handle = await launch(s, port, { step: exitStep(1) });

      const outcome = await settleWithin(handle.done, WAIT_MS);
      const whileHeld = { events: events.map((event) => event.type), timers: s.timers.pending() };
      const next = await startCheckRun(s.db.db, s.target, s.deps);
      const requestsWhileHeld = [...port.requests];
      release();
      await expectCaptured(handle);

      expect(outcome).toEqual(FINISHED);
      expect(whileHeld).toEqual({ events: ["running", "result", "end"], timers: [] });
      expect(next.kind).toBe("started");
      expect(requestsWhileHeld).toEqual([requestOf(s, EPOCH)]);
      expect(port.requests).toHaveLength(1);
      expect((await paths(s.db))[s.run.attemptId]).toBe(STORED_PATH);
      expectLogged(s, []);
    } finally {
      release();
    }
  });
});

describe("the transcript capture of a run its deadline finished", () => {
  it("I-cap-5 stores the path after the deadline's own finish", async () => {
    const s = await startRun(await fresh());
    const port = scriptedCapture([STORED]);
    const handle = await launch(s, port, { step: HELD });

    s.timers.fireNext();
    await expectCaptured(handle);

    expect(port.requests).toEqual([requestOf(s, EPOCH)]);
    expect(await paths(s.db)).toEqual({ [s.run.attemptId]: STORED_PATH });
    expectLogged(s, []);
  });

  it("I-cap-5 stores the path once when a deadline retry finds the attempt already finished", async () => {
    const s = await startRun(await fresh());
    const port = scriptedCapture([STORED]);
    const launchDb = commitAnswerLostOnce(s.db.db, SECRET);
    const handle = await launch(s, port, { step: HELD, launchDb });

    s.timers.fireNext();
    const pendingAfterLoss = await s.timers.pendingWithin([RETRY_MS], WAIT_MS);
    const requestsAfterLoss = port.requests.length;
    s.timers.fireNext();
    await expectCaptured(handle);

    expect(pendingAfterLoss).toEqual([RETRY_MS]);
    expect(requestsAfterLoss).toBe(0);
    expect(port.requests).toEqual([requestOf(s, EPOCH)]);
    expect(await paths(s.db)).toEqual({ [s.run.attemptId]: STORED_PATH });
    const failure = { failure: "connection-failure", constraint: "none" };
    expectLogged(s, [{ event: "deadline-failed", ...IDS, ...failure }]);
  });
});

describe("a transcript capture whose path is not stored", () => {
  it("I-cap-6 leaves the path NULL and logs one record when the database refuses the path", async () => {
    const s = await startRun(await fresh());
    const port = scriptedCapture([{ kind: "answered", transcriptPath: "../x" }]);

    await expectCaptured(await launch(s, port));

    expect(port.requests).toHaveLength(1);
    expect(await paths(s.db)).toEqual({ [s.run.attemptId]: null });
    expectLogged(s, [
      { event: "capture-store-failed", ...IDS, failure: "check-violation", constraint: "other" },
    ]);
    expect(s.collected.lines).toEqual([
      `web: check run capture-store-failed course=${COURSE_ID} lesson=${LESSON_ID} failure=check-violation constraint=other`,
    ]);
  });

  it.each([
    {
      cause: "the attempt was deleted during the capture",
      statement: "DELETE FROM attempts",
      captured: {},
      left: [],
    },
    {
      cause: "the attempt is not the captured user's",
      statement: "SELECT 1",
      captured: { userId: OTHER_USER_ID },
      left: [null],
    },
  ])("I-cap-7 stores and logs nothing when $cause", async ({ statement, captured, left }) => {
    const s = await startRun(await fresh());
    const port = captureDuring(async () => {
      await s.db.rows(statement);
    }, STORED);

    await captureAfterRun(s.db.db, { ...s.run, ...captured }, s.deps.log, port, "finished", (id) =>
      isAccountDeletionStarted(s.db.db, id),
    );

    expect(port.requests).toHaveLength(1);
    expect(Object.values(await paths(s.db))).toEqual(left);
    expectLogged(s, []);
  });

  const broken = () => Promise.reject(new Error(`the port broke on ${SECRET}`));
  it.each([
    { cause: "the port rejects", makePort: () => captureDuring(broken, STORED), refused: [] },
    {
      cause: "the log sink throws on the record of a refused capture",
      makePort: () => scriptedCapture([{ kind: "refused", httpStatus: 400 }]),
      refused: [{ event: "capture-refused", ...IDS, httpStatus: 400 }],
    },
    {
      cause: "the log sink throws on the record of a path the database refused",
      makePort: () => scriptedCapture([{ kind: "answered", transcriptPath: "../x" }]),
      refused: [
        {
          event: "capture-store-failed",
          ...IDS,
          failure: "check-violation",
          constraint: "other",
        },
      ],
    },
  ])("I-cap-8 settles captured with no path and no further record when $cause", async (row) => {
    const refused: CheckRunLogRecord[] = [];
    const s = await startRun(await fresh(), (record) => {
      refused.push(record);
      throw new Error("the sink is down");
    });
    const port = row.makePort();

    await expectCaptured(await launch(s, port));

    expect(refused).toEqual(row.refused);
    expect(port.requests).toHaveLength(1);
    expect(await paths(s.db)).toEqual({ [s.run.attemptId]: null });
  });

  it("I-cap-10 sends no capture for a finished run while the user's account deletion record exists", async () => {
    const s = await startRun(await fresh());
    await recordAccountDeletionStart(s.db.db, USER_ID);
    const port = scriptedCapture([STORED]);

    await expectCaptured(await launch(s, port));

    expect(port.requests).toEqual([]);
    expect(await paths(s.db)).toEqual({ [s.run.attemptId]: null });
    expectLogged(s, [{ event: "capture-skipped-deletion", ...IDS }]);
  });
});

describe("the transcript capture over the service wire", () => {
  it("I-cap-9 stores the path of the second answer after a 503, with the real client", async () => {
    const s = await startRun(await fresh());
    let answerCount = 0;
    const service = await loopbackService((_url, response) => {
      answerCount += 1;
      const isFirst = answerCount === 1;
      response.writeHead(isFirst ? 503 : 200, { "content-type": "application/json" });
      response.end(
        JSON.stringify(
          isFirst
            ? { error: { code: "docker-unavailable", message: "no Docker" } }
            : { outcome: "captured", transcriptPath: STORED_PATH },
        ),
      );
    });
    const client = createTranscriptCaptureClient({
      config: () => ({ kind: "configured", baseUrl: service.baseUrl, secret: SECRET }),
    });

    await expectCaptured(await launch(s, client));

    const exchange = {
      method: "POST",
      url: `/v1/users/${USER_ID}/courses/${COURSE_ID}/lessons/${LESSON_ID}/workspace/transcripts/${s.run.attemptId}?since=1970-01-01T00%3A00%3A00.000Z`,
      authorization: `Bearer ${SECRET}`,
      body: "",
    };
    expect(service.exchanges).toEqual([exchange, exchange]);
    expect(await paths(s.db)).toEqual({ [s.run.attemptId]: STORED_PATH });
    expectLogged(s, []);
  });
});
