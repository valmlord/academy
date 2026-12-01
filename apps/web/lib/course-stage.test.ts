// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  CourseStageRefusedError,
  CourseStageStepError,
  CourseStageUndoError,
  createCourseStage,
} from "./course-stage";
import type { DockerRun } from "./stack-web-container";

const ID = "0123456789abcdef".repeat(4);
const ROOT = "/app/course";
const COURSE_FILE = "/app/course/ai/course.yaml";
const STAGED = "/app/course/zzz-empty-course";
const NESTED = `${STAGED}/00-planned-module`;
const SENTINEL_TEXT = "sentinel-text-255";

class DockerFailedError extends Error {
  constructor(args: readonly string[]) {
    // execFile's own message has this shape: the whole argv, then what docker printed.
    super(`Command failed: docker ${args.join(" ")}\nError response from daemon`);
    this.name = "DockerFailedError";
  }
}

interface FakeDocker {
  run: DockerRun;
  calls: string[][];
  /** The mode `stat` answers per path, changed by chmod. */
  modes: Map<string, string>;
  existing: Set<string>;
  /** A chmod to an octal mode of these paths does not take: their mode stays. */
  stuck: Set<string>;
  /** Commands (as `commands` renders them) that docker rejects. */
  rejected: Set<string>;
}

function withoutRead(mode = ""): string {
  return [...mode].map((digit) => String(Number(digit) & 3)).join("");
}

/** One call without the `exec -u 0 <id>` prefix; the two `sh -c` scripts are named by what they do. */
function rendered(args: readonly string[]): string {
  const command = args.slice(4);
  const [program, , script] = command;
  const path = command.at(-1) ?? "";
  if (program === "sh" && script?.includes("[ -e")) return `exists ${path}`;
  if (program === "sh" && script?.includes("printf")) return `write ${path}`;
  return command.join(" ");
}

function fakeDocker(modes: Record<string, string>, existing: string[] = []): FakeDocker {
  const fake: FakeDocker = {
    calls: [],
    modes: new Map(Object.entries(modes)),
    existing: new Set(existing),
    stuck: new Set(),
    rejected: new Set(),
    run: async (args) => {
      fake.calls.push([...args]);
      const command = rendered(args);
      if (fake.rejected.has(command)) throw new DockerFailedError(args);
      const [verb = "", ...rest] = command.split(" ");
      const path = rest.at(-1) ?? "";
      const change = rest[0] ?? "";
      if (verb === "stat") return `${fake.modes.get(path) ?? ""}\n`;
      if (verb === "exists") return fake.existing.has(path) ? "yes\n" : "no\n";
      if (verb === "chmod" && change === "a-r")
        fake.modes.set(path, withoutRead(fake.modes.get(path)));
      if (verb === "chmod" && /^[0-7]+$/.test(change) && !fake.stuck.has(path))
        fake.modes.set(path, change);
      if (verb === "mkdir") fake.existing.add(path);
      // rm -rf takes everything below the path too.
      if (verb === "rm") {
        for (const entry of fake.existing) {
          if (entry === path || entry.startsWith(`${path}/`)) fake.existing.delete(entry);
        }
      }
      return "";
    },
  };
  return fake;
}

function commands(fake: FakeDocker): string[] {
  return fake.calls.map(rendered);
}

