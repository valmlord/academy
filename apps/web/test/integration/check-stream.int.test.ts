import { getEventListeners } from "node:events";
import type { Lesson } from "@academy/lesson-schema/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finishCheckRun } from "@/lib/check-run/finish";
import { createCheckReads } from "@/lib/check-run/reads";
import { CheckRunRegistry } from "@/lib/check-run/registry";
import { type CheckEnd, commitCheckResult } from "@/lib/check-run/result";
import { type CheckRun, startCheckRun } from "@/lib/check-run/start";
import {
  type CheckStreamDeps,
  OpenStreamCounter,
  STREAM_KEEPALIVE_MS,
} from "@/lib/check-run/stream";
import { readAttempt } from "@/lib/progress/check-state";
import type { SessionData } from "@/lib/session-reader";
import { MaintenanceMarkers } from "@/lib/workspace/maintenance";
import {
  type CollectingLog,
  collectingLog,
  expectNoSecretInLog,
  STDOUT_MARKER,
} from "@/test/log-absence";
import {
  CountingRegistry,
  cancelOpenedStreams,
  countingRead,
  type FrameReader,
  failingRead,
  gatedRead,
  LESSON,
  lookupTarget,
  named,
  type OpenedStream,
  OTHER_LESSON,
  openStream,
  watchIntervals,
  wireResult,
} from "./check-stream-helpers";
import { type TestDatabase, testDatabase } from "./db";
import { COURSE_ID, seedUser } from "./progress-seed";

// S: the check stream against a migrated database, one fresh database per test, with runs driven by
// the real writers on the registry the stream subscribes to. Every stream runs at a bound of one open
// stream per user, so a slot that an exit fails to free turns a later open of the same user into 429.

let database: TestDatabase | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  await cancelOpenedStreams();
  await database?.drop();
  database = undefined;
});

const USER_A = "e7c9a1b3-5d2f-4e8a-b6c0-9f1d3b5e7a29";
const USER_B = "b4d6f8a0-2e1c-4b3d-9f5e-7a9c1e3b5d60";
const UNKNOWN_ATTEMPT_ID = "c5e7a9b1-3d2f-4a6c-8e0b-4f6a8c0e2d71";
const PASSED: CheckEnd = { end: "exit", exitCode: 0, stdout: STDOUT_MARKER };
const FAILED_ON_TWO_LINES: CheckEnd = { end: "exit", exitCode: 1, stdout: `one\n${STDOUT_MARKER}` };
const STREAM_FAILED = "web: check stream failed failure=connection-failure constraint=none";

function sessionOf(userId: string): () => Promise<SessionData> {
  return async () => ({
    user: { id: userId, email: `${userId}@example.com`, name: "Learner" },
    session: { expiresAt: new Date("2026-12-31T00:00:00Z") },
  });
}

// Holds the ids in its message and in its cause's detail, as a database error can.
function databaseDown(attemptId: string): Error {
  return new Error(`read of ${attemptId} for ${USER_A} failed`, {
    cause: { code: "08006", detail: `Key (id)=(${attemptId})` },
  });
}

function bodyOf(opened: OpenedStream): FrameReader {
  if (opened.frames === null) throw new Error(`expected 200, got ${opened.response.status}`);
  return opened.frames;
}

interface Harness {
  db: TestDatabase;
  registry: CountingRegistry;
  collected: CollectingLog;
  /** The stream's log lines. */
  lines: string[];
  deps(overrides?: Partial<CheckStreamDeps>): CheckStreamDeps;
  start(userId?: string, lesson?: Lesson, on?: CheckRunRegistry): Promise<CheckRun>;
  /** The commit's outcome kind. */
  commit(run: CheckRun, checkId: string, end: CheckEnd): Promise<string>;
  /** Starts the check's grader and commits its end, with no wait between the two. */
  drive(run: CheckRun, checkId: string, end: CheckEnd): Promise<string>;
  finish(run: CheckRun): Promise<string>;
  secrets(...runs: CheckRun[]): string[];
}

