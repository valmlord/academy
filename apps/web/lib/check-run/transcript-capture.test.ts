// @vitest-environment node
import { createDb } from "@academy/db";
import { describe, expect, it } from "vitest";
import { type ScriptedCapture, scriptedCapture } from "@/test/integration/check-run-port";
import { collectingLog } from "@/test/log-absence";
import { lessonWith } from "@/test/progress-facts";
import type { CaptureAnswer } from "../workspace/transcript-client";
import type { RunDeadlineEnd } from "./run-deadline";
import type { CheckRun } from "./start";
import { captureAfterRun, type ReadDeletionStarted } from "./transcript-capture";

// U-cap: which ends of a run are captured, which answers get a second try and what is logged. No
// row answers with a path, and nothing listens on the database address, so a row that reached the
// database would show as a capture-store-failed record.

const { db } = createDb("postgres://nobody:nothing@127.0.0.1:1/none");

const PREVIOUS_START = new Date("2026-12-14T08:00:00.123Z");
const RUN: CheckRun = {
  attemptId: "6a1f0c2e-93b4-4d57-8e21-0f5d7c3a9b64",
  userId: "user_1",
  courseId: "c",
  lesson: { ...lessonWith([]), id: "l" },
  includedChecks: [],
  startedAt: new Date("2026-12-14T09:00:00Z"),
  previousStartedAt: PREVIOUS_START,
};
const REQUEST = {
  key: { userId: "user_1", courseId: "c", lessonId: "l" },
  attemptId: RUN.attemptId,
  since: PREVIOUS_START,
};
const NO_PATH: CaptureAnswer = { kind: "answered", transcriptPath: null };

const refused = (httpStatus: number): CaptureAnswer => ({ kind: "refused", httpStatus });
const NETWORK: CaptureAnswer = { kind: "fault", fault: "network" };
const TIMEOUT: CaptureAnswer = { kind: "fault", fault: "timeout" };

const NOT_STARTED: ReadDeletionStarted = async () => false;

async function captureWith(
  port: ScriptedCapture,
  end: RunDeadlineEnd = "run-finished",
  readDeletionStarted: ReadDeletionStarted = NOT_STARTED,
) {
  const collected = collectingLog();
  await captureAfterRun(db, RUN, collected.log, port, end, readDeletionStarted);
  return collected;
}

describe("captureAfterRun", () => {
  it.each<{ end: RunDeadlineEnd; count: number }>([
    { end: "run-finished", count: 1 },
    { end: "finished", count: 1 },
    { end: "already-finished", count: 1 },
    { end: "attempt-gone", count: 0 },
    { end: "attempt-unfinishable", count: 0 },
    { end: "given-up", count: 0 },
    { end: "crashed", count: 0 },
  ])("U-cap-1 sends $count capture call(s) after the end $end and logs nothing", async (row) => {
    const port = scriptedCapture();

    const { records } = await captureWith(port, row.end);

    expect(port.requests).toEqual(Array(row.count).fill(REQUEST));
    expect(records).toEqual([]);
  });

  it.each([
    { name: "a network fault", first: NETWORK },
    { name: "a timeout", first: TIMEOUT },
    { name: "a 500", first: refused(500) },
    { name: "a 502", first: refused(502) },
    { name: "a 503", first: refused(503) },
  ])("U-cap-2 asks once more after $name and logs nothing when that is answered", async (row) => {
    const port = scriptedCapture([row.first, NO_PATH]);

    const { records } = await captureWith(port);

    expect(port.requests).toEqual([REQUEST, REQUEST]);
    expect(records).toEqual([]);
  });

  const faultRow = (fault: "unconfigured" | "invalid-answer") => ({
    name: `the fault ${fault}`,
    answer: { kind: "fault", fault } satisfies CaptureAnswer,
    record: { event: "capture-fault", courseId: "c", lessonId: "l", fault },
    line: `web: check run capture-fault course=c lesson=l fault=${fault}`,
  });
  const refusedRow = (httpStatus: number) => ({
    name: `a ${httpStatus}`,
    answer: refused(httpStatus),
    record: { event: "capture-refused", courseId: "c", lessonId: "l", httpStatus },
    line: `web: check run capture-refused course=c lesson=l status=${httpStatus}`,
  });
  it.each([
    faultRow("unconfigured"),
    faultRow("invalid-answer"),
    ...[204, 302, 400, 401, 404, 422].map(refusedRow),
  ])("U-cap-3 logs $name once and does not ask again", async ({ answer, record, line }) => {
    const port = scriptedCapture([answer]);

    const { records, lines } = await captureWith(port);

    expect(port.requests).toEqual([REQUEST]);
    expect(records).toEqual([record]);
    expect(lines).toEqual([line]);
  });

  it.each([
    {
      name: "a 503 after a network fault",
      answers: [NETWORK, refused(503)],
      record: refusedRow(503).record,
    },
    {
      name: "a timeout after a 500",
      answers: [refused(500), TIMEOUT],
      record: { event: "capture-fault", courseId: "c", lessonId: "l", fault: "timeout" },
    },
  ])("U-cap-4 logs only the second answer for $name, with no third try", async (row) => {
    const port = scriptedCapture(row.answers);

    const { records } = await captureWith(port);

    expect(port.requests).toHaveLength(2);
    expect(records).toEqual([row.record]);
  });

  it("U-cap-10 sends no try and logs capture-skipped-deletion when the user's account deletion has started", async () => {
    const port = scriptedCapture();
    const readUserIds: string[] = [];

    const { records, lines } = await captureWith(port, "run-finished", async (userId) => {
      readUserIds.push(userId);
      return true;
    });

    expect(port.requests).toEqual([]);
    expect(readUserIds).toEqual(["user_1"]);
    expect(records).toEqual([{ event: "capture-skipped-deletion", courseId: "c", lessonId: "l" }]);
    expect(lines).toEqual(["web: check run capture-skipped-deletion course=c lesson=l"]);
  });

  it("U-cap-11 sends no second try after a 5xx when the deletion started after the first try", async () => {
    const port = scriptedCapture([refused(503), NO_PATH]);
    const reads = [false, true];

    const { records } = await captureWith(port, "run-finished", async () => reads.shift() ?? true);

    expect(port.requests).toEqual([REQUEST]);
    expect(records).toEqual([{ event: "capture-skipped-deletion", courseId: "c", lessonId: "l" }]);
  });

  it("U-cap-12 sends no try and logs capture-deletion-read-failed when the deletion read rejects", async () => {
    const port = scriptedCapture();
    const refusedConnection = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    });

    const { records, lines } = await captureWith(port, "run-finished", async () => {
      throw refusedConnection;
    });

    expect(port.requests).toEqual([]);
    expect(records).toEqual([
      {
        event: "capture-deletion-read-failed",
        courseId: "c",
        lessonId: "l",
        failure: "connection-failure",
        constraint: "none",
      },
    ]);
    expect(lines).toEqual([
      "web: check run capture-deletion-read-failed course=c lesson=l failure=connection-failure",
    ]);
  });
});
