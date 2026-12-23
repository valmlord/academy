import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checksTarReader } from "../../../src/checks/runner.js";
import { type CommandCheck, readCourseById } from "../../../src/course/lessons.js";
import { ChecksRefusedError } from "../../../src/errors.js";
import { FIXTURE_ROOT } from "../../support/course-root.js";
import { tarEntries } from "../../support/tar-fixture.js";

// U-tar: the real checks reader on a copy of the fixture lesson whose lesson.yaml gains a rubric check and whose
// checks/ holds the rubric beside other check material, so `only` comes from `rubricChecks`, never typed here.

const LESSON_DIR = "sample-course/01-basics/01-with-workspace";
const RUBRIC_FILE = "rubric-plan.md";
/** A check without `bugHunt`, as `mentorRun` builds for a rubric check: the reader then reads `checks/`. */
const MENTOR_CHECK: CommandCheck = { id: "plan-rubric", run: "unused", timeoutSec: 600 };

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "wks-checks-tar-"));
  await cp(FIXTURE_ROOT, root, { recursive: true });
  const lessonPath = join(root, LESSON_DIR);
  await writeFile(
    join(lessonPath, "lesson.yaml"),
    [
      "id: with-workspace",
      "title: A lesson with a workspace",
      "type: artifact",
      "outcomes:",
      "  - Edits the starter files.",
      "estimatedMinutes: 10",
      "status: draft",
      "workspace:",
      "  image: academy-workspace:dev",
      "  starter: starter",
      "checks:",
      `  - { id: verify, title: Verify, kind: command, run: 'sh "$ACADEMY_CHECKS_DIR/verify.sh"', timeoutSec: 30 }`,
      `  - { id: plan-rubric, title: Plan, kind: rubric, rubric: checks/${RUBRIC_FILE}, artifacts: [plan.md], passScore: 0.7 }`,
      "",
    ].join("\n"),
  );
  await writeFile(join(lessonPath, "checks", RUBRIC_FILE), "# rubric\n");
  await mkdir(join(lessonPath, "checks", "reference"));
  await writeFile(join(lessonPath, "checks", "reference", "key.json"), "{}\n");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** The rubric path exactly as the course reader gives it to the route. */
async function rubricOnly(): Promise<string> {
  const course = await readCourseById(root, "sample-course");
  const rubric = course?.lesson("sample-course", "with-workspace").rubricChecks[0]?.rubric;
  if (rubric === undefined) throw new Error("the fixture lesson has no rubric check");
  return rubric;
}

async function entryNames(tar: Buffer): Promise<string[]> {
  return (await tarEntries(tar)).map((entry) => entry.header.name);
}

describe("checksTarReader (U-tar)", () => {
  it("packs only the rubric file for the path rubricChecks gives", async () => {
    const only = await rubricOnly();

    const tar = await checksTarReader(root)(LESSON_DIR, MENTOR_CHECK, only, null);

    expect(only).toBe(`checks/${RUBRIC_FILE}`);
    expect(await entryNames(tar)).toEqual([RUBRIC_FILE]);
  });

  it("packs the whole checks directory for null", async () => {
    const tar = await checksTarReader(root)(LESSON_DIR, MENTOR_CHECK, null, null);

    expect(await entryNames(tar)).toEqual([
      "reference/",
      "reference/key.json",
      RUBRIC_FILE,
      "verify.sh",
    ]);
  });

  it("keeps a nested file's parent directory entries", async () => {
    const tar = await checksTarReader(root)(
      LESSON_DIR,
      MENTOR_CHECK,
      "checks/reference/key.json",
      null,
    );

    expect(await entryNames(tar)).toEqual(["reference/", "reference/key.json"]);
  });

  it.each([
    { name: "a file checks/ does not hold", only: "checks/absent.md" },
    { name: "a directory, not a file", only: "checks/reference" },
    { name: "a path outside checks/", only: RUBRIC_FILE },
  ])("refuses $name as missing and packs no tar", async ({ only }) => {
    const read = checksTarReader(root)(LESSON_DIR, MENTOR_CHECK, only, null);

    await expect(read).rejects.toBeInstanceOf(ChecksRefusedError);
    await expect(read).rejects.toMatchObject({
      path: `${LESSON_DIR}/${only}`,
      reason: "missing",
    });
  });
});

describe("checksTarReader with except (#39)", () => {
  const TASK = "checks/hidden-change/task.md";

  beforeEach(async () => {
    const checks = join(root, LESSON_DIR, "checks");
    await mkdir(join(checks, "hidden-change"));
    await writeFile(join(checks, "hidden-change", "task.md"), "the task\n");
    await writeFile(join(checks, "hidden-change", "notes.md"), "kept\n");
  });

  it("U-ht-7: leaves out the excepted task file and keeps its parent and every other file", async () => {
    const tar = await checksTarReader(root)(LESSON_DIR, MENTOR_CHECK, null, TASK);

    expect(await entryNames(tar)).toEqual([
      "hidden-change/",
      "hidden-change/notes.md",
      "reference/",
      "reference/key.json",
      RUBRIC_FILE,
      "verify.sh",
    ]);
  });

  it("refuses an except that names no file of checks/ as missing", async () => {
    const read = checksTarReader(root)(LESSON_DIR, MENTOR_CHECK, null, "checks/hidden-change");

    await expect(read).rejects.toMatchObject({
      path: `${LESSON_DIR}/checks/hidden-change`,
      reason: "missing",
    });
  });
});
