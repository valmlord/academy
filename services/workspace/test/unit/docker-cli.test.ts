import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DockerCliError, docker } from "../integration/docker-cli.js";

// PATH is the temp dir alone, never prepended: a missing or mistyped fake then cannot fall through to the
// real docker CLI and reach the owner's daemon, and an empty dir is how the "cannot be started" case is made.
let savedPath: string | undefined;
let dir: string | undefined;

beforeEach(async () => {
  savedPath = process.env.PATH;
  dir = await mkdtemp(join(tmpdir(), "wks-docker-cli-"));
  process.env.PATH = dir;
});

afterEach(async () => {
  if (savedPath === undefined) delete process.env.PATH;
  else process.env.PATH = savedPath;
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

async function writeFakeDocker(body: string): Promise<void> {
  if (dir === undefined) return expect.fail("beforeEach made no temp dir for the fake docker");
  const path = join(dir, "docker");
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
}

async function dockerFailure(args: readonly string[]): Promise<DockerCliError> {
  try {
    await docker(args);
  } catch (error: unknown) {
    if (error instanceof DockerCliError) return error;
    throw error;
  }
  return expect.fail(`docker ${args.join(" ")} resolved, expected a DockerCliError`);
}

describe("docker", () => {
  it("carries the exit code of a docker command that exits non-zero", async () => {
    await writeFakeDocker("echo boom >&2; exit 7");

    const failure = await dockerFailure(["ps", "-a"]);

    expect(failure.exitCode).toBe(7);
  });

  it("prints the exit code and the trimmed stderr in the message", async () => {
    await writeFakeDocker("echo boom >&2; exit 7");

    const failure = await dockerFailure(["ps", "-a"]);

    expect(failure.message).toBe("docker ps -a failed with exit code 7: boom");
  });

  it("keeps the CLI's raw stderr untrimmed", async () => {
    await writeFakeDocker("echo boom >&2; exit 7");

    const failure = await dockerFailure(["ps", "-a"]);

    expect(failure.stderr).toBe("boom\n");
  });

  it("prints the exit code when the CLI writes nothing to stderr", async () => {
    await writeFakeDocker("exit 125");

    const failure = await dockerFailure(["exec", "abc", "true"]);

    expect(failure.message).toBe("docker exec abc true failed with exit code 125: ");
  });

  it("has no exit code when the docker binary cannot be started", async () => {
    const args = ["version"];

    const failure = await dockerFailure(args);

    expect(failure.exitCode).toBeNull();
  });

  it("does not mention an exit code when the docker binary cannot be started", async () => {
    const args = ["version"];

    const failure = await dockerFailure(args);

    expect(failure.message).toBe("docker version failed: ");
  });
});
