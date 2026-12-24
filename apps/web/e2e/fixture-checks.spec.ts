import { expect, type Page, test } from "@playwright/test";
import {
  checkStatusWords,
  checksFinishedReason,
  checksPassedStatus,
  checkTimeoutLimit,
  failedAttemptsCounter,
  lastAttemptNote,
  lessonNotPassedStatus,
  lessonPassedStatus,
  openResultsLabel,
  runnerErrorChecksNote,
} from "../lib/copy";
import { findLesson } from "../lib/course/view";
import { lessonStepPath } from "../lib/routes";
import { DESTRUCTIVE_E2E, isSwitchOn } from "../playwright.config";
import {
  CHECK_RUN_TIMEOUT_MS,
  checkRegion,
  expectRunButtonHitAtEverySize,
  runButton,
  statusLine,
  WORK_DIR,
  WORK_DIR_AWAY,
  waitUntilRunnable,
} from "./check-run-page";
import { fixtureCourse } from "./course";
import { createConfirmedUser, useOwnBucket } from "./fixtures";
import { countRows, expectOutputRow, runInTerminal, waitForShell } from "./terminal-page";

// Check runs on the fixture course's check module (#407). Needs a stack whose web serves an export of
// tests/fixtures/course-root and whose workspace service reads the raw tree of that root
// (compose.fixture-course-root.yaml), so both sides know these lessons and the service has their checks/. The
// spec creates users and starts workspaces, so it also runs only on a disposable stack. A fresh user per test: no
// attempt count, running attempt or release file is left over from another test or an earlier run on the stack.
// #467: K1 also takes the check bar through summaries 7 and 6, K2 through summary 7 with the runner-error note; both
// measure AC13 and AC1 there, and K2 moves the work dir of its own workspace.

test.skip(
  !isSwitchOn("E2E_FIXTURE_CHECKS"),
  "needs a stack whose web and workspace service read tests/fixtures/course-root: E2E_FIXTURE_CHECKS=1",
);
test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
// A workspace start (the 120 s PUT timeout) plus the run, as check-run.spec.ts.
test.setTimeout(240_000);
test.use({ storageState: { cookies: [], origins: [] } });

class FixtureCheckMissingError extends Error {
  constructor(lessonId: string) {
    super(
      `lesson ${lessonId} of tests/fixtures/course-root zz-stub-course has no visible command check`,
    );
    this.name = "FixtureCheckMissingError";
  }
}

const course = await fixtureCourse("zz-stub-course");
const TIMEOUT_LESSON_ID = "timeout-lesson";
const HOLD_LESSON_ID = "hold-lesson";
const timeoutCheck = commandCheckOf(TIMEOUT_LESSON_ID);
commandCheckOf(HOLD_LESSON_ID);

function commandCheckOf(lessonId: string) {
  const check = findLesson(course, lessonId)?.node.lesson.checks.find(
    (candidate) => candidate.kind === "command",
  );
  if (check?.kind !== "command") throw new FixtureCheckMissingError(lessonId);
  return check;
}

async function openPractice(page: Page, lessonId: string): Promise<void> {
  await page.goto(lessonStepPath(course.id, lessonId, "practice"));
  await waitUntilRunnable(page);
}

test.beforeEach(async ({ page }) => {
  const address = await useOwnBucket(page);
  await createConfirmedUser(page, address);
});

test("K1 a check that outlasts its timeoutSec ends counted as timed out with its limit on the row, the second failure adds the last-attempt note and the third finishes the lesson not passed, with the run button in view (AC13, AC1)", async ({
  page,
}) => {
  expect(
    { timeoutSec: timeoutCheck.timeoutSec, limit: timeoutCheck.attempts?.limit },
    `the fixture check ${timeoutCheck.id}`,
  ).toEqual({ timeoutSec: 3, limit: 3 });
  await openPractice(page, TIMEOUT_LESSON_ID);

  // The press disables the button and the run's end enables it again.
  await runButton(page).click();
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true", {
    timeout: CHECK_RUN_TIMEOUT_MS,
  });

  // With a limit of 3, one failure is not the last attempt, so the line holds the count and no note.
  await expect(statusLine(page)).toHaveText(checksPassedStatus(0, 1));
  await checkRegion(page).getByRole("button", { name: openResultsLabel }).click();
  const rowSelector = `[data-check-row='${timeoutCheck.id}']`;
  const row = page.locator(rowSelector);
  await expect(row).toContainText(checkStatusWords.timedOut);
  await expect(row).toContainText(checkTimeoutLimit("0:03"));
  await expect(row).not.toContainText(checkStatusWords.timedOutNotCounted);
  // A timeout is not a pass, so the row opened by itself (AC132).
  await expect(row).toHaveAttribute("aria-expanded", "true");
  const panel = page.locator(`${rowSelector} + div`);
  await expect(panel).toBeVisible();
  await expect(panel.locator("> :last-child")).toHaveText(failedAttemptsCounter(1, 3));

  // The second of three failures leaves the last attempt (summary 7 with its note), the third closes the check and
  // finishes the lesson (summary 6). Both texts are new on the page, so waiting for them needs no other signal.
  await runButton(page).click();
  await expect(statusLine(page)).toHaveText(`${checksPassedStatus(0, 1)}. ${lastAttemptNote}`, {
    timeout: CHECK_RUN_TIMEOUT_MS,
  });
  await expectRunButtonHitAtEverySize(page, "summary 7 with the last-attempt note");
  await expect(runButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await runButton(page).click();
  await expect(statusLine(page)).toHaveText(lessonNotPassedStatus(0, 1), {
    timeout: CHECK_RUN_TIMEOUT_MS,
  });
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(runButton(page)).toHaveAccessibleDescription(checksFinishedReason);
  await expectRunButtonHitAtEverySize(page, "summary 6, finished not passed");
});

