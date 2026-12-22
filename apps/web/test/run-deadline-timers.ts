import {
  RUN_DEADLINE_SETTINGS,
  type RunDeadlineSettings,
  type RunDeadlineTimers,
} from "@/lib/check-run/run-deadline";

// Timers a test fires by hand, so a deadline, a retry or a wait record runs exactly when the test
// says and never by itself.

interface PendingTimer {
  readonly fn: () => void;
  readonly ms: number;
}

export interface ManualTimers extends RunDeadlineTimers {
  /** The delays of the pending timers, in arming order. */
  pending(): number[];
  /** Removes the oldest pending timer, then calls it; throws when none is pending. */
  fireNext(): void;
  /**
   * Resolves with `pending()` as soon as it equals `expected`, checked at the call and after every
   * set and clear, else with `pending()` once `windowMs` of real time passed. Integration tests
   * only: the window is real time.
   */
  pendingWithin(expected: readonly number[], windowMs: number): Promise<number[]>;
}

/** A test fired a timer that was never armed: the code under test did not arm it. */
class NoPendingTimerError extends Error {
  constructor() {
    super("no pending timer");
    this.name = "NoPendingTimerError";
  }
}

function isSameList(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function manualTimers(): ManualTimers {
  const timers = new Map<object, PendingTimer>();
  const watchers = new Set<() => void>();
  const pending = (): number[] => [...timers.values()].map((timer) => timer.ms);
  const changed = (): void => {
    for (const watcher of [...watchers]) watcher();
  };
  return {
    set(fn, ms) {
      const handle = {};
      timers.set(handle, { fn, ms });
      changed();
      return handle;
    },
    clear(handle) {
      if (typeof handle !== "object" || handle === null || !timers.delete(handle)) return;
      changed();
    },
    pending,
    fireNext() {
      const oldest = timers.entries().next();
      if (oldest.done === true) throw new NoPendingTimerError();
      const [handle, timer] = oldest.value;
      timers.delete(handle);
      changed();
      timer.fn();
    },
    pendingWithin(expected, windowMs) {
      return new Promise((resolve) => {
        const finish = (): void => {
          watchers.delete(check);
          clearTimeout(windowTimer);
          resolve(pending());
        };
        const check = (): void => {
          if (isSameList(pending(), expected)) finish();
        };
        const windowTimer = setTimeout(finish, windowMs);
        watchers.add(check);
        check();
      });
    },
  };
}

/** Production settings whose timers the caller never fires. */
export function inertRunDeadline(): RunDeadlineSettings {
  return { ...RUN_DEADLINE_SETTINGS, timers: manualTimers() };
}
