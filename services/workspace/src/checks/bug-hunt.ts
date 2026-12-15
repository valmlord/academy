import { readFile } from "node:fs/promises";
import { type BugHuntAnswers, readGradingKey } from "../course/answer-key.js";
import type { ChecksItem } from "../course/checks.js";
import { fsFailureReason } from "../course/files.js";
import { ChecksRefusedError } from "../errors.js";

// A bug-hunt check runs as a platform command check: the same runner path, with the platform grader and the
// reduced key in place of the lesson's checks/.

const GRADER_NAME = "bug_hunt.py";
const KEY_NAME = "key.json";
/** How a refusal names the grader: a path in the service package, not in the course. */
const GRADER_REFUSAL_PATH = `grader/${GRADER_NAME}`;
// The same relative path from src/checks/ and from dist/checks/; the package's "files" ships grader/.
const GRADER_URL = new URL(`../../grader/${GRADER_NAME}`, import.meta.url);
/** Neither file is executable: the run text starts the grader through python3. */
const ITEM_MODE = 0o644;

/** Only a path: the run text is visible to the learner's uid through `ps` (ADR-0002 rule G). */
export const BUG_HUNT_RUN = `python3 -I "$ACADEMY_CHECKS_DIR/${GRADER_NAME}"`;
/**
 * A bug-hunt check has no `timeoutSec`. The grader reads one file of at most 1 MiB and matches at most
 * `maxReports` reports, far under a second; 30 s is the limit of the command check beside it in 00/04
 * (`plan-structure`) and sits inside web's 3600 s per-check budget for a kind without `timeoutSec`.
 */
export const BUG_HUNT_TIMEOUT_SEC = 30;

/**
 * Read on every run rather than at startup, so a grader missing from the image fails only bug-hunt checks,
 * uncounted, and never keeps the service (and its terminals) from starting.
 */
async function readGrader(): Promise<Buffer> {
  try {
    return await readFile(GRADER_URL);
  } catch (error) {
    const reason = fsFailureReason(error);
    if (reason === undefined) throw error;
    throw new ChecksRefusedError(GRADER_REFUSAL_PATH, reason);
  }
}

/**
 * The two files a bug-hunt check's slot receives instead of the lesson's checks/: the grader and `key.json`.
 * The key is read here, per run and not during the course read, so a bad key fails only its own check.
 */
export async function bugHuntChecksItems(
  courseRoot: string,
  lessonDir: string,
  bugHunt: BugHuntAnswers,
): Promise<ChecksItem[]> {
  const key = await readGradingKey(courseRoot, lessonDir, bugHunt);
  const grader = await readGrader();
  return [
    { rel: GRADER_NAME, kind: "file", mode: ITEM_MODE, content: grader },
    { rel: KEY_NAME, kind: "file", mode: ITEM_MODE, content: Buffer.from(key, "utf8") },
  ];
}
