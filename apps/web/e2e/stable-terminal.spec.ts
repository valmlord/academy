import { expect, test } from "@playwright/test";
import { filesToggleLabel, pageGuideTabLabel } from "../lib/copy";
import { useOwnBucket } from "./fixtures";
import { runningStatusPattern } from "./running-status";
import {
  hidingViolations,
  showScrollbars,
  WIDE_SIZE,
  waitForQuietTerminal,
} from "./stable-terminal";
import {
  attachCount,
  ENVIRONMENT_START_TIMEOUT_MS,
  environmentRegion,
  environmentStatus,
  expectOutputRow,
  pathOf,
  resizeFrames,
  terminalLessons,
  trackAttaches,
  waitForAttach,
} from "./terminal-page";

// E-stable: hiding, showing and covering parts of the practice page sends the shell no new size. A file of its own,
// because launch options are a worker option and stand at the top of a file. Only with E2E_TERMINAL=1 (D12).

test.skip(process.env.E2E_TERMINAL !== "1", "types into a terminal: set E2E_TERMINAL=1 (D12)");
// A workspace start (up to two minutes) before the steps, each of which waits a second.
test.setTimeout(240_000);
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const { stable: lesson } = await terminalLessons();
// Fewer mean a size taken from a frame that was not laid out.
const LEAST_COLS = 20;
const LEAST_ROWS = 5;

test("E-stable: hiding, showing and covering parts of the page sends the shell no new size", async ({
  page,
}) => {
  await useOwnBucket(page);
  trackAttaches(page);
  await page.setViewportSize(WIDE_SIZE);
  await page.goto(pathOf(lesson));
  await showScrollbars(page);

  await test.step("the hidden terminal attaches with its full size", async () => {
    await expect(
      environmentRegion(page).getByRole("tab", { name: pageGuideTabLabel, exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await waitForAttach(page, 0);
    await expect(environmentStatus(page)).toHaveText(runningStatusPattern(), {
      timeout: ENVIRONMENT_START_TIMEOUT_MS,
    });
    await waitForQuietTerminal(page);
  });
  const settled = resizeFrames(page).at(-1);
  if (settled === undefined) throw new Error("the page sent no terminal size after attaching");
  expect(settled.cols, "columns of a terminal never shown").toBeGreaterThan(LEAST_COLS);
  const settledCount = resizeFrames(page).length;
  // A ticket renewal attaches again and sends the size with it, so a red step with a changed count is the renewal's.
  const attached = attachCount(page);

  const violations = await hidingViolations(page);

  expect(
    { violations, attached: attachCount(page) },
    "steps that sent the shell a size, and the attaches so far",
  ).toEqual({ violations: [], attached });

  await test.step("back at the first size the shell has its first size again", async () => {
    await page.setViewportSize(WIDE_SIZE);
    await waitForQuietTerminal(page);
    expect(resizeFrames(page).at(-1)).toEqual(settled);
    const tooSmall = resizeFrames(page)
      .slice(settledCount)
      .filter(({ cols, rows }) => cols <= LEAST_COLS || rows <= LEAST_ROWS);
    expect(tooSmall, "sizes of a frame that was not laid out").toEqual([]);
    expect(attachCount(page), "the terminal did not attach again").toBe(attached);
  });

  await test.step("control: hiding the tree sends the shell more columns", async () => {
    await page.getByRole("button", { name: filesToggleLabel, exact: true }).click();
    await expect
      .poll(() => resizeFrames(page).at(-1)?.cols, { message: "columns without the tree" })
      .toBeGreaterThan(settled.cols);
  });

  await expectOutputRow(page, "echo stable-shell", "stable-shell");
  expect(attachCount(page), "the same shell answers").toBe(attached);
});
