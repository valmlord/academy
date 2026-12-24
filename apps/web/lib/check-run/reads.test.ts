// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { SessionData } from "@/lib/session-reader";
import { expectNoSecretInLog } from "@/test/log-absence";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import { failedSessionRead, sessionReadRejecting } from "@/test/session-read-failure";
import { type CheckReadDeps, type CheckReads, createCheckReads } from "./reads";

const USER_ID = "b8e2d4f6-3a5c-4e7b-9d1f-6c8a0e2b4d93";
const ATTEMPT_ID = "f1a3c5e7-9b2d-4f6a-8c0e-2d4f6a8c0e15";
const COURSE_ID = "agentic-dev";
const LESSON = lessonWith([commandCheck("a")]);
const CANARY = "canary-session-token-r4";
const SESSION: SessionData = {
  user: { id: USER_ID, email: "learner@example.com", name: "Learner" },
  session: { expiresAt: new Date("2026-12-31T00:00:00Z") },
};

// Holds the ids in its message and in its cause's detail, as a database error can.
function databaseDown(): Error {
  return new Error(`read of ${ATTEMPT_ID} for ${USER_ID} failed`, {
    cause: { code: "08006", detail: `Key (id)=(${ATTEMPT_ID})` },
  });
}

type Step = "session" | "lookup" | "state" | "attempt" | "history";
type Read = "readCheckState" | "readAttempt" | "readAttemptHistory";

const STATE_LINE = "web: check state read failed failure=connection-failure constraint=none";
const HISTORY_LINE = "web: attempt history read failed failure=connection-failure constraint=none";

function callRead(
  reads: CheckReads,
  read: Read,
  readSession: () => Promise<SessionData | null>,
): Promise<unknown> {
  if (read === "readCheckState") return reads.readCheckState(readSession, COURSE_ID, LESSON.id);
  if (read === "readAttempt") {
    return reads.readAttempt(readSession, COURSE_ID, LESSON.id, ATTEMPT_ID);
  }
  return reads.readAttemptHistory(readSession, COURSE_ID, LESSON.id);
}

function readsFailingAt(step: Step, lines: string[]) {
  const deps: CheckReadDeps = {
    lookupTarget: async (userId, courseId) => {
      if (step === "lookup") throw databaseDown();
      return { userId, courseId: String(courseId), lesson: LESSON };
    },
    // Reached only in the rows whose step is the data read, so they always reject.
    readState: async () => {
      throw databaseDown();
    },
    readAttempt: async () => {
      throw databaseDown();
    },
    readHistory: async () => {
      throw databaseDown();
    },
    log: (line) => lines.push(line),
  };
  const readSession = async (): Promise<SessionData | null> => {
    if (step === "session") throw databaseDown();
    return SESSION;
  };
  return { reads: createCheckReads(deps), readSession };
}

describe("createCheckReads", () => {
  it.each([
    { read: "readCheckState", step: "session", line: STATE_LINE },
    { read: "readCheckState", step: "state", line: STATE_LINE },
    { read: "readAttempt", step: "session", line: STATE_LINE },
    { read: "readAttempt", step: "lookup", line: STATE_LINE },
    { read: "readAttempt", step: "attempt", line: STATE_LINE },
    { read: "readAttemptHistory", step: "session", line: HISTORY_LINE },
    { read: "readAttemptHistory", step: "lookup", line: HISTORY_LINE },
    { read: "readAttemptHistory", step: "history", line: HISTORY_LINE },
  ] as const)(
    "R4 answers failed with the line $line when $read's $step rejects",
    async ({ read, step, line }) => {
      const lines: string[] = [];
      const { reads, readSession } = readsFailingAt(step, lines);

      const result = await callRead(reads, read, readSession);

      expect(result).toEqual({ kind: "failed" });
      expect(lines).toEqual([line]);
      expectNoSecretInLog(lines, [USER_ID, ATTEMPT_ID]);
    },
  );

  it.each([
    { read: "readCheckState", code: "ECONNREFUSED", line: STATE_LINE },
    { read: "readCheckState", code: "ENOTFOUND", line: STATE_LINE },
    { read: "readAttempt", code: "ECONNREFUSED", line: STATE_LINE },
    { read: "readAttempt", code: "ENOTFOUND", line: STATE_LINE },
    { read: "readAttemptHistory", code: "ECONNREFUSED", line: HISTORY_LINE },
  ] as const)(
    "R4-session logs connection-failure when $read's session read fails with $code",
    async ({ read, code, line }) => {
      const lines: string[] = [];
      const reads = createCheckReads({
        // Never reached: the session read fails first.
        lookupTarget: vi.fn(),
        readState: vi.fn(),
        readAttempt: vi.fn(),
        readHistory: vi.fn(),
        log: (logged) => lines.push(logged),
      });
      const readSession = sessionReadRejecting(failedSessionRead(code, CANARY));

      const result = await callRead(reads, read, readSession);

      expect(result).toEqual({ kind: "failed" });
      expect(lines).toEqual([line]);
      expectNoSecretInLog(lines, [CANARY]);
    },
  );
});
