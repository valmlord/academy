import { describe, expect, it } from "vitest";
import { DockerEngine } from "../../src/docker/engine.js";
import { ensureVolume } from "../../src/docker/objects.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import { WorkspaceIdentityMismatchError, WorkspaceNotFoundError } from "../../src/errors.js";
import {
  type WorkspaceKey,
  workspaceId,
  workspaceLabels,
  workspaceNames,
} from "../../src/identity.js";
import { bytesOf, tarEntries } from "../support/tar-fixture.js";
import { createIdleContainer, docker, dockerResult } from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT, fixtureSpec, TEST_LIMITS } from "./fixtures.js";
import { runLabels, useTestInstance } from "./harness.js";

// The archive read of the agent CLI's session tree (ADR-0013 item 3) against a real daemon: what Docker puts in the
// tar and how the runtime maps each workspace state to an outcome.

const { runId, instance } = useTestInstance("transcripts.int.test.ts");

const key: WorkspaceKey = {
  userId: "transcripts-user",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const otherKey: WorkspaceKey = { ...key, userId: "transcripts-other" };
const PROJECTS = "/workspace/home/.claude/projects";
const PROJECT = "-workspace-home-work";
const U1 = "7d1a3c5e-0f2b-4a6c-9e8d-1b3f5a7c9e01";
const U2 = "7d1a3c5e-0f2b-4a6c-9e8d-1b3f5a7c9e02";
const U3 = "7d1a3c5e-0f2b-4a6c-9e8d-1b3f5a7c9e03";
const U4 = "7d1a3c5e-0f2b-4a6c-9e8d-1b3f5a7c9e04";
const LINES =
  '{"type":"fixture","text":"synthetic line 1"}\n{"type":"fixture","text":"synthetic line 2"}\n';
const OLD_MTIME = "2020-01-01T00:00:00.000Z";
const LEARNER = 1000;

const LEARNER_FIXTURE = [
  `D=${PROJECTS}/${PROJECT}`,
  'mkdir -p "$D"',
  `printf '%s' '${LINES}' > "$D/${U1}.jsonl"`,
  `printf 'x' > "$D/${U2}.jsonl"`,
  `touch -t 202001010000.00 "$D/${U2}.jsonl"`,
  `ln -s /etc/hostname "$D/${U3}.jsonl"`,
].join(" && ");
const ROOT_FIXTURE = `printf 'x' > ${PROJECTS}/${PROJECT}/${U4}.jsonl`;

function newRuntime(engine: DockerEngine): DockerRuntime {
  return new DockerRuntime({
    engine,
    instance,
    courseRoot: FIXTURE_COURSE_ROOT,
    limits: TEST_LIMITS,
    agentApiKey: null,
  });
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

async function runningContainer(runtime: DockerRuntime): Promise<string> {
  const result = await runtime.ensureRunning(fixtureSpec(key));
  const id = result.workspace.containerId;
  if (id === null) throw new Error("ensureRunning returned no container");
  return id;
}

describe("DockerRuntime.openProjectsArchive", () => {
  it("reads the session tree of a stopped workspace with owners, mtimes and a symlink entry as on disk", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    await docker(["exec", "-u", "1000:1000", id, "sh", "-c", LEARNER_FIXTURE]);
    // The container drops every capability, so root writes into the uid-1000 directory only when privileged.
    await docker(["exec", "--privileged", "-u", "0:0", id, "sh", "-c", ROOT_FIXTURE]);
    await runtime.stop(key);
    expect((await runtime.inspect(key))?.state).toBe("stopped");

    const archive = await runtime.openProjectsArchive(key);

    if (archive.kind !== "archive") throw new Error(`expected an archive, got ${archive.kind}`);
    const entries = await tarEntries(await bytesOf(archive.stream));
    const listed = entries
      .map(({ header }) => [header.name, header.type, header.uid])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const dir = `projects/${PROJECT}`;
    expect(listed).toEqual(
      [
        ["projects/", "directory", LEARNER],
        [`${dir}/`, "directory", LEARNER],
        [`${dir}/${U1}.jsonl`, "file", LEARNER],
        [`${dir}/${U2}.jsonl`, "file", LEARNER],
        [`${dir}/${U3}.jsonl`, "symlink", LEARNER],
        [`${dir}/${U4}.jsonl`, "file", 0],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    const byName = new Map(entries.map((entry) => [entry.header.name, entry]));
    expect(byName.get(`${dir}/${U3}.jsonl`)?.header).toMatchObject({
      linkname: "/etc/hostname",
      size: 0,
    });
    expect(byName.get(`${dir}/${U1}.jsonl`)?.content.toString()).toBe(LINES);
    expect(byName.get(`${dir}/${U2}.jsonl`)?.header.mtime.toISOString()).toBe(OLD_MTIME);
    expect(archive.error()).toBeUndefined();
  });

  it("answers no-projects for a workspace without the session tree", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    expect((await dockerResult(["exec", id, "test", "-d", "/workspace/home"])).exitCode).toBe(0);
    expect((await runtime.inspect(key))?.containerId).toBe(id);

    const archive = await runtime.openProjectsArchive(key);

    expect(archive).toEqual({ kind: "no-projects" });
  });

  it("reads a container that does not exist as null", async () => {
    const engine = new DockerEngine();

    expect(await engine.getArchive(`wks-${instance}-absent`, PROJECTS)).toBeNull();
  });

  it("answers no-container for a workspace that has only its volume", async () => {
    const engine = new DockerEngine();
    await ensureVolume(engine, instance, key);

    expect(await newRuntime(engine).openProjectsArchive(key)).toEqual({ kind: "no-container" });
  });

  it("refuses a workspace with neither object", async () => {
    const failure = await rejectionOf(newRuntime(new DockerEngine()).openProjectsArchive(key));

    expect(failure).toBeInstanceOf(WorkspaceNotFoundError);
  });

  it("refuses a container under the key's name that carries another key's labels, without reading it", async () => {
    const names = workspaceNames(instance, workspaceId(instance, key));
    await createIdleContainer(names.container, {
      ...workspaceLabels(instance, otherKey, "container"),
      ...runLabels(runId),
    });

    const failure = await rejectionOf(newRuntime(new DockerEngine()).openProjectsArchive(key));

    expect(failure).toBeInstanceOf(WorkspaceIdentityMismatchError);
  });
});
