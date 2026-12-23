import type { Database } from "@academy/db";
import type { CourseLookup } from "../course/courses";
// Both client modules start with `import "server-only"`, which throws outside Next's bundler; only
// their types come in.
import type { CheckRunPort } from "../workspace/check-run-client";
import { lookupWorkspaceKey, type ReadSession } from "../workspace/environment";
import { getMaintenanceMarkers } from "../workspace/maintenance";
import type { TranscriptCapturePort } from "../workspace/transcript-client";
import type { launchCheckRun } from "./driver";
import { consoleCheckRunLog, getCheckRunRegistry } from "./process-registry";
import { checkFailureFields, lookupCheckTarget } from "./reads";
import { type StartOutcome, startCheckRun } from "./start";

// The logic of the check start action. The server action module wires in the database, the two
// service clients, the course read and the line log, because they load `server-only` modules or
// need `console`, which this directory may not touch. It also wires in the driver, which needs
// neither, so a test can keep each run's handle and see which deps object reached it.

export type EntryStartDeps = Parameters<typeof startCheckRun>[2];

/**
 * A started run answers only its attempt id: the run itself holds the parsed lesson, which must not
 * reach the browser.
 */
export type StartCheckResult =
  | { kind: "started"; attemptId: string }
  | Exclude<StartOutcome, { kind: "started" }>
  | { kind: "unauthenticated" }
  | { kind: "failed" };

export interface CheckStartActionDeps {
  getCourseById: (courseId: unknown) => Promise<CourseLookup>;
  db: () => Database;
  startDeps: () => EntryStartDeps;
  port: CheckRunPort;
  capturePort: TranscriptCapturePort;
  launch: typeof launchCheckRun;
  log: (line: string) => void;
  /** Whether the user's account deletion has started (ADR-0007 item 6 as amended by #78); rejects when unread. */
  readDeletionStarted: (userId: string) => Promise<boolean>;
}

export type StartCheck = (
  readSession: ReadSession,
  courseId: unknown,
  lessonId: unknown,
) => Promise<StartCheckResult>;

/**
 * The process's registry and console sink, and the process markers a restart or reset sets, so a
 * start sees the mark (ADR-0007 R34-18 as amended by #377). No shippedKinds, so the start uses
 * SHIPPED_CHECK_KINDS.
 */
export function productionCheckStartDeps(): EntryStartDeps {
  return {
    registry: getCheckRunRegistry(),
    log: consoleCheckRunLog,
    maintenance: getMaintenanceMarkers(),
  };
}

export function createCheckStartAction(deps: CheckStartActionDeps): StartCheck {
  return async (readSession, courseId, lessonId) => {
    try {
      const lookup = await lookupWorkspaceKey(readSession, deps.getCourseById, courseId, lessonId);
      if (lookup.kind !== "key") return lookup;
      const { key } = lookup;
      // A running check holds its workspace, and a DELETE W under it answers workspace-busy, which refuses the
      // account deletion; a read that rejects reaches the catch below.
      if (await deps.readDeletionStarted(key.userId)) return { kind: "failed" };
      const target = await lookupCheckTarget(
        deps.getCourseById,
        key.userId,
        key.courseId,
        key.lessonId,
      );
      // Null only when the second course read differs from the first; nothing was written.
      if (target === null) return { kind: "failed" };
      const startDeps = deps.startDeps();
      const db = deps.db();
      const outcome = await startCheckRun(db, target, startDeps);
      if (outcome.kind !== "started") return outcome;
      // The handle is dropped; nothing here aborts the run.
      deps.launch(db, outcome.run, startDeps, deps.port, deps.capturePort);
      return { kind: "started", attemptId: outcome.run.attemptId };
    } catch (error: unknown) {
      // A session or database error ends here rather than in Next's error log, which would print it
      // whole.
      deps.log(`web: check start failed ${checkFailureFields(error)}`);
      return { kind: "failed" };
    }
  };
}
