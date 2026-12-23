"use client";

import { useEffect, useMemo } from "react";
import {
  readEnvironmentIdle,
  recordEnvironmentActivity,
} from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import {
  IDLE_CLEARED_EVENT,
  IDLE_CONTINUE_EVENT,
  IDLE_STEP_LEFT_EVENT,
  IDLE_STOPPED_EVENT,
  IDLE_WARNING_EVENT,
  type IdleActions,
  IdleWatcher,
} from "@/lib/environment/idle";
import { navigationGates } from "@/lib/navigation-gate";
import { isSessionAlertShown, reportPressSessionExpired } from "@/lib/session-expiry";
import { browserClock } from "@/lib/terminal/machine";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import type { IdleResult } from "@/lib/workspace/environment";

// The idle watcher of the theory and quiz steps of a lesson with practice (#531 design 3.11, F36 time limits).
// It only reads the schedule and records activity on continue; it never peeks or starts an environment.
// The watcher reports a continue, a later window and a stop alike as `onWarning(null)`, and these steps have no
// terminal machine to ask, so the outcome of the last read tells a stop from the rest.

type LastRead = "idle" | "stopped" | "untracked" | "failed" | "unauthenticated" | "rejected";

function lastReadOf(result: IdleResult): LastRead {
  if (result.kind === "none") return result.isStopped ? "stopped" : "untracked";
  return result.kind;
}

export interface StepIdleWatchProps {
  courseId: string;
  lessonId: string;
  /** The rendering step page's path: its gate parks the reads once a navigation away starts (#451). */
  gatePath: string;
  /** The lesson's practice step, the stop line's link. */
  practiceHref: string;
}

export function StepIdleWatch({
  courseId,
  lessonId,
  gatePath,
  practiceHref,
}: StepIdleWatchProps): null {
  const gate = useMemo(() => navigationGates.gateFor(gatePath), [gatePath]);

  // Every event goes out in a microtask, so a listener runs after React has finished the commit that triggered it.
  useEffect(() => {
    gate.noteMounted(window.location.pathname);
    let lastRead: LastRead | null = null;
    let isUnmounting = false;
    // Read at the press. A continue the watcher ignores means it stopped, and a stopped watcher reports nothing, so
    // no earlier reading needs keeping.
    let isAlertShownAtContinue = false;
    const dispatchLater = (event: Event): void => queueMicrotask(() => window.dispatchEvent(event));
    // The outcome is recorded before the watcher's own handler runs, which is chained after this one.
    const actions: IdleActions = {
      readEnvironmentIdle: () =>
        gate
          .run(() => readEnvironmentIdle(courseId, lessonId))
          .then(
            (result) => {
              lastRead = lastReadOf(result);
              return result;
            },
            (error: unknown) => {
              lastRead = "rejected";
              throw error;
            },
          ),
      recordEnvironmentActivity: () =>
        gate.run(() => recordEnvironmentActivity(courseId, lessonId)),
    };
    const watcher = new IdleWatcher({
      actions,
      clock: browserClock,
      onWarning: (minutes) => {
        if (minutes !== null) {
          dispatchLater(new CustomEvent(IDLE_WARNING_EVENT, { detail: { minutes } }));
          return;
        }
        // Decided now, not in the microtask: `stop()` in the cleanup calls this synchronously, and the step-left
        // event alone removes what shows then.
        if (isUnmounting) return;
        if (lastRead === "stopped") {
          dispatchLater(new CustomEvent(IDLE_STOPPED_EVENT, { detail: { practiceHref } }));
          return;
        }
        dispatchLater(
          new CustomEvent(IDLE_CLEARED_EVENT, { detail: { isEnvironmentStopped: false } }),
        );
      },
      // Not through dispatchLater: the report needs no event built in advance. One event per 401: the press report
      // for continue working's own request (ia.md R2), the plain event otherwise.
      onSessionExpired: (isPressRequest) => {
        const report = isPressRequest ? { isAlertShownAtPress: isAlertShownAtContinue } : null;
        queueMicrotask(() => {
          if (report === null) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
          else reportPressSessionExpired(report);
        });
      },
    });
    const onVisibilityChange = (): void => watcher.setHidden(document.hidden);
    const onContinue = (): void => {
      isAlertShownAtContinue = isSessionAlertShown();
      watcher.continue();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener(IDLE_CONTINUE_EVENT, onContinue);
    // No visibilitychange fires for a tab that was already hidden, so the start is told.
    watcher.start({ isHidden: document.hidden });
    return () => {
      isUnmounting = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener(IDLE_CONTINUE_EVENT, onContinue);
      watcher.stop();
      gate.dropParked();
      dispatchLater(new Event(IDLE_STEP_LEFT_EVENT));
    };
  }, [gate, courseId, lessonId, practiceHref]);

  return null;
}
