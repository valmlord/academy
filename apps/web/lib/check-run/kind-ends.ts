import { hiddenTaskEnd } from "./hidden-task-end";
import type { CheckRunLog } from "./log";
import { type MentorEnd, mentorEnd, NO_VERDICT } from "./mentor-end";
import type { CheckEnd } from "./result";
import type { CheckRun } from "./start";

// The one place where a check's kind decides how its `exit` end is read. Every other end is
// classified by classifyResult the same way for every kind (ADR-0007 rule 3), never as passed, so
// it is returned unchanged.

function loggedMentorEnd(
  run: CheckRun,
  checkId: string,
  mentor: MentorEnd,
  log: CheckRunLog,
): CheckEnd {
  const { failure } = mentor;
  if (failure !== null) {
    log({
      event: "mentor-failed",
      courseId: run.courseId,
      lessonId: run.lesson.id,
      checkId,
      reason: failure.reason,
      ...(failure.costMicroUsd === null ? {} : { costMicroUsd: failure.costMicroUsd }),
    });
  }
  return mentor.graded;
}

/**
 * A command or bug-hunt check's `exit` end goes on unchanged (the service runs a bug-hunt check as a
 * platform command check, so classifyResult reads its exit code); a rubric check's becomes the
 * mentor's graded end; a hidden-task check's is read from the service's object by hiddenTaskEnd,
 * which passes a graded verify on as an `exit` end. Fails closed: an `exit` end of a check id the
 * lesson lacks, or of a kind with no case here (a quiz, which never runs), is the uncounted
 * `mentor: no-verdict`, because passed on, an exit 0 would classify as passed for a check nobody
 * graded.
 */
export function endOfKind(
  run: CheckRun,
  checkId: string,
  end: CheckEnd,
  log: CheckRunLog,
): CheckEnd {
  if (end.end !== "exit") return end;
  const check = run.lesson.checks.find((candidate) => candidate.id === checkId);
  switch (check?.kind) {
    case "command":
    case "bug-hunt":
      return end;
    case "rubric":
      return loggedMentorEnd(run, checkId, mentorEnd(end.stdout, check.passScore), log);
    case "hidden-task":
      return hiddenTaskEnd(end.stdout);
    default:
      return loggedMentorEnd(run, checkId, NO_VERDICT, log);
  }
}