describe("the course stage", () => {
  it("records the mode with stat before the chmod, and undo chmods that mode back and verifies it", async () => {
    const fake = fakeDocker({ [ROOT]: "755" });
    const stage = createCourseStage(ID, fake.run);

    await stage.chmod(ROOT, "a-r");
    await stage.undo();

    expect(commands(fake)).toEqual([
      `stat -c %a ${ROOT}`,
      `chmod a-r ${ROOT}`,
      `chmod 755 ${ROOT}`,
      `stat -c %a ${ROOT}`,
    ]);
    expect(fake.calls.every((args) => args.slice(0, 4).join(" ") === `exec -u 0 ${ID}`)).toBe(true);
  });

  it("restores modes in reverse order, then removes the nested directory before its parent and checks each is gone", async () => {
    const fake = fakeDocker({ [ROOT]: "755", [COURSE_FILE]: "644" });
    const stage = createCourseStage(ID, fake.run);
    await stage.chmod(COURSE_FILE, "a-r");
    await stage.makeDir(STAGED);
    await stage.makeDir(NESTED);
    await stage.chmod(ROOT, "a-r");
    fake.calls.length = 0;

    await stage.undo();

    expect(commands(fake).filter((command) => !command.startsWith("stat"))).toEqual([
      `chmod 755 ${ROOT}`,
      `chmod 644 ${COURSE_FILE}`,
      `rm -rf ${NESTED}`,
      `exists ${NESTED}`,
      `rm -rf ${STAGED}`,
      `exists ${STAGED}`,
    ]);
    expect(fake.existing.has(NESTED)).toBe(false);
    expect(fake.existing.has(STAGED)).toBe(false);
  });

  it("throws one CourseStageUndoError naming the path whose mode differs, after every other step", async () => {
    const fake = fakeDocker({ [ROOT]: "755", [COURSE_FILE]: "644" });
    const stage = createCourseStage(ID, fake.run);
    await stage.chmod(ROOT, "a-r");
    await stage.chmod(COURSE_FILE, "a-r");
    await stage.makeDir(STAGED);
    fake.stuck.add(COURSE_FILE);

    const undone = stage.undo();

    await expect(undone).rejects.toThrow(CourseStageUndoError);
    await expect(undone).rejects.toThrow(
      `could not undo: restore ${COURSE_FILE} (recorded 644, found 200)`,
    );
    expect(fake.modes.get(ROOT)).toBe("755");
    expect(fake.existing.has(STAGED)).toBe(false);
  });

  it("removes a directory it made, nested ones included, checks it is gone, and undo does not remove it again", async () => {
    const fake = fakeDocker({});
    const stage = createCourseStage(ID, fake.run);
    await stage.makeDir(STAGED);
    await stage.makeDir(NESTED);
    fake.calls.length = 0;

    await stage.removeDir(STAGED);
    await stage.undo();

    expect(commands(fake)).toEqual([`rm -rf ${STAGED}`, `exists ${STAGED}`]);
    expect(fake.existing.has(NESTED)).toBe(false);
  });

  it("refuses to remove a directory it did not make, with no docker call", async () => {
    const fake = fakeDocker({}, [`${ROOT}/x`]);
    const stage = createCourseStage(ID, fake.run);

    await expect(stage.removeDir(`${ROOT}/x`)).rejects.toThrow(CourseStageRefusedError);

    expect(fake.calls).toEqual([]);
    expect(fake.existing.has(`${ROOT}/x`)).toBe(true);
  });

  it("refuses to make a directory that exists, with no mkdir call, and undo leaves it", async () => {
    const fake = fakeDocker({}, [STAGED]);
    const stage = createCourseStage(ID, fake.run);

    await expect(stage.makeDir(STAGED)).rejects.toThrow(CourseStageRefusedError);
    await stage.undo();

    expect(commands(fake)).toEqual([`exists ${STAGED}`]);
    expect(fake.existing.has(STAGED)).toBe(true);
  });

  it.each([
    { path: "/app/course-other/x", operation: "chmod", made: [] },
    { path: "/app/other", operation: "chmod", made: [] },
    { path: "/app/course/../etc", operation: "chmod", made: [] },
    { path: "/app/course-other", operation: "makeDir", made: [] },
    { path: COURSE_FILE, operation: "writeFile", made: [] },
    { path: `${NESTED}/x/y`, operation: "writeFile", made: [STAGED, NESTED] },
  ] as const)(
    "refuses $operation of $path before any docker call",
    async ({ path, operation, made }) => {
      const fake = fakeDocker({ [path]: "644" });
      const stage = createCourseStage(ID, fake.run);
      for (const dir of made) await stage.makeDir(dir);
      fake.calls.length = 0;

      const call =
        operation === "chmod"
          ? stage.chmod(path, "a-r")
          : operation === "makeDir"
            ? stage.makeDir(path)
            : stage.writeFile(path, "id: x\n");

      await expect(call).rejects.toThrow(CourseStageRefusedError);
      expect(fake.calls).toEqual([]);
    },
  );

  it("refuses a stat answer that is not an octal mode, with no chmod call", async () => {
    const fake = fakeDocker({ [ROOT]: "drwxr-xr-x" });
    const stage = createCourseStage(ID, fake.run);

    await expect(stage.chmod(ROOT, "a-r")).rejects.toThrow(CourseStageRefusedError);

    expect(commands(fake).some((command) => command.startsWith("chmod"))).toBe(false);
  });

  it("reports a rejected write by operation and path, without the file's text, the docker command or a cause", async () => {
    const fake = fakeDocker({});
    const stage = createCourseStage(ID, fake.run);
    await stage.makeDir(STAGED);
    fake.rejected.add(`write ${STAGED}/course.yaml`);

    const outcome = await stage
      .writeFile(`${STAGED}/course.yaml`, `title: ${SENTINEL_TEXT}\n`)
      .then(
        () => new Error("expected the write to reject"),
        (reason: unknown) => reason,
      );

    if (!(outcome instanceof CourseStageStepError)) throw outcome;
    const { message, cause } = outcome;
    expect(message).toBe(
      `the course stage could not write ${STAGED}/course.yaml: docker exec failed`,
    );
    expect(message).not.toContain(SENTINEL_TEXT);
    expect(message).not.toContain("printf");
    expect(cause).toBeUndefined();
  });
});
