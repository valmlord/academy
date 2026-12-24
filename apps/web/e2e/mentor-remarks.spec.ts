import { attempts, checkResults, enrollments, lessonProgress, users } from "@academy/db";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { findLesson } from "../lib/course/view";
import type { DbTransaction } from "../lib/progress/facts";
import { DESTRUCTIVE_E2E } from "../playwright.config";
import { runButton } from "./check-run-page";
import { repoCourse, repoLessons } from "./course";
import {
  createConfirmedUser,
  trackLoadFailures,
  useOwnBucket,
  waitForHydration,
  withDatabase,
} from "./fixtures";
import { expectNoHorizontalScrollEverywhere, SWEEP_TIMEOUT_MS } from "./scroll-sweep";
import { shootElementInThemes, shotsRoot } from "./shots";
import { BUG_HUNT_LESSON_ID, isAlwaysOpenPractice } from "./terminal-page";

// The dashboard's mentor remarks section (design/pages/dashboard/acceptance.md AC2, AC10-AC12, F39, #741): its
// rows, their names and deep links, the empty form, the cap, and the shots for the Design conformance section. The
// attempts are written by SQL through DATABASE_URL, so only on a disposable stack. The expected texts are literals
// from the acceptance notes' Copy table, not imports of copy constants, so the spec does not depend on the module
// whose strings it checks. The error form is MR-E in frame-states.spec.ts, whose stage may hide a table.

test.skip(!DESTRUCTIVE_E2E.isAllowed, DESTRUCTIVE_E2E.reason);
test.use({ storageState: { cookies: [], origins: [] } });
// UTC+10 all year (no DST), so each seeded UTC time below falls on the next local day: a date formatted in UTC reads
// 14 March, one formatted in the browser's zone 15 March.
test.use({ timezoneId: "Asia/Vladivostok" });

/** The course has no lesson the remarks can rest on, or the fresh user was not found once. */
class MentorRemarksSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MentorRemarksSetupError";
  }
}

interface RemarkLesson {
  courseId: string;
  lessonId: string;
  title: string;
  rubricCheckId: string;
}

const course = await repoCourse();
// Practice with no quiz, so no learner's quiz state closes the step the deep link opens, and not the bug-hunt
// lesson, which no other spec that writes to a workspace may share.
const remarkLessons: RemarkLesson[] = [];
for (const lesson of await repoLessons()) {
  if (!isAlwaysOpenPractice(lesson) || lesson.view.id === BUG_HUNT_LESSON_ID) continue;
  const rubric = findLesson(course, lesson.view.id)?.node.lesson.checks.find(
    (check) => check.kind === "rubric",
  );
  if (rubric === undefined) continue;
  remarkLessons.push({
    courseId: lesson.view.courseId,
    lessonId: lesson.view.id,
    title: lesson.view.title,
    rubricCheckId: rubric.id,
  });
}
const [firstLesson, secondLesson] = remarkLessons;
if (firstLesson === undefined) {
  throw new MentorRemarksSetupError(
    `course ${course.id} has no visible lesson with practice, no quiz and a rubric check other than ${BUG_HUNT_LESSON_ID}`,
  );
}

const SECTION_HEADING = "Замечания ментора";
const EMPTY_TEXT = "Замечаний ментора пока нет. Они появятся после проверок с оценкой ментора.";
const PASSED_WORD = "Пройдено";
const NOT_PASSED_WORD = "Не пройдено";
const HISTORY_HEADING = "История попыток";

// 260 characters whose last words carry the sentinel, so the page must show the excerpt and not the message.
const TAIL_SENTINEL = "mr-tail-sentinel-741";
const LONG_MESSAGE = `The plan has six steps, but only the last one has a check. If step 3 breaks the database schema, you learn about it at the very end. Add a command or a test to every step that shows the step is done. Name open questions, each has an owner: ${TAIL_SENTINEL}`;
// The rule of #741 design 4.3: the last space among the first 160 characters, then "...".
const LONG_EXCERPT =
  "The plan has six steps, but only the last one has a check. If step 3 breaks the database schema, you learn about it at the very end. Add a command or a test to...";
const SHORT_MESSAGE = "Every step now has its check.";
// One token longer than a 320 px column can hold, which must wrap inside its row.
const UNBROKEN_PATH = `/workspace/home/work/${"src/".repeat(25)}`;

// A past year, so every date shows its year whatever year the run happens in. Local times are Vladivostok's.
const FAILED_STARTED_AT = "2025-03-14T15:30:00Z";
const FAILED_LOCAL = "15 марта 2025, 01:30";
const PASSED_STARTED_AT = "2025-03-14T15:50:00Z";
const PASSED_LOCAL = "15 марта 2025, 01:50";
const CAP_BASE_TIME = Date.UTC(2025, 2, 14, 9, 0, 0);
const MINUTE_MS = 60_000;
const ATTEMPT_DURATION_MS = 60_000;
const SHOWN_REMARKS = 5;
// One dashboard load, one practice page load that starts its environment, as AH-2.
const MR_1_TIMEOUT_MS = 90_000;

