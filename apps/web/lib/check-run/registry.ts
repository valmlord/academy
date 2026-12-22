import type { AttemptStatus, CheckResultStatus } from "@academy/db";
import type { LiveAttemptSource } from "../progress/check-state";
import type { CheckKind } from "../progress/shipped-kinds";
import { type CheckRunLog, classifyFailure } from "./log";

// In-memory state of the check runs live in this process: which checks of a running attempt are
// running and since when, which have started, and who listens. Every method is synchronous, so no
// reader sees a half-applied change. Readers get copies, because readCheckState reads the port before
// its snapshot opens and reads the map later: a live map could gain a check that started after the
// snapshot or lose one whose row the snapshot lacks. The one record logged here, listener-failed,
// holds no attempt or check id and no error text: subscribe is reachable with an id a browser sent,
// before ownership is known, and an attempt id is a secret in logs (#165's logging rule).
//
// A listener that throws, or whose returned promise rejects, is removed and logged, never passed on.
// The writers emit after their commit, so a throw would report a stored write as failed; and an
// unhandled rejection is logged by the Next server with its whole reason, outside the closed record,
// without ending the process. Removal comes before the record, so the listener is gone even when the
// sink throws. Removal looks the entry up when it runs and tolerates a gone one: a rejection settles
// later, after closeAttempt may have deleted the entry, which must not come back.

/** A check result as the writer holds it right after its commit. */
export interface CommittedResult {
  checkId: string;
  checkKind: CheckKind;
  status: CheckResultStatus;
  isFormatError: boolean;
  message: string | null;
  rawError: string | null;
  /** check_results.created_at from the insert's RETURNING. */
  finishedAt: Date;
}

export interface AttemptEnd {
  status: Exclude<AttemptStatus, "running">;
  finishedAt: Date;
}

export type CheckRunEvent =
  | { type: "running"; attemptId: string; checkId: string; startedAt: Date }
  | { type: "result"; attemptId: string; result: CommittedResult }
  | { type: "end"; attemptId: string; end: AttemptEnd }
  | { type: "dropped"; attemptId: string };

export type CheckRunListener = (event: CheckRunEvent) => void;

interface AttemptEntry {
  readonly running: Map<string, Date>;
  readonly started: Set<string>;
  readonly listeners: Set<CheckRunListener>;
}

const NO_RUNNING_CHECKS: ReadonlyMap<string, Date> = new Map();

export class CheckRunRegistry implements LiveAttemptSource {
  private readonly attempts = new Map<string, AttemptEntry>();
  private readonly log: CheckRunLog;

  constructor(log: CheckRunLog) {
    this.log = log;
  }

  private emit(attemptId: string, entry: AttemptEntry, event: CheckRunEvent): void {
    for (const listener of [...entry.listeners]) {
      let returned: unknown;
      try {
        returned = listener(event);
      } catch (error: unknown) {
        this.dropFailedListener(attemptId, listener, error);
        continue;
      }
      if (returned instanceof Promise) {
        void returned.then(undefined, (error: unknown) => {
          this.dropFailedListener(attemptId, listener, error);
        });
      }
    }
  }

  private dropFailedListener(attemptId: string, listener: CheckRunListener, error: unknown): void {
    this.attempts.get(attemptId)?.listeners.delete(listener);
    this.log({ event: "listener-failed", ...classifyFailure(error) });
  }

  /** Never throws: it runs after the start's commit, and a throw would leave a running attempt nobody drives. */
  openAttempt(attemptId: string): void {
    if (this.attempts.has(attemptId)) return;
    this.attempts.set(attemptId, { running: new Map(), started: new Set(), listeners: new Set() });
  }

  /** False, with nothing recorded, when the attempt has no entry (a start after its run was closed). */
  checkStarted(attemptId: string, checkId: string, startedAt: Date): boolean {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return false;
    entry.running.set(checkId, startedAt);
    entry.started.add(checkId);
    this.emit(attemptId, entry, { type: "running", attemptId, checkId, startedAt });
    return true;
  }

  /** Called only after the result's row committed. */
  recordResult(attemptId: string, result: CommittedResult): void {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return;
    entry.running.delete(result.checkId);
    this.emit(attemptId, entry, { type: "result", attemptId, result });
  }

  /** For a check whose row another writer committed: it leaves running, with no event. */
  releaseCheck(attemptId: string, checkId: string): void {
    this.attempts.get(attemptId)?.running.delete(checkId);
  }

  /** Called only after the attempt's final status committed; drops the entry with its listeners. */
  closeAttempt(attemptId: string, end: AttemptEnd): void {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return;
    this.emit(attemptId, entry, { type: "end", attemptId, end });
    this.attempts.delete(attemptId);
  }

  /**
   * For an attempt this process stops tracking while its row may still be running (the run
   * deadline's gone, unfinishable, given-up and crashed ends): wakes its listeners with `dropped`,
   * then drops the entry with them. A stream ends on it (stream.ts).
   */
  dropAttempt(attemptId: string): void {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return;
    this.emit(attemptId, entry, { type: "dropped", attemptId });
    this.attempts.delete(attemptId);
  }

  runningChecks(attemptId: string): ReadonlyMap<string, Date> {
    const entry = this.attempts.get(attemptId);
    return entry === undefined ? NO_RUNNING_CHECKS : new Map(entry.running);
  }

  /** Null when this process holds no record of the attempt. */
  startedChecks(attemptId: string): ReadonlySet<string> | null {
    const entry = this.attempts.get(attemptId);
    return entry === undefined ? null : new Set(entry.started);
  }

  /**
   * Null when the run is not live here. Does no ownership check: the id may come from a browser. So
   * nothing from the registry for an id (no event, no difference between a function and null) may
   * reach a response, nor may any answer differ, until readAttempt with the session user returned
   * non-null for that id; events received before then are held, and discarded on null.
   */
  subscribe(attemptId: string, listener: CheckRunListener): (() => void) | null {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return null;
    entry.listeners.add(listener);
    // Deletes from the captured entry only, so a call after closeAttempt recreates nothing.
    return () => {
      entry.listeners.delete(listener);
    };
  }
}
