import type { AttemptStatus, CheckResultStatus } from "@academy/db";
import type { LiveAttemptSource } from "../progress/check-state";
import type { CheckKind } from "../progress/shipped-kinds";

// In-memory state of the check runs live in this process: which checks of a running attempt are
// running and since when, which have started, and who listens. Every method is synchronous, so no
// reader sees a half-applied change. Readers get copies, because readCheckState reads the port before
// its snapshot opens and reads the map later: a live map could gain a check that started after the
// snapshot or lose one whose row the snapshot lacks. Nothing here logs: readAttempt checks ownership,
// and a line keyed by an attempt id would be written before that check.
//
// Listeners are not isolated yet: a listener that throws makes the emitting call throw, and a
// listener's rejected promise is not handled here. So nothing outside tests may subscribe before
// #164 adds isolation together with its first listener.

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
  | { type: "end"; attemptId: string; end: AttemptEnd };

export type CheckRunListener = (event: CheckRunEvent) => void;

interface AttemptEntry {
  readonly running: Map<string, Date>;
  readonly started: Set<string>;
  readonly listeners: Set<CheckRunListener>;
}

const NO_RUNNING_CHECKS: ReadonlyMap<string, Date> = new Map();

function emit(entry: AttemptEntry, event: CheckRunEvent): void {
  for (const listener of [...entry.listeners]) listener(event);
}

export class CheckRunRegistry implements LiveAttemptSource {
  private readonly attempts = new Map<string, AttemptEntry>();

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
    emit(entry, { type: "running", attemptId, checkId, startedAt });
    return true;
  }

  /** Called only after the result's row committed. */
  recordResult(attemptId: string, result: CommittedResult): void {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return;
    entry.running.delete(result.checkId);
    emit(entry, { type: "result", attemptId, result });
  }

  /** For a check whose row another writer committed: it leaves running, with no event. */
  releaseCheck(attemptId: string, checkId: string): void {
    this.attempts.get(attemptId)?.running.delete(checkId);
  }

  /** Called only after the attempt's final status committed; drops the entry with its listeners. */
  closeAttempt(attemptId: string, end: AttemptEnd): void {
    const entry = this.attempts.get(attemptId);
    if (entry === undefined) return;
    emit(entry, { type: "end", attemptId, end });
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
