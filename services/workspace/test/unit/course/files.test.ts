import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  openWalkedFile,
  readCourseFile,
  type WalkedFileIdentity,
} from "../../../src/course/files.js";
import { parseYamlFile } from "../../../src/course/yaml.js";
import { CourseFileError } from "../../../src/errors.js";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "wks-files-"));
  await mkdir(join(root, "real", "lesson"), { recursive: true });
  await writeFile(join(root, "real", "lesson", "lesson.yaml"), "id: one\n");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function refusal(rel: string, base: string = root): Promise<CourseFileError> {
  try {
    await readCourseFile(base, rel);
  } catch (error) {
    if (error instanceof CourseFileError) return error;
    throw error;
  }
  throw new Error(`readCourseFile accepted ${rel}`);
}

const ALIAS_REASON = "invalid YAML: alias cannot be resolved (unknown anchor or too many aliases)";

function yamlRefusal(text: string): CourseFileError {
  try {
    parseYamlFile(text, "x.yaml");
  } catch (error: unknown) {
    if (error instanceof CourseFileError) return error;
    throw error;
  }
  throw new Error("parseYamlFile accepted the text");
}

/** An anchored scalar and a flow list of `count` aliases to it, the input for the alias limit. */
function aliasList(count: number): string {
  return `a: &a 1\nl: [${Array.from({ length: count }, () => "*a").join(", ")}]\n`;
}

describe("readCourseFile", () => {
  it("reads a regular file below the root", async () => {
    await expect(readCourseFile(root, "real/lesson/lesson.yaml")).resolves.toBe("id: one\n");
  });

  it("refuses a symlinked directory segment, naming that segment", async () => {
    await symlink(join(root, "real"), join(root, "link"));

    const error = await refusal("link/lesson/lesson.yaml");

    expect({ file: error.file, reason: error.reason }).toEqual({ file: "link", reason: "symlink" });
  });

  it("refuses a symlink deeper below the root", async () => {
    await symlink(join(root, "real", "lesson"), join(root, "real", "alias"));

    const error = await refusal("real/alias/lesson.yaml");

    expect({ file: error.file, reason: error.reason }).toEqual({
      file: "real/alias",
      reason: "symlink",
    });
  });

  it("refuses a symlinked file", async () => {
    await symlink(join(root, "real", "lesson", "lesson.yaml"), join(root, "real", "linked.yaml"));

    expect((await refusal("real/linked.yaml")).reason).toBe("symlink");
  });

  it("refuses a FIFO as a non-regular file without opening it", async () => {
    execFileSync("mkfifo", [join(root, "real", "pipe.yaml")]);

    expect((await refusal("real/pipe.yaml")).reason).toBe("not-a-regular-file");
  });

  it("refuses a directory as a non-regular file", async () => {
    expect((await refusal("real/lesson")).reason).toBe("not-a-regular-file");
  });

  it("names a missing file relative to the root, never the absolute path", async () => {
    const error = await refusal("real/lesson/missing.yaml");

    expect({ file: error.file, reason: error.reason }).toEqual({
      file: "real/lesson/missing.yaml",
      reason: "missing",
    });
    expect(error.message).not.toContain(root);
  });

  it("names a missing root as .", async () => {
    const error = await refusal("course.yaml", join(root, "absent"));

    expect({ file: error.file, reason: error.reason }).toEqual({ file: ".", reason: "missing" });
  });

  it.each(["../outside.yaml", "real/./lesson/lesson.yaml", "real//lesson.yaml", ""])(
    "refuses the path %j as invalid",
    async (rel) => {
      expect((await refusal(rel)).reason).toBe("invalid-path");
    },
  );
});

/** Far longer than an open that does not wait, far shorter than the test's own limit. */
const OPEN_LIMIT_MS = 1_000;

/** The reason `openWalkedFile` refuses `path` with, or `opened` after closing the handle it returned. */
async function openOutcome(path: string, identity: WalkedFileIdentity): Promise<string> {
  try {
    const handle = await openWalkedFile(path, identity, (reason) => {
      throw new CourseFileError("walked", reason);
    });
    await handle.close();
    return "opened";
  } catch (error: unknown) {
    if (error instanceof CourseFileError) return error.reason;
    throw error;
  }
}

describe("openWalkedFile", () => {
  let path = "";
  let identity: WalkedFileIdentity;

  beforeEach(async () => {
    path = join(root, "real", "lesson", "lesson.yaml");
    const { dev, ino, size } = await lstat(path, { bigint: true });
    identity = { dev, ino, size: Number(size) };
  });

  it("U-open-swap: refuses a file replaced by another of the same size", async () => {
    const other = join(root, "other.yaml");
    await writeFile(other, "id: two\n");
    await rename(other, path);

    expect(await openOutcome(path, identity)).toBe("changed-during-read");
  });

  it("U-open-gone: names a deleted file missing", async () => {
    await rm(path);

    expect(await openOutcome(path, identity)).toBe("missing");
  });

  it("U-open-link: names a link symlink", async () => {
    const target = join(root, "target.yaml");
    await rename(path, target);
    await symlink(target, path);

    expect(await openOutcome(path, identity)).toBe("symlink");
  });

  it("U-open-fifo: refuses a FIFO swapped in without waiting for a writer", async () => {
    await rm(path);
    execFileSync("mkfifo", [path]);

    try {
      const outcome = await Promise.race([
        openOutcome(path, identity),
        sleep(OPEN_LIMIT_MS, "still waiting"),
      ]);

      expect(outcome).toBe("changed-during-read");
    } finally {
      // Opening the write side frees an open that does wait; left blocked, it would keep the worker alive.
      const writer = await open(path, constants.O_RDWR | constants.O_NONBLOCK);
      await writer.close();
    }
  });
});

describe("parseYamlFile", () => {
  it("returns the parsed value", () => {
    expect(parseYamlFile("id: one\nlist: [a, b]\n", "x.yaml")).toEqual({
      id: "one",
      list: ["a", "b"],
    });
  });

  it("fails closed on a warning, naming the line and never the source text", () => {
    const text = "id: one\nsecret-canary: !unknown-tag value\n";

    expect(() => parseYamlFile(text, "x.yaml")).toThrow(
      new CourseFileError("x.yaml", "invalid YAML at line 2"),
    );
  });

  it("fails on a second document", () => {
    expect(() => parseYamlFile("id: one\n---\nid: two\n", "x.yaml")).toThrow(CourseFileError);
  });

  it("refuses an alias without an anchor with a fixed reason and no library text", () => {
    const error = yamlRefusal("id: one\nref: *CANARY-ALIAS\n");

    expect({ file: error.file, reason: error.reason }).toEqual({
      file: "x.yaml",
      reason: ALIAS_REASON,
    });
    expect(inspect(error)).not.toContain("CANARY");
  });

  it("refuses one hundred aliases to one anchor", () => {
    expect(yamlRefusal(aliasList(100)).reason).toBe(ALIAS_REASON);
  });

  it("accepts ninety-nine aliases to one anchor", () => {
    expect(parseYamlFile(aliasList(99), "x.yaml")).toEqual({
      a: 1,
      l: Array.from({ length: 99 }, () => 1),
    });
  });

  it("refuses a YAML 1.1 merge key without a map source with a fixed reason", () => {
    const error = yamlRefusal("%YAML 1.1\n---\nid: one\nm:\n  <<: 5\n");

    expect(error.reason).toBe("invalid YAML: document cannot be converted to a value");
    expect(inspect(error)).not.toContain("Merge sources");
  });
});
