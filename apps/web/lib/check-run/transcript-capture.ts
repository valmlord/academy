import { attempts, type Database } from "@academy/db";
import { and, eq } from "drizzle-orm";
// The client module starts with `import "server-only"`, which throws outside Next's bundler; only
// its types come in.
import type {
  CaptureAnswer,
  CaptureRequest,
  TranscriptCapturePort,
} from "../workspace/transcript-client";
import { type CheckRunLog, classifyFailure } from "./log";
import type { RunDeadlineEnd } from "./run-deadline";
import type { CheckRun } from "./start";

// The transcript capture of one ended run (ADR-0007 item 7 as amended by #344 and #78). This is the
// one place in web that sends captures. Before each try it reads whether the user's account deletion
// has started (ADR-0013 residual 7 as amended by #78) and sends no try when it has or the read fails.

// Whether the end proves that the attempt is finished. A Record, so a new end fails to compile here
// until someone decides about it.
const IS_CAPTURED: Readonly<Record<RunDeadlineEnd, boolean>> = {
  "run-finished": true,
  finished: true,
  "already-finished": true,
  "attempt-gone": false,
  "attempt-unfinishable": false,
  "given-up": false,
  crashed: false,
};

const CAPTURE_TRIES = 2;
const HTTP_SERVER_ERROR_MIN = 500;

/**
 * A 5xx, or a sent request whose exchange failed or timed out. An answer that breaks the contract
 * or the body cap is final.
 */
function isWorthSecondTry(answer: CaptureAnswer): boolean {
  switch (answer.kind) {
    case "answered":
      return false;
    case "refused":
      return answer.httpStatus >= HTTP_SERVER_ERROR_MIN;
    case "fault":
      return answer.fault === "network" || answer.fault === "timeout";
  }
}

/** Whether the user's account deletion has started; rejects when it cannot be read. */
export type ReadDeletionStarted = (userId: string) => Promise<boolean>;

/** True when the try may be sent; false once the skip or the failed read has been logged. */
async function mayTry(
  readDeletionStarted: ReadDeletionStarted,
  run: CheckRun,
  log: CheckRunLog,
): Promise<boolean> {
  const ids = { courseId: run.courseId, lessonId: run.lesson.id };
  let isStarted: boolean;
  try {
    isStarted = await readDeletionStarted(run.userId);
  } catch (error: unknown) {
    log({ event: "capture-deletion-read-failed", ...ids, ...classifyFailure(error) });
    return false;
  }
  if (isStarted) log({ event: "capture-skipped-deletion", ...ids });
  return !isStarted;
}

/**
 * The second try comes at once. The first capture may still run in the service when web lost its
 * answer; the second then waits behind it on the user's lock and answers `existing` when the first
 * left the attempt's directory. Null when the deletion check stopped a try.
 */
async function captureWithRetry(
  port: TranscriptCapturePort,
  request: CaptureRequest,
  mayTryNow: () => Promise<boolean>,
): Promise<CaptureAnswer | null> {
  if (!(await mayTryNow())) return null;
  let answer = await port.capture(request);
  for (let tried = 1; tried < CAPTURE_TRIES && isWorthSecondTry(answer); tried += 1) {
    if (!(await mayTryNow())) return null;
    answer = await port.capture(request);
  }
  return answer;
}

/**
 * The path as the service gave it. No row matches when the attempt or its user was deleted
 * meanwhile, and nothing is left to record then.
 */
async function storePath(
  db: Database,
  run: CheckRun,
  log: CheckRunLog,
  transcriptPath: string,
): Promise<void> {
  try {
    await db
      .update(attempts)
      .set({ transcriptPath })
      .where(and(eq(attempts.id, run.attemptId), eq(attempts.userId, run.userId)));
  } catch (error: unknown) {
    log({
      event: "capture-store-failed",
      courseId: run.courseId,
      lessonId: run.lesson.id,
      ...classifyFailure(error),
    });
  }
}

/** Rejects only when the port or the log sink throws. */
export async function captureAfterRun(
  db: Database,
  run: CheckRun,
  log: CheckRunLog,
  port: TranscriptCapturePort,
  end: RunDeadlineEnd,
  readDeletionStarted: ReadDeletionStarted,
): Promise<void> {
  if (!IS_CAPTURED[end]) return;
  const ids = { courseId: run.courseId, lessonId: run.lesson.id };
  const answer = await captureWithRetry(
    port,
    {
      key: { userId: run.userId, ...ids },
      attemptId: run.attemptId,
      since: run.previousStartedAt ?? new Date(0),
    },
    () => mayTry(readDeletionStarted, run, log),
  );
  // The deletion check stopped a try and logged why; a first try's answer is not logged then.
  if (answer === null) return;
  switch (answer.kind) {
    case "answered":
      // Null: no-sessions or no-container, both ordinary answers, so no record.
      if (answer.transcriptPath !== null) await storePath(db, run, log, answer.transcriptPath);
      return;
    case "refused":
      log({ event: "capture-refused", ...ids, httpStatus: answer.httpStatus });
      return;
    case "fault":
      log({ event: "capture-fault", ...ids, fault: answer.fault });
  }
}