// The whole path the grader runs its script from. A process carries it in its argv only after the setup made the
// slot's checks dir and expanded $ACADEMY_CHECKS_DIR; the bracketed characters keep grep from matching its own argv.
const GRADER_PATTERN = "/workspace/[.]academy-grader/2000/checks/h[o]ld-check[.]sh";
const GRADER_SLOT_DIR = "/workspace/.academy-grader/2000";

test("K2 while a check runs, the terminal user can neither list nor read the checks dir of the grader's slot, and a later check whose work dir is gone ends as a runner error beside it (AC13, AC1)", async ({
  page,
}) => {
  await openPractice(page, HOLD_LESSON_ID);
  await waitForShell(page);
  // Both probe halves can print their success branch in this shell.
  await expectOutputRow(
    page,
    'w=/workspace/home/work; ls "$w" >/dev/null 2>&1 && r=listed || r=denied; cat "$w/README.md" >/dev/null 2>&1 && r=$r-read || r=$r-unread; echo "control-$r"',
    "control-listed-read",
  );

  await runButton(page).click();
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");

  const graderUid = "grader-uid-2000";
  const before = await countRows(page, graderUid);
  await runInTerminal(
    page,
    `i=0; p=; while [ -z "$p" ] && [ $i -lt 30 ]; do for f in /proc/[0-9]*/cmdline; do grep -q '${GRADER_PATTERN}' "$f" 2>/dev/null && p=\${f%/cmdline}; done; [ -n "$p" ] || sleep 1; i=$((i+1)); done; v=; while read -r k v w; do [ "$k" = Uid: ] && break; done < "$p/status"; echo "grader-uid-$v"`,
  );
  await expect
    .poll(() => countRows(page, graderUid), {
      message: `a row reading exactly ${graderUid}`,
      timeout: CHECK_RUN_TIMEOUT_MS,
    })
    .toBe(before + 1);
  // The same shell, so $p is the grader found above; the alive test after ls and cat shows it ran throughout.
  await expectOutputRow(
    page,
    `s=${GRADER_SLOT_DIR}; ls "$s/checks" >/dev/null 2>&1 && r=listed || r=denied; cat "$s/checks/hold-check.sh" >/dev/null 2>&1 && r=$r-read || r=$r-unread; grep -q '${GRADER_PATTERN}' "$p/cmdline" 2>/dev/null && r=$r-alive || r=$r-gone; echo "probe-$r"`,
    "probe-denied-unread-alive",
  );
  await expect(runButton(page)).toHaveAttribute("aria-disabled", "true");

  // hold-check runs in the moved dir, so it finds the release file and passes; after-hold-check's setup then finds no
  // work dir and errors before its grader starts, which leaves it uncounted.
  await expectOutputRow(
    page,
    `mv ${WORK_DIR} ${WORK_DIR_AWAY} && touch ${WORK_DIR_AWAY}/hold-release && echo moved-and-released`,
    "moved-and-released",
  );
  await expect(statusLine(page)).toHaveText(
    `${checksPassedStatus(1, 2)}. ${runnerErrorChecksNote(1)}`,
    { timeout: CHECK_RUN_TIMEOUT_MS },
  );
  // The work dir goes back before the size sweep. The sweep's 320 px steps leave the shell narrower than its
  // prompt, and the frame that widens it again goes out 100 ms after the last change (machine.ts FIT_DEBOUNCE_MS).
  // In the CI failure that frame reached bash after the command had printed: readline redrew the new prompt from
  // where its narrow layout put it, one row up, over the output row (#687).
  await expectOutputRow(page, `mv ${WORK_DIR_AWAY} ${WORK_DIR} && echo moved-back`, "moved-back");
  await expectRunButtonHitAtEverySize(page, "summary 7 with the runner-error note");

  // A passed command check that spends no tokens joins the next run too, so both run again; the release file came
  // back with the work dir.
  await runButton(page).click();

  await expect(statusLine(page)).toHaveText(lessonPassedStatus, { timeout: CHECK_RUN_TIMEOUT_MS });
});