interface SeededResult {
  checkId: string;
  checkKind: "rubric" | "command";
  status: "passed" | "failed" | "error";
  message: string | null;
  rawError?: string;
}

interface SeededAttempt {
  lesson: RemarkLesson;
  status: "passed" | "failed" | "error";
  startedAt: Date;
  results: SeededResult[];
}

async function userIdOf(tx: DbTransaction, email: string): Promise<string> {
  const rows = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) {
    throw new MentorRemarksSetupError(`the user ${email} was found ${rows.length} times, not once`);
  }
  return row.id;
}

/**
 * Enrolls the user, stores every seeded lesson in progress and the attempts with their results in one transaction.
 * Returns the attempt ids in the order given.
 */
async function seedAttempts(email: string, seeded: SeededAttempt[]): Promise<string[]> {
  return withDatabase((db) =>
    db.transaction(async (tx) => {
      const userId = await userIdOf(tx, email);
      await tx.insert(enrollments).values({ userId, courseId: course.id });
      const lessonIds = new Set(seeded.map((attempt) => attempt.lesson.lessonId));
      for (const lessonId of lessonIds) {
        await tx
          .insert(lessonProgress)
          .values({ userId, courseId: course.id, lessonId, status: "in-progress" });
      }
      const ids: string[] = [];
      for (const attempt of seeded) {
        const [row] = await tx
          .insert(attempts)
          .values({
            userId,
            courseId: attempt.lesson.courseId,
            lessonId: attempt.lesson.lessonId,
            status: attempt.status,
            startedAt: attempt.startedAt,
            finishedAt: new Date(attempt.startedAt.getTime() + ATTEMPT_DURATION_MS),
            includedCheckIds: attempt.results.map((result) => result.checkId),
            includedCheckKinds: attempt.results.map((result) => result.checkKind),
          })
          .returning({ id: attempts.id });
        if (row === undefined) {
          throw new MentorRemarksSetupError(`the ${attempt.status} attempt was not inserted`);
        }
        for (const result of attempt.results) {
          await tx.insert(checkResults).values({
            attemptId: row.id,
            checkId: result.checkId,
            checkKind: result.checkKind,
            status: result.status,
            message: result.message,
            rawError: result.rawError ?? null,
          });
        }
        ids.push(row.id);
      }
      return ids;
    }),
  );
}

function rubricAttempt(
  lesson: RemarkLesson,
  status: "passed" | "failed",
  startedAt: Date,
  message: string,
): SeededAttempt {
  return {
    lesson,
    status,
    startedAt,
    results: [{ checkId: lesson.rubricCheckId, checkKind: "rubric", status, message }],
  };
}

function deepLinkPath(lesson: RemarkLesson, attemptId: string): string {
  return `/courses/${lesson.courseId}/lessons/${lesson.lessonId}/practice?tab=checks&attempt=${attemptId}`;
}

function remarksSection(page: Page): Locator {
  return page.locator("#mentor-remarks");
}

function remarkItems(page: Page): Locator {
  return page.getByRole("list", { name: SECTION_HEADING, exact: true }).locator(":scope > li");
}

function cardLink(page: Page): Locator {
  return page.locator('section[aria-labelledby="next-lesson-heading"]').getByRole("link");
}

/** Loads the dashboard and waits until the Card link hydrated, so F6 and the dates work. */
async function openDashboard(page: Page): Promise<void> {
  const response = await page.goto("/");
  expect(response?.status(), "status of /").toBe(200);
  await waitForHydration(cardLink(page), "the dashboard hydrated");
}

async function expectThirdF6OnCardLink(page: Page): Promise<void> {
  for (let press = 0; press < 3; press += 1) await page.keyboard.press("F6");
  await expect(cardLink(page), "the third F6 lands on the Card link").toBeFocused();
}

