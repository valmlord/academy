import { attempts, createDb, type DbHandle } from "@academy/db";
import { asc, eq } from "drizzle-orm";
import {
  finishStaleAttempt,
  type RowlessEnd,
  type StaleFinishDecision,
  type UnfinishableReason,
} from "../check-run/stale-finish";
import type { EveryCourse } from "../course/courses";
import type { CourseTree } from "../course/read";
import { findLesson } from "../course/view";
import { describeDbError } from "../db-error";
import type { RecomputeDeps } from "./recompute";
import { SHIPPED_CHECK_KINDS } from "./shipped-kinds";

// Web startup step between the migrations and the lesson outcome recompute (ADR-0007 R34-14): each
// attempt still running whose lesson is visible is finished with web-restart rows for its rowless
// checks. Nothing here exits the process: an attempt it does not finish stays running and is tried
// again at the next start.

/** The recompute's dependencies, so one value serves both startup steps. */
export type StaleSweepDeps = RecomputeDeps;

const WEB_RESTART_END: RowlessEnd = { end: "platform-stop", reason: "web-restart" };

const RECOVERY: Readonly<Record<UnfinishableReason, string>> = {
  "no-included-checks": "delete or finish the attempt row by hand",
  "unknown-stored-kind": "start a web image that knows its check kinds",
};

interface RunningAttempt {
  id: string;
  userId: string;
  courseId: string;
  lessonId: string;
}

interface SweepCounts {
  finished: number;
  alreadyFinished: number;
  gone: number;
  unfinishable: number;
  skipped: number;
  failed: number;
}

function sweepFailed(deps: StaleSweepDeps, error: unknown): void {
  deps.logError(`web: stale attempt sweep failed: ${describeDbError(error)}`);
}

/** The readable trees by course id; a root failure gives none. */
async function readTreesOrLog(deps: StaleSweepDeps): Promise<Map<string, CourseTree> | undefined> {
  let every: EveryCourse;
  try {
    every = await deps.readCourses();
  } catch (error: unknown) {
    sweepFailed(deps, error);
    return undefined;
  }
  const trees = new Map<string, CourseTree>();
  if (every.kind === "root-failure") return trees;
  for (const course of every.courses) {
    if (course.kind === "course") trees.set(course.tree.id, course.tree);
  }
  return trees;
}

async function selectRunningOrLog(
  handle: DbHandle,
  deps: StaleSweepDeps,
): Promise<RunningAttempt[] | undefined> {
  try {
    // Ordered, so the lines come in the same order from one start to the next.
    return await handle.db
      .select({
        id: attempts.id,
        userId: attempts.userId,
        courseId: attempts.courseId,
        lessonId: attempts.lessonId,
      })
      .from(attempts)
      .where(eq(attempts.status, "running"))
      .orderBy(asc(attempts.startedAt), asc(attempts.id));
  } catch (error: unknown) {
    sweepFailed(deps, error);
    return undefined;
  }
}

function count(counts: SweepCounts, decision: StaleFinishDecision): void {
  switch (decision.kind) {
    case "finished":
      counts.finished += 1;
      return;
    case "already-finished":
      counts.alreadyFinished += 1;
      return;
    case "attempt-gone":
      counts.gone += 1;
      return;
    case "unfinishable":
      counts.unfinishable += 1;
      return;
  }
}

async function sweepAttempts(
  handle: DbHandle,
  deps: StaleSweepDeps,
  trees: Map<string, CourseTree>,
  running: readonly RunningAttempt[],
): Promise<SweepCounts> {
  const counts: SweepCounts = {
    finished: 0,
    alreadyFinished: 0,
    gone: 0,
    unfinishable: 0,
    skipped: 0,
    failed: 0,
  };
  const shippedKinds = deps.shippedKinds ?? SHIPPED_CHECK_KINDS;
  for (const attempt of running) {
    // Attempts of a failing course, of a course id with no directory or of a lesson not visible are
    // left alone (ADR-0009 items 5 and 8) and swept at a later start that shows their lesson.
    const tree = trees.get(attempt.courseId);
    const found = tree === undefined ? undefined : findLesson(tree, attempt.lessonId);
    if (tree === undefined || found === undefined) {
      counts.skipped += 1;
      continue;
    }
    // Only attempts of a visible lesson get here, so both ids are slugs; no user or attempt id.
    const lessonPath = `${tree.id}/${found.node.lesson.id}`;
    const target = {
      attemptId: attempt.id,
      userId: attempt.userId,
      courseId: tree.id,
      lesson: found.node.lesson,
    };
    try {
      const decision = await finishStaleAttempt(
        handle.db,
        target,
        () => () => WEB_RESTART_END,
        shippedKinds,
      );
      count(counts, decision);
      if (decision.kind === "unfinishable") {
        const reason = `${decision.reason}; ${RECOVERY[decision.reason]}`;
        deps.logError(`web: stale attempt sweep cannot finish ${lessonPath}: ${reason}`);
      }
    } catch (error: unknown) {
      counts.failed += 1;
      deps.logError(`web: stale attempt sweep failed for ${lessonPath}: ${describeDbError(error)}`);
    }
  }
  return counts;
}

/**
 * Never exits the process. A failure of the course read, of the select of running attempts or of
 * one attempt is a line, and an attempt it does not finish stays running.
 */
export async function sweepStaleAttemptsOnStartup(deps: StaleSweepDeps): Promise<void> {
  const startedAt = performance.now();
  const trees = await readTreesOrLog(deps);
  if (trees === undefined) return;
  let handle: DbHandle;
  try {
    handle = createDb(deps.databaseUrl);
  } catch (error: unknown) {
    sweepFailed(deps, error);
    return;
  }
  try {
    const running = await selectRunningOrLog(handle, deps);
    if (running === undefined) return;
    const counts = await sweepAttempts(handle, deps, trees, running);
    const elapsedMs = Math.round(performance.now() - startedAt);
    const tally = [
      `${running.length} running`,
      `${counts.finished} finished`,
      `${counts.alreadyFinished} already finished`,
      `${counts.gone} gone`,
      `${counts.unfinishable} unfinishable`,
      `${counts.skipped} skipped`,
      `${counts.failed} failed`,
    ].join(", ");
    deps.logInfo(`web: stale attempts swept: ${tally} in ${elapsedMs} ms`);
  } finally {
    await handle.close();
  }
}
