import type { EveryCourse } from "../course/courses";
import type { WorkspaceClient } from "../workspace/client";

// The account's files outside Postgres (ADR-0008 item 12 as amended by #223 and #78): every working folder and
// every transcript, removed through the workspace service. Removed before Better Auth deletes any row, and again by
// the account deletion sweep once the rows are gone (deletion-sweep.ts). A workspace can exist without a progress
// row (ADR-0007 as amended by #32), so the keys come from the course content, not from the database: every lesson of
// every module, drafts included, because DELETE W answers 204 for a key with nothing.

export interface AccountFiles {
  /** True only when every working folder and the transcripts are gone; false is already logged. */
  removeAll(userId: string): Promise<boolean>;
  /** Removes the transcripts once more after the rows are gone; never rejects. */
  removeTranscriptsAfterDelete(userId: string): Promise<void>;
}

export interface AccountFilesDeps {
  readCourses: () => Promise<EveryCourse>;
  workspace: Pick<WorkspaceClient, "remove" | "removeTranscripts">;
  log: (line: string) => void;
}

interface LessonKey {
  courseId: string;
  lessonId: string;
}

/** Every lesson key of the content, or null when the root or any course cannot be read. */
function lessonKeys(every: EveryCourse): LessonKey[] | null {
  if (every.kind === "root-failure") return null;
  const keys: LessonKey[] = [];
  for (const course of every.courses) {
    if (course.kind !== "course") return null;
    for (const module of course.tree.modules) {
      for (const node of module.lessons) {
        keys.push({ courseId: course.tree.id, lessonId: node.lesson.id });
      }
    }
  }
  return keys;
}

export function createAccountFiles(deps: AccountFilesDeps): AccountFiles {
  const { workspace, log } = deps;

  async function removeAll(userId: string): Promise<boolean> {
    const keys = lessonKeys(await deps.readCourses());
    if (keys === null) {
      log("web: account files not removed: course content unreadable");
      return false;
    }
    // One at a time: each DELETE W takes the key's lock and may wait behind a start.
    for (const key of keys) {
      const answer = await workspace.remove({ userId, ...key });
      if (answer.kind !== "removed") {
        log(`web: account files not removed: workspace ${answer.kind}`);
        return false;
      }
    }
    const transcripts = await workspace.removeTranscripts(userId);
    if (transcripts.kind !== "removed") {
      log(`web: account files not removed: transcripts ${transcripts.kind}`);
      return false;
    }
    return true;
  }

  // Better Auth has deleted the rows by now, so a throw here would answer 500 for a delete that happened.
  async function removeTranscriptsAfterDelete(userId: string): Promise<void> {
    let kind: string;
    try {
      kind = (await workspace.removeTranscripts(userId)).kind;
    } catch {
      // The client turns every failure into an answer; a throw means a broken client, reported alike.
      kind = "failed";
    }
    if (kind !== "removed") log(`web: transcripts left after account delete: ${kind}`);
  }

  return { removeAll, removeTranscriptsAfterDelete };
}
