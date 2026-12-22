import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { checkStatusWords, openResultsLabel } from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { passRunDecision } from "../lib/pass-run-gate";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import {
  CHECK_RUN_TIMEOUT_MS,
  checkRegion,
  hasWorkspacePython3,
  runButton,
  waitUntilRunnable,
} from "./check-run-page";
import { REPO_COURSE_ROOT, type RepoLesson, repoCourse, repoLessons } from "./course";
import { useOwnBucket } from "./fixtures";
import {
  BUG_HUNT_LESSON_ID,
  expectOutputRow,
  pathOf,
  runInTerminal,
  trackAttaches,
  waitForAttach,
  waitForShell,
} from "./terminal-page";

// A bug-hunt check end to end (#75): the reference findings of 00/04 typed into findings.json pass the bug-hunt
// row, through the service's key conversion and the platform grader in the lesson image. The run writes the
// learner's results, so the spec runs on a disposable stack only. A passed bug-hunt row stays passed on a reused
// stack, so a second run of this spec passes too.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
// A workspace start (the 120 s PUT timeout) plus the run.
test.setTimeout(240_000);

const LESSON_ID = BUG_HUNT_LESSON_ID;
// The run grades the lesson's bug-hunt and command checks one after another.
const RUN_END_TIMEOUT_MS = 2 * CHECK_RUN_TIMEOUT_MS;

test.beforeEach(async ({ page }) => {
  await useOwnBucket(page);
});

interface BugHuntLesson {
  lesson: RepoLesson;
  checkTitle: string;
  referenceFile: string;
}

async function bugHuntLesson(): Promise<BugHuntLesson> {
  const lesson = (await repoLessons()).find((candidate) => candidate.view.id === LESSON_ID);
  const found = findLesson(await repoCourse(), LESSON_ID);
  if (lesson === undefined || found === undefined)
    throw new Error(`lesson ${LESSON_ID} is not visible`);
  const check = found.node.lesson.checks.find((candidate) => candidate.kind === "bug-hunt");
  if (check === undefined) throw new Error(`lesson ${LESSON_ID} has no bug-hunt check`);
  return {
    lesson,
    checkTitle: check.title,
    referenceFile: path.join(REPO_COURSE_ROOT, found.node.dir, "checks/reference/findings.json"),
  };
}

const { lesson, checkTitle, referenceFile } = await bugHuntLesson();

/**
 * The reference findings on one ASCII line: every non-ASCII code unit as a \uXXXX escape, the same JSON value, so the
 * keyboard types no character through an input method.
 */
async function referenceFindings(): Promise<string> {
  const value: unknown = JSON.parse(await readFile(referenceFile, "utf8"));
  return JSON.stringify(value).replace(
    /[\u0080-\uffff]/g,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** Types the reference findings into findings.json and waits until the file has their size. */
async function writeReferenceFindings(page: Page): Promise<void> {
  const findings = await referenceFindings();
  if (findings.includes("'")) throw new Error("the reference findings hold a single quote");
  const sizeWithNewline = Buffer.byteLength(findings) + 1;
  await runInTerminal(page, `printf '%s\\n' '${findings}' > findings.json`);
  await expectOutputRow(
    page,
    'echo "size-$(($(wc -c < findings.json)))"',
    `size-${sizeWithNewline}`,
  );
}

// ci.yml finds this test by the start of its title.
test("E-bughunt-pass: the reference findings pass the bug-hunt row", async ({ page }) => {
  trackAttaches(page);
  await page.goto(pathOf(lesson));
  await waitForAttach(page, 0);
  await waitForShell(page);
  const decision = passRunDecision({
    hasPython3: await hasWorkspacePython3(page),
    env: process.env,
  });
  if (!decision.isAllowed) console.log(`bug-hunt pass test skipped: ${decision.reason}`);
  test.skip(!decision.isAllowed, decision.reason);
  await waitUntilRunnable(page);
  await writeReferenceFindings(page);

  await runButton(page).click();

  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true", {
    timeout: RUN_END_TIMEOUT_MS,
  });
  // No status-line assertion: the untouched starter plan.md fails the lesson's command check in the same run.
  await checkRegion(page).getByRole("button", { name: openResultsLabel }).click();
  const row = page.locator("[data-check-row]", { hasText: checkTitle });
  await expect(row).toContainText(checkStatusWords.passed);
});
