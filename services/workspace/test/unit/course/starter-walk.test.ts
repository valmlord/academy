import { execFileSync } from "node:child_process";
import { cp, link, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readEveryCourse } from "../../../src/course/lessons.js";
import {
  MAX_STARTER_BYTES,
  MAX_STARTER_ENTRIES,
  resolveStarter,
  walkStarter,
} from "../../../src/course/starter.js";
import { StarterRefusedError, StarterTooLargeError } from "../../../src/errors.js";

const FIXTURE = fileURLToPath(new URL("../../fixtures/course", import.meta.url));
const REAL_COURSE = fileURLToPath(new URL("../../../../../course", import.meta.url));
const LESSON = "sample-course/01-basics/01-with-workspace";
// File system calls run on libuv's thread pool (4 threads by default), so a batch well above 4 keeps
// every thread busy. 64 also keeps the descriptors open at once far below 256, macOS's default soft
// `ulimit -n` (a platform default, not a measurement; hosts and CI may differ). The batch timings
// were measured in #157.
const FIXTURE_WRITE_BATCH = 64;

// For a host starved of CPU, not for slow tests: quiet, the guard takes about 0.1 s and the entry
// test about 0.14 s (88 YAML files and 40 starters, after #503). In #455's p15 run, reported in
// #493 (load 24-41, 10 cores, 44 YAML files and 37 starters), the guard hit the 5 s timeout, so
// its time under that load is at least 5 s; the entry test took 4,464 ms. In #106, on the course
// before #503, this file timed out at 5 s at load 8-54, and the full suite passed 6/6 at load
// 52-54 with --testTimeout=60000. 60 s is that gate's budget, not a model: nothing has run under
// load on today's course. A per-test timeout overrides --testTimeout, so a lower value here would
// tighten the local gate for these two tests.
const LOADED_HOST_TIMEOUT_MS = 60_000;

let root: string;
let starterPath: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "wks-walk-"));
  await cp(FIXTURE, root, { recursive: true });
  starterPath = join(root, LESSON, "starter");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function walk(): ReturnType<typeof walkStarter> {
  return walkStarter(await resolveStarter(root, LESSON, "starter"));
}

async function refusal(): Promise<StarterRefusedError> {
  try {
    await walk();
  } catch (error) {
    if (error instanceof StarterRefusedError) return error;
    throw error;
  }
  throw new Error("walkStarter accepted the starter");
}

async function tooLarge(): Promise<StarterTooLargeError> {
  try {
    await walk();
  } catch (error) {
    if (error instanceof StarterTooLargeError) return error;
    throw error;
  }
  throw new Error("walkStarter accepted the starter");
}

async function freshStarter(files: number): Promise<void> {
  await rm(starterPath, { recursive: true });
  await mkdir(starterPath);
  for (let start = 0; start < files; start += FIXTURE_WRITE_BATCH) {
    const end = Math.min(start + FIXTURE_WRITE_BATCH, files);
    const batch: Promise<void>[] = [];
    for (let index = start; index < end; index += 1) {
      batch.push(writeFile(join(starterPath, `f${index}`), ""));
    }
    await Promise.all(batch);
  }
}

describe("walkStarter", () => {
  it("walks in a stable order with dotfiles, each directory before its contents", async () => {
    const entries = await walk();

    expect(entries.map(({ rel, kind }) => `${kind} ${rel}`)).toEqual([
      "file .config-note",
      "file README.md",
      "directory src",
      "directory src/lib",
      "file src/lib/util.txt",
      "file src/main.sh",
    ]);
  });

  it("refuses a symlink inside the tree", async () => {
    await symlink("README.md", join(starterPath, "alias.md"));

    const error = await refusal();

    expect({ path: error.path, reason: error.reason }).toEqual({
      path: `${LESSON}/starter/alias.md`,
      reason: "symlink",
    });
  });

  it("refuses a hard link to a file in another lesson's checks/ as hard-link", async () => {
    const otherChecks = join(root, "sample-course/01-basics/03-other/checks");
    await mkdir(otherChecks, { recursive: true });
    await writeFile(join(otherChecks, "answer.sh"), "echo secret\n");
    await link(join(otherChecks, "answer.sh"), join(starterPath, "answer.sh"));

    const error = await refusal();

    expect({ path: error.path, reason: error.reason }).toEqual({
      path: `${LESSON}/starter/answer.sh`,
      reason: "hard-link",
    });
  });

  it("refuses a hard link to this lesson's grader material as grader-file", async () => {
    await link(join(root, LESSON, "quiz.yaml"), join(starterPath, "notes.yaml"));

    expect((await refusal()).reason).toBe("grader-file");
  });

  it("refuses a FIFO as special-file", async () => {
    execFileSync("mkfifo", [join(starterPath, "pipe")]);

    expect((await refusal()).reason).toBe("special-file");
  });

  it(`accepts ${MAX_STARTER_ENTRIES} entries and refuses one more`, {
    timeout: LOADED_HOST_TIMEOUT_MS,
  }, async () => {
    await freshStarter(MAX_STARTER_ENTRIES);
    expect(await walk()).toHaveLength(MAX_STARTER_ENTRIES);

    await writeFile(join(starterPath, "one-more"), "");

    expect((await tooLarge()).limit).toBe(`${MAX_STARTER_ENTRIES} entries`);
  });

  it("refuses a starter over the byte cap from lstat sizes, before reading", async () => {
    await truncate(join(starterPath, "README.md"), MAX_STARTER_BYTES + 1);

    expect((await tooLarge()).limit).toBe(`${MAX_STARTER_BYTES} bytes`);
  });
});

describe("real course guard", () => {
  it("reads every course of the root and walks every starter without a refusal", {
    timeout: LOADED_HOST_TIMEOUT_MS,
  }, async () => {
    const every = await readEveryCourse(REAL_COURSE);
    if (every.kind === "root-failure") throw every.error;
    const failures = every.courses.flatMap((listed) =>
      listed.kind === "course-failure" ? [listed.error.message] : [],
    );
    expect(failures).toEqual([]);
    const withWorkspace = every.courses
      .flatMap((listed) => (listed.kind === "course" ? listed.lessons.all() : []))
      .filter((lesson) => lesson.workspace !== null);

    expect(withWorkspace.length).toBeGreaterThan(0);
    // One lesson after another, resolving and walking the starters took up to 2.2 s under the
    // combined load. Overlapping the lessons lets libuv's pool (four threads by default) serve four
    // calls at once; each walk itself stays sequential.
    const walked = await Promise.all(
      withWorkspace.map(async (lesson) => {
        const starter = lesson.workspace?.starter ?? "";
        const entries = await walkStarter(
          await resolveStarter(REAL_COURSE, lesson.lessonDir, starter),
        );
        return { lessonDir: lesson.lessonDir, count: entries.length };
      }),
    );
    for (const { lessonDir, count } of walked) {
      expect(count, lessonDir).toBeGreaterThan(0);
    }
  });
});