async function harness(): Promise<Harness> {
  const db = await testDatabase();
  database = db;
  await seedUser(db.db, USER_A);
  await seedUser(db.db, USER_B);
  const collected = collectingLog();
  const registry = new CountingRegistry(collected.log);
  const counter = new OpenStreamCounter();
  const lines: string[] = [];
  const writerDeps = { registry, log: collected.log };
  return {
    db,
    registry,
    collected,
    lines,
    deps: (overrides = {}) => ({
      readSession: sessionOf(USER_A),
      lookupTarget,
      readAttempt: (target) => readAttempt(db.db, target, { live: registry }),
      registry,
      counter,
      maxStreamsPerUser: 1,
      log: (line) => lines.push(line),
      keepaliveMs: STREAM_KEEPALIVE_MS,
      ...overrides,
    }),
    async start(userId = USER_A, lesson = LESSON, on = registry) {
      const target = { userId, courseId: COURSE_ID, lesson };
      const outcome = await startCheckRun(db.db, target, {
        registry: on,
        log: collected.log,
        maintenance: new MaintenanceMarkers(),
      });
      if (outcome.kind !== "started") throw new Error(`the run did not start: ${outcome.kind}`);
      return outcome.run;
    },
    async commit(run, checkId, end) {
      return (await commitCheckResult(db.db, run, checkId, end, writerDeps)).kind;
    },
    async drive(run, checkId, end) {
      registry.checkStarted(run.attemptId, checkId, new Date());
      return (await commitCheckResult(db.db, run, checkId, end, writerDeps)).kind;
    },
    async finish(run) {
      return (await finishCheckRun(db.db, run, writerDeps)).kind;
    },
    secrets: (...runs) => [USER_A, USER_B, STDOUT_MARKER, ...runs.map((run) => run.attemptId)],
  };
}

