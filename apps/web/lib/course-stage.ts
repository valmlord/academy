// Stages course states inside one accepted web container (lib/stack-web-container.ts) for e2e/course-states.spec.ts
// and e2e/frame-states.spec.ts: a chmod records the path's mode first, a directory is made only where none exists,
// and a file is written only directly inside a directory this stage made, so undo puts back exactly what was there. A
// directory it made can be removed early, and only such a directory. Every docker call is an argument array; a path
// or a file's text reaches `sh -c` only as a positional argument, never inside the script.
// Erasable syntax only (no enum, namespace or parameter property), like its neighbour.

import { posix } from "node:path";
import { COURSE_DIR, type DockerRun } from "./stack-web-container";

// What busybox `stat -c %a` prints for a mode.
const OCTAL_MODE = /^[0-7]{3,4}$/;
const EXISTS = "yes";
const ABSENT = "no";

type StageOperation = "chmod" | "mkdir" | "write" | "restore" | "remove";

/*
 * The three errors below are never built with a cause and never quote a rejected docker call's error, the docker
 * command or its output, except a mode that passed the octal check: execFile's rejection message holds the whole
 * argv, which for a write holds the file's text, and the Playwright report prints a message and its cause.
 */

export class CourseStageRefusedError extends Error {
  constructor(operation: StageOperation, path: string, reason: string) {
    super(`the course stage refused to ${operation} ${path}: ${reason}`);
    this.name = "CourseStageRefusedError";
  }
}

/** One step in the container that failed or did not leave the state it was meant to. */
export class CourseStageStepError extends Error {
  readonly summary: string;

  constructor(operation: StageOperation, path: string, detail: string) {
    super(`the course stage could not ${operation} ${path}: ${detail}`);
    this.name = "CourseStageStepError";
    this.summary = `${operation} ${path} (${detail})`;
  }
}

export class CourseStageUndoError extends Error {
  constructor(failures: readonly string[]) {
    super(`the course stage could not undo: ${failures.join("; ")}`);
    this.name = "CourseStageUndoError";
  }
}

const DOCKER_FAILED = "docker exec failed";

function refuseOutsideCourseDir(operation: StageOperation, path: string): void {
  if (!path.startsWith(`${COURSE_DIR}/`) && path !== COURSE_DIR) {
    throw new CourseStageRefusedError(operation, path, `not under ${COURSE_DIR}`);
  }
  if (path.split("/").includes("..")) {
    throw new CourseStageRefusedError(operation, path, "holds a .. segment");
  }
}

function depthOf(path: string): number {
  return path.split("/").length;
}

export interface CourseStage {
  chmod(path: string, change: "a-r"): Promise<void>;
  makeDir(path: string): Promise<void>;
  writeFile(path: string, text: string): Promise<void>;
  restoreMode(path: string): Promise<void>;
  removeDir(path: string): Promise<void>;
  undo(): Promise<void>;
}

export function createCourseStage(containerId: string, docker: DockerRun): CourseStage {
  const modes = new Map<string, string>();
  const createdDirs: string[] = [];

  async function exec(
    operation: StageOperation,
    path: string,
    args: readonly string[],
  ): Promise<string> {
    try {
      return await docker(["exec", "-u", "0", containerId, ...args]);
    } catch {
      throw new CourseStageStepError(operation, path, DOCKER_FAILED);
    }
  }

  /** The mode as stat prints it, or undefined when that is not an octal mode. */
  async function modeOf(operation: StageOperation, path: string): Promise<string | undefined> {
    const mode = (await exec(operation, path, ["stat", "-c", "%a", path])).trim();
    return OCTAL_MODE.test(mode) ? mode : undefined;
  }

  async function exists(operation: StageOperation, path: string): Promise<boolean> {
    const answer = await exec(operation, path, [
      "sh",
      "-c",
      `if [ -e "$1" ]; then echo ${EXISTS}; else echo ${ABSENT}; fi`,
      "sh",
      path,
    ]);
    return answer.trim() !== ABSENT;
  }

  async function restore(path: string, mode: string): Promise<void> {
    await exec("restore", path, ["chmod", mode, path]);
    const found = await modeOf("restore", path);
    if (found === mode) return;
    const shown = found ?? "not an octal mode";
    throw new CourseStageStepError("restore", path, `recorded ${mode}, found ${shown}`);
  }

  async function remove(dir: string): Promise<void> {
    await exec("remove", dir, ["rm", "-rf", dir]);
    if (await exists("remove", dir)) throw new CourseStageStepError("remove", dir, "still there");
  }

  return {
    async chmod(path, change) {
      refuseOutsideCourseDir("chmod", path);
      if (!modes.has(path)) {
        const mode = await modeOf("chmod", path);
        if (mode === undefined) {
          throw new CourseStageRefusedError("chmod", path, "stat did not give an octal mode");
        }
        modes.set(path, mode);
      }
      await exec("chmod", path, ["chmod", change, path]);
    },
    async makeDir(path) {
      refuseOutsideCourseDir("mkdir", path);
      if (await exists("mkdir", path)) {
        throw new CourseStageRefusedError("mkdir", path, "it exists already");
      }
      await exec("mkdir", path, ["mkdir", path]);
      createdDirs.push(path);
    },
    async writeFile(path, text) {
      refuseOutsideCourseDir("write", path);
      // Directly inside, not anywhere below: a deeper parent would be a directory nobody recorded, so undo could
      // not show it removed only what the stage made.
      if (!createdDirs.includes(posix.dirname(path))) {
        throw new CourseStageRefusedError(
          "write",
          path,
          "not directly inside a directory this stage made",
        );
      }
      await exec("write", path, ["sh", "-c", 'printf %s "$1" > "$2"', "sh", text, path]);
    },
    async restoreMode(path) {
      const mode = modes.get(path);
      if (mode === undefined)
        throw new CourseStageRefusedError("restore", path, "no recorded mode");
      await restore(path, mode);
    },
    async removeDir(path) {
      if (!createdDirs.includes(path)) {
        throw new CourseStageRefusedError("remove", path, "not a directory this stage made");
      }
      await remove(path);
      // Gone with it: undo must not remove them again.
      const left = createdDirs.filter((dir) => dir !== path && !dir.startsWith(`${path}/`));
      createdDirs.length = 0;
      createdDirs.push(...left);
    },
    async undo() {
      const failures: string[] = [];
      const attempt = async (
        operation: StageOperation,
        path: string,
        step: () => Promise<void>,
      ) => {
        try {
          await step();
        } catch (error: unknown) {
          failures.push(
            error instanceof CourseStageStepError ? error.summary : `${operation} ${path}`,
          );
        }
      };
      for (const [path, mode] of [...modes].reverse()) {
        await attempt("restore", path, () => restore(path, mode));
      }
      // Deepest first, so each directory's own absence check means its own removal worked.
      const dirs = [...createdDirs].reverse().sort((a, b) => depthOf(b) - depthOf(a));
      for (const dir of dirs) await attempt("remove", dir, () => remove(dir));
      modes.clear();
      createdDirs.length = 0;
      if (failures.length > 0) throw new CourseStageUndoError(failures);
    },
  };
}
