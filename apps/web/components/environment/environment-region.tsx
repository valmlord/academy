"use client";

import "@xterm/xterm/css/xterm.css";
import { Terminal } from "@xterm/xterm";
import { type ReactElement, type ReactNode, useEffect, useMemo } from "react";
import {
  openTerminal,
  peekEnvironment,
  readAgentKeyStatus,
  readEnvironmentIdle,
  recordEnvironmentActivity,
  recordLessonStarted,
  resetEnvironment,
  restartEnvironment,
  startEnvironment,
} from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import type { IdleActions } from "@/lib/environment/idle";
import { navigationGates } from "@/lib/navigation-gate";
import type { EnvironmentActions } from "@/lib/terminal/machine";
import { EnvironmentPanel, type TerminalFactory } from "./environment-panel";

// The real wiring of the environment panel: the lesson page's server actions, and an xterm
// Terminal. Kept apart from the panel so its tests run in jsdom, which has no canvas for xterm.
// Every action goes through the rendering page's navigation gate: a call the terminal machine
// or the idle watcher makes after a link away was clicked would otherwise hold that navigation
// until it ends (#451).

export interface EnvironmentRegionProps {
  courseId: string;
  lessonId: string;
  courseHref: string;
  /**
   * The path of the page that renders the region: its gate parks calls once a navigation to
   * another path starts.
   */
  gatePath: string;
  /** `TERMINAL_RECONNECT_ATTEMPTS`, read on the server. */
  reconnectAttempts: number;
  /** `ENVIRONMENT_START_SLOW_SECONDS`, read on the server (#32 Delta 2.1). */
  startSlowSeconds: number;
  /** `CHECK_STATUS_TEXT_GAP_MS`, read on the server. */
  statusTextGapMs: number;
  /** The task text for the bottom panel's tab. */
  task: ReactNode;
}

const createXterm: TerminalFactory = (options) => new Terminal(options);

export function EnvironmentRegion({
  courseId,
  lessonId,
  courseHref,
  gatePath,
  reconnectAttempts,
  startSlowSeconds,
  statusTextGapMs,
  task,
}: EnvironmentRegionProps): ReactElement {
  const gate = useMemo(() => navigationGates.gateFor(gatePath), [gatePath]);
  useEffect(() => {
    gate.noteMounted(window.location.pathname);
    return () => gate.dropParked();
  }, [gate]);
  const actions = useMemo<EnvironmentActions & IdleActions>(
    () => ({
      peekEnvironment: () => gate.run(() => peekEnvironment(courseId, lessonId)),
      startEnvironment: () => gate.run(() => startEnvironment(courseId, lessonId)),
      openTerminal: () => gate.run(() => openTerminal(courseId, lessonId)),
      recordLessonStarted: () => gate.run(() => recordLessonStarted(courseId, lessonId)),
      restartEnvironment: () => gate.run(() => restartEnvironment(courseId, lessonId)),
      resetEnvironment: () => gate.run(() => resetEnvironment(courseId, lessonId)),
      readEnvironmentIdle: () => gate.run(() => readEnvironmentIdle(courseId, lessonId)),
      recordEnvironmentActivity: () =>
        gate.run(() => recordEnvironmentActivity(courseId, lessonId)),
      readAgentKeyStatus: () => gate.run(() => readAgentKeyStatus()),
    }),
    [gate, courseId, lessonId],
  );
  return (
    <EnvironmentPanel
      actions={actions}
      createTerminal={createXterm}
      courseHref={courseHref}
      reconnectAttempts={reconnectAttempts}
      startSlowSeconds={startSlowSeconds}
      statusTextGapMs={statusTextGapMs}
      task={task}
    />
  );
}