test("MR-1: lists the newest remarks after the program as links named by their fields, and a row opens its attempt focused (AC2, AC10, AC12)", async ({
  page,
}) => {
  test.setTimeout(MR_1_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 800 });
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  const [failedId, passedId] = await seedAttempts(user.email, [
    rubricAttempt(firstLesson, "failed", new Date(FAILED_STARTED_AT), LONG_MESSAGE),
    rubricAttempt(firstLesson, "passed", new Date(PASSED_STARTED_AT), SHORT_MESSAGE),
  ]);
  if (failedId === undefined || passedId === undefined) {
    throw new MentorRemarksSetupError("the two attempts were not both seeded");
  }
  trackLoadFailures(page);

  await openDashboard(page);

  expect(
    await remarksSection(page).evaluate(
      (section) => section.previousElementSibling?.getAttribute("aria-labelledby") ?? null,
    ),
    "the element before the remarks section is the program",
  ).toBe("program-heading");
  const items = remarkItems(page);
  await expect(items).toHaveCount(2);
  const passedLink = items.nth(0).getByRole("link");
  const failedLink = items.nth(1).getByRole("link");
  await expect(passedLink).toHaveAccessibleName(
    `${firstLesson.title}. ${course.title}. ${PASSED_LOCAL}. ${PASSED_WORD}. ${SHORT_MESSAGE}`,
  );
  await expect(failedLink).toHaveAccessibleName(
    `${firstLesson.title}. ${course.title}. ${FAILED_LOCAL}. ${NOT_PASSED_WORD}. ${LONG_EXCERPT}`,
  );
  await expect(passedLink).toHaveAttribute("href", deepLinkPath(firstLesson, passedId));
  await expect(failedLink).toHaveAttribute("href", deepLinkPath(firstLesson, failedId));
  expect(
    await page.content(),
    "the page carries the excerpt, never the full message",
  ).not.toContain(TAIL_SENTINEL);
  await expectThirdF6OnCardLink(page);

  await failedLink.click();
  await page.waitForURL(
    (url) => `${url.pathname}${url.search}` === deepLinkPath(firstLesson, failedId),
  );
  await waitForHydration(runButton(page), "the practice page hydrated");
  const target = page.locator(`[id="history-attempt-${failedId}"]`);
  await expect(target, "row 2 opens its attempt focused").toBeFocused();
  await expect(target).toHaveAttribute("aria-expanded", "true");
  const item = page
    .getByRole("list", { name: HISTORY_HEADING, exact: true })
    .locator(":scope > li")
    .filter({ has: target });
  await expect(item.getByText(LONG_MESSAGE, { exact: true })).toBeVisible();
});

test("MR-2: shows the empty text when no result is a remark, and scrolls sideways at no width in either theme (AC10-AC12)", async ({
  page,
}, testInfo) => {
  test.setTimeout(SWEEP_TIMEOUT_MS + 60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  // A mentor error stores no message; a command result's message is no mentor remark.
  await seedAttempts(user.email, [
    {
      lesson: firstLesson,
      status: "error",
      startedAt: new Date(PASSED_STARTED_AT),
      results: [
        {
          checkId: firstLesson.rubricCheckId,
          checkKind: "rubric",
          status: "error",
          message: null,
          rawError: "mentor: api-error",
        },
        { checkId: "mr-command", checkKind: "command", status: "failed", message: SHORT_MESSAGE },
      ],
    },
  ]);
  trackLoadFailures(page);

  await openDashboard(page);

  const section = remarksSection(page);
  await expect(section.getByText(EMPTY_TEXT, { exact: true })).toBeVisible();
  await expect(section.getByRole("list")).toHaveCount(0);
  await expectThirdF6OnCardLink(page);
  await expectNoHorizontalScrollEverywhere(page, "the dashboard with no mentor remark");
  await shootElementInThemes(page, section, shotsRoot(testInfo), "app-remarks-empty");
});

test("MR-3: shows the five newest of six remarks, newest first, and a long path scrolls sideways at no width in either theme (AC11, AC12)", async ({
  page,
}, testInfo) => {
  test.setTimeout(SWEEP_TIMEOUT_MS + 60_000);
  const address = await useOwnBucket(page);
  const user = await createConfirmedUser(page, address);
  // Oldest first; over two lessons when the course has two that qualify.
  const seeded = Array.from({ length: SHOWN_REMARKS + 1 }, (_, index) =>
    rubricAttempt(
      index % 2 === 1 && secondLesson !== undefined ? secondLesson : firstLesson,
      index % 2 === 0 ? "failed" : "passed",
      new Date(CAP_BASE_TIME + index * MINUTE_MS),
      index === SHOWN_REMARKS ? `Look at ${UNBROKEN_PATH} first.` : `Remark ${index + 1}.`,
    ),
  );
  const ids = await seedAttempts(user.email, seeded);
  trackLoadFailures(page);

  await openDashboard(page);

  const items = remarkItems(page);
  await expect(items).toHaveCount(SHOWN_REMARKS);
  const expectedLinks = seeded
    .map((attempt, index) => deepLinkPath(attempt.lesson, ids[index] ?? "missing"))
    .slice(1)
    .reverse();
  const shownLinks = await items
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(shownLinks, "the five newest remarks, newest first, without the oldest").toEqual(
    expectedLinks,
  );
  await expectNoHorizontalScrollEverywhere(page, "the dashboard with five mentor remarks");
  await shootElementInThemes(page, remarksSection(page), shotsRoot(testInfo), "app-remarks-rows");
});