describe("serveCheckStream", () => {
  it("S1 streams queued, running, result and end in order, closes the body after end and frees its slot", async () => {
    const h = await harness();
    const run = await h.start();
    const keepalives = watchIntervals(STREAM_KEEPALIVE_MS);
    const opened = await openStream(h.deps(), run.attemptId);
    const stream = bodyOf(opened);

    const events = await stream.nextEvents(2);
    h.registry.checkStarted(run.attemptId, "a", new Date());
    events.push(...(await stream.nextEvents(1)));
    await h.commit(run, "a", PASSED);
    events.push(...(await stream.nextEvents(1)));
    h.registry.checkStarted(run.attemptId, "b", new Date());
    events.push(...(await stream.nextEvents(1)));
    await h.commit(run, "b", FAILED_ON_TWO_LINES);
    events.push(...(await stream.nextEvents(1)));
    await h.finish(run);
    events.push(...(await stream.nextEvents(1)));
    const rest = await stream.untilClosed();
    const liveAfterEnd = h.registry.live;
    const keepalivesSet = keepalives.set();
    const keepalivesLeft = keepalives.uncleared();
    const abortListenersLeft = getEventListeners(opened.signal, "abort").length;
    const second = await openStream(h.deps(), run.attemptId);
    const secondEvents = await bodyOf(second).untilClosed();

    const stored = await readAttempt(h.db.db, {
      userId: USER_A,
      courseId: COURSE_ID,
      lesson: LESSON,
      attemptId: run.attemptId,
    });
    // no-transform keeps Next's response compression from holding every frame until the body ends.
    expect(opened.response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(opened.response.headers.get("cache-control")).toBe("no-cache, no-transform");
    expect(events.map((event) => event.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(events.map(named)).toEqual([
      "queued a",
      "queued b",
      "running a",
      "result a",
      "running b",
      "result b",
      "end",
    ]);
    expect(events[3]?.data.result).toEqual(wireResult(stored, "a"));
    expect(events[5]?.data.result).toEqual(wireResult(stored, "b"));
    expect(events[6]?.data).toEqual({
      type: "end",
      status: stored?.status,
      finishedAt: stored?.finishedAt?.toISOString(),
    });
    expect(events[5]?.lines).toHaveLength(2);
    expect(rest).toEqual([]);
    expect(liveAfterEnd).toBe(0);
    expect(keepalivesSet).toBe(1);
    expect(keepalivesLeft).toBe(0);
    expect(abortListenersLeft).toBe(0);
    expect(second.response.status).toBe(200);
    expect(secondEvents.map(named).at(-1)).toBe("end");
  });

  it("S2 answers every not-owned or unknown target alike, frees the slot, and refuses over the bound", async () => {
    const h = await harness();
    const foreign = await h.start(USER_B);
    const otherLesson = await h.start(USER_A, OTHER_LESSON);
    const own = await h.start(USER_A);
    const aborted = new AbortController();
    aborted.abort();
    const requests = [
      () => openStream(h.deps(), foreign.attemptId),
      () => openStream(h.deps(), UNKNOWN_ATTEMPT_ID),
      () => openStream(h.deps(), otherLesson.attemptId),
      () => openStream(h.deps(), own.attemptId, { lessonId: "unknown-lesson" }),
      () => openStream(h.deps(), own.attemptId, { controller: aborted }),
    ];

    const answers = [];
    for (const request of requests) {
      const { response, frames } = await request();
      const status = response.status;
      // A 200's body is locked by its frame reader, so only an answer with no frames is read.
      const body = frames === null ? await response.text() : "<stream>";
      answers.push({ status, headers: [...response.headers], body, live: h.registry.live });
    }
    const owned = await openStream(h.deps(), own.attemptId);
    const refused = await openStream(h.deps(), own.attemptId);

    for (const answer of answers) {
      expect(answer).toEqual({ status: 404, headers: answers[0]?.headers, body: "", live: 0 });
    }
    expect(owned.response.status).toBe(200);
    expect(refused.response.status).toBe(429);
    expect(await refused.response.text()).toBe("");
    expect(h.lines).toEqual(["web: check stream refused: open stream bound reached"]);
    expectNoSecretInLog(h.lines, h.secrets(foreign, otherLesson, own));
  });

  it("S3 a change between the subscription and the read reaches the stream after the first state", async () => {
    const h = await harness();
    const run = await h.start();
    const real = h.deps().readAttempt;
    let calls = 0;
    const readThenStart: CheckStreamDeps["readAttempt"] = async (target) => {
      calls += 1;
      const view = await real(target);
      if (calls === 1) h.registry.checkStarted(run.attemptId, "a", new Date());
      return view;
    };

    const stream = bodyOf(await openStream(h.deps({ readAttempt: readThenStart }), run.attemptId));
    const events = await stream.nextEvents(3);

    expect(events.map(named)).toEqual(["queued a", "queued b", "running a"]);
  });

  it.each(["abort", "cancel"] as const)(
    "S4 a browser that disconnects mid-run (%s) stops being read, frees its slot and reads the final result later",
    async (disconnect) => {
      const h = await harness();
      const run = await h.start();
      const counted = countingRead(h.deps().readAttempt);
      const keepalives = watchIntervals(50);
      const opened = await openStream(
        h.deps({ readAttempt: counted.read, keepaliveMs: 50 }),
        run.attemptId,
      );
      const stream = bodyOf(opened);
      await stream.nextEvents(2);
      const keepalive = await stream.nextRawFrame();

      if (disconnect === "abort") opened.abort();
      else await stream.cancel();
      const liveAtDisconnect = h.registry.live;
      const keepalivesSet = keepalives.set();
      const keepalivesLeft = keepalives.uncleared();
      const abortListenersLeft = getEventListeners(opened.signal, "abort").length;
      const readsAtDisconnect = counted.calls();
      const outcomes = [await h.drive(run, "a", PASSED), await h.drive(run, "b", PASSED)];
      outcomes.push(await h.finish(run));
      const reads = createCheckReads({
        lookupTarget,
        readState: () => Promise.reject(new Error("not read here")),
        readAttempt: h.deps().readAttempt,
        readHistory: () => Promise.reject(new Error("not read here")),
        log: (line) => h.lines.push(line),
      });
      const read = await reads.readAttempt(sessionOf(USER_A), COURSE_ID, LESSON.id, run.attemptId);
      const again = await openStream(h.deps(), run.attemptId);
      const againEvents = await bodyOf(again).untilClosed();

      expect(keepalive).toBe(":");
      expect(liveAtDisconnect).toBe(0);
      expect(keepalivesSet).toBe(1);
      expect(keepalivesLeft).toBe(0);
      expect(abortListenersLeft).toBe(0);
      expect(counted.calls()).toBe(readsAtDisconnect);
      expect(outcomes).toEqual(["committed", "committed", "finished"]);
      if (read.kind !== "attempt") throw new Error(`expected the attempt, got ${read.kind}`);
      expect(read.attempt.status).toBe("passed");
      expect(read.attempt.checks.map((check) => check.state)).toEqual(["done", "done"]);
      expect(again.response.status).toBe(200);
      expect(againEvents.map(named)).toEqual(["result a", "result b", "end"]);
      expect(h.collected.records).toEqual([]);
    },
  );

  it("S7 a not-live running attempt sends its state, closes without end and frees its slot", async () => {
    const h = await harness();
    // Stands for a process that restarted: the stream's registry never saw the run.
    const elsewhere = new CheckRunRegistry(h.collected.log);
    const run = await h.start(USER_A, LESSON, elsewhere);
    const counted = countingRead(h.deps().readAttempt);

    const first = await openStream(h.deps({ readAttempt: counted.read }), run.attemptId);
    const events = await bodyOf(first).untilClosed();
    const liveAfterClose = h.registry.live;
    const readsAfterClose = counted.calls();
    const second = await openStream(h.deps(), run.attemptId);
    const secondEvents = await bodyOf(second).untilClosed();

    expect(first.response.status).toBe(200);
    expect(events.map(named)).toEqual(["queued a", "queued b"]);
    expect(liveAfterClose).toBe(0);
    expect(readsAfterClose).toBe(1);
    expect(second.response.status).toBe(200);
    expect(secondEvents.map(named)).toEqual(["queued a", "queued b"]);
  });

  const reject = (attemptId: string): Promise<never> => Promise.reject(databaseDown(attemptId));
  const failingSteps: {
    status: number;
    step: string;
    fails: (attemptId: string) => Partial<CheckStreamDeps>;
  }[] = [
    { status: 401, step: "the session", fails: () => ({ readSession: async () => null }) },
    { status: 503, step: "the session read", fails: (id) => ({ readSession: () => reject(id) }) },
    { status: 503, step: "the lesson lookup", fails: (id) => ({ lookupTarget: () => reject(id) }) },
    { status: 503, step: "the first read", fails: (id) => ({ readAttempt: () => reject(id) }) },
  ];
  it.each(failingSteps)(
    "S8 answers $status before streaming and holds nothing when $step fails",
    async ({ status, fails }) => {
      const h = await harness();
      const run = await h.start();

      const failed = await openStream(h.deps(fails(run.attemptId)), run.attemptId);
      const body = await failed.response.text();
      const liveAfterFailure = h.registry.live;
      const followUp = await openStream(h.deps(), run.attemptId);

      expect(failed.response.status).toBe(status);
      expect(body).toBe("");
      expect(liveAfterFailure).toBe(0);
      expect(h.lines).toEqual(status === 401 ? [] : [STREAM_FAILED]);
      expectNoSecretInLog(h.lines, h.secrets(run));
      expect(followUp.response.status).toBe(200);
    },
  );

  it("S9 a re-read that fails mid-stream logs once, closes the body and frees the slot", async () => {
    const h = await harness();
    const run = await h.start();
    const read = failingRead(h.deps().readAttempt, 2, databaseDown(run.attemptId));
    const stream = bodyOf(await openStream(h.deps({ readAttempt: read }), run.attemptId));
    await stream.nextEvents(2);

    h.registry.checkStarted(run.attemptId, "a", new Date());
    const rest = await stream.untilClosed();
    const liveAfterClose = h.registry.live;
    const again = await openStream(h.deps({ readAttempt: read }), run.attemptId);

    expect(rest).toEqual([]);
    expect(h.lines).toEqual([STREAM_FAILED]);
    expect(liveAfterClose).toBe(0);
    expectNoSecretInLog(h.lines, h.secrets(run));
    expect(again.response.status).toBe(200);
  });

  it("S10 a check that finishes before the stream reads it is still sent as running before its result", async () => {
    const h = await harness();
    const run = await h.start();
    const gated = gatedRead(h.deps().readAttempt, 2);
    const stream = bodyOf(await openStream(h.deps({ readAttempt: gated.read }), run.attemptId));
    const events = await stream.nextEvents(2);
    const startedAt = new Date("2026-12-01T09:00:00Z");

    h.registry.checkStarted(run.attemptId, "a", startedAt);
    await h.commit(run, "a", PASSED);
    gated.open();
    const afterGate = await stream.nextEvents(2);
    h.registry.checkStarted(run.attemptId, "b", new Date());
    const forB = await stream.nextEvents(1);
    await h.commit(run, "b", PASSED);
    forB.push(...(await stream.nextEvents(1)));
    await h.finish(run);
    const tail = await stream.untilClosed();

    expect(afterGate.map(named)).toEqual(["running a", "result a"]);
    expect(afterGate[0]?.data.startedAt).toBe(startedAt.toISOString());
    expect([...events, ...afterGate, ...forB, ...tail].map(named)).toEqual([
      "queued a",
      "queued b",
      "running a",
      "result a",
      "running b",
      "result b",
      "end",
    ]);
  });

  it.each(["entry closed", "entry still open"] as const)(
    "S11 an attempt already finished at open (%s) gets its results and end, closes and frees its slot",
    async (entry) => {
      const h = await harness();
      const run = await h.start();
      await h.drive(run, "a", PASSED);
      await h.drive(run, "b", FAILED_ON_TWO_LINES);
      await h.finish(run);
      // Stands for the instant between the finish's commit and its closeAttempt.
      if (entry === "entry still open") h.registry.openAttempt(run.attemptId);

      const first = await openStream(h.deps(), run.attemptId);
      const events = await bodyOf(first).untilClosed();
      const liveAfterClose = h.registry.live;
      const second = await openStream(h.deps(), run.attemptId);

      expect(first.response.status).toBe(200);
      expect(events.map(named)).toEqual(["result a", "result b", "end"]);
      expect(events[2]?.data.status).toBe("failed");
      expect(liveAfterClose).toBe(0);
      expect(second.response.status).toBe(200);
    },
  );

  it("S12 a dropped entry ends a live stream without end and frees its slot", async () => {
    const h = await harness();
    const run = await h.start();
    const stream = bodyOf(await openStream(h.deps(), run.attemptId));
    const first = await stream.nextEvents(2);

    h.registry.dropAttempt(run.attemptId);
    const rest = await stream.untilClosed();
    const liveAfterDrop = h.registry.live;
    const followUp = await openStream(h.deps(), run.attemptId);
    const followUpEvents = await bodyOf(followUp).untilClosed();

    expect(first.map(named)).toEqual(["queued a", "queued b"]);
    expect(rest).toEqual([]);
    expect(liveAfterDrop).toBe(0);
    expect(followUp.response.status).toBe(200);
    expect(followUpEvents.map(named)).toEqual(["queued a", "queued b"]);
  });

  it("S13 a drop between the subscription and the first read ends the stream after its first state", async () => {
    const h = await harness();
    const run = await h.start();
    const real = h.deps().readAttempt;
    let calls = 0;
    const dropThenRead: CheckStreamDeps["readAttempt"] = (target) => {
      calls += 1;
      if (calls === 1) h.registry.dropAttempt(run.attemptId);
      return real(target);
    };

    const stream = bodyOf(await openStream(h.deps({ readAttempt: dropThenRead }), run.attemptId));
    const events = await stream.untilClosed();

    expect(events.map(named)).toEqual(["queued a", "queued b"]);
    expect(h.registry.live).toBe(0);
  });

  it("S14 a foreign attempt dropped during the read answers 404 with no frame", async () => {
    const h = await harness();
    const run = await h.start();
    const ownerEvents: string[] = [];
    h.registry.subscribe(run.attemptId, (event) => ownerEvents.push(event.type));
    // The owner's collector is the one subscription the stream must leave behind.
    const liveBeforeOpen = h.registry.live;
    const real = h.deps().readAttempt;
    let calls = 0;
    const dropThenRead: CheckStreamDeps["readAttempt"] = (target) => {
      calls += 1;
      if (calls === 1) h.registry.dropAttempt(run.attemptId);
      return real(target);
    };

    const opened = await openStream(
      h.deps({ readSession: sessionOf(USER_B), readAttempt: dropThenRead }),
      run.attemptId,
    );
    const body = await opened.response.text();

    expect(opened.response.status).toBe(404);
    expect(body).toBe("");
    expect(liveBeforeOpen).toBe(1);
    expect(h.registry.live).toBe(liveBeforeOpen);
    expect(ownerEvents).toEqual(["dropped"]);
  });
});
