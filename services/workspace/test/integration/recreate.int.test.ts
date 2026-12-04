import { describe, expect, it } from "vitest";
import type { WorkspaceLimits } from "../../src/config.js";
import { DockerEngine } from "../../src/docker/engine.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import {
  buildContainerSpec,
  type ContainerSpecInput,
  containerSpecDigest,
} from "../../src/docker/spec.js";
import { ImageMissingError, WorkspaceIdentityMismatchError } from "../../src/errors.js";
import {
  instanceNetworkName,
  LABEL,
  LEARNER_GID,
  LEARNER_HOME,
  LEARNER_UID,
  networkLabels,
  SPEC_LABEL,
  WORK_DIR,
  type WorkspaceKey,
  workspaceId,
  workspaceLabels,
  workspaceNames,
} from "../../src/identity.js";
import type { WorkspaceSpec } from "../../src/runtime.js";
import {
  createIdleContainer,
  createNetwork,
  docker,
  inspectObject,
  listObjects,
  networkExists,
  TEST_IMAGE,
} from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT, fixtureSpec, STOP_SECONDS, TEST_LIMITS } from "./fixtures.js";
import {
  onCleanup,
  removeTestObject,
  runLabels,
  TestHarnessError,
  useTestInstance,
} from "./harness.js";

// Re-create level (ADR-0002 item 5 as amended by #92): an ensure that finds the workspace's container not running
// replaces it when its spec or image differs, keeping the volume and the learner's files. Files are read inside the
// container as the learner (uid 1000).

const { runId, instance } = useTestInstance("recreate.int.test.ts");

const OTHER_LIMITS: WorkspaceLimits = { ...TEST_LIMITS, memoryBytes: 2 * TEST_LIMITS.memoryBytes };
/** A file of the fixture starter: a changed starter file shows an extra starter copy. */
const CHANGED_FILE = "README.md";
const CHANGED_CONTENT = "changed by the learner\n";

const key: WorkspaceKey = {
  userId: "recreate-user",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const otherKey: WorkspaceKey = { ...key, userId: "recreate-other-user" };
const names = workspaceNames(instance, workspaceId(instance, key));
const spec: WorkspaceSpec = fixtureSpec(key);
const specInput: ContainerSpecInput = {
  image: TEST_IMAGE,
  instance,
  key,
  names,
  limits: TEST_LIMITS,
};

function newRuntime(engine: DockerEngine, limits: WorkspaceLimits = TEST_LIMITS): DockerRuntime {
  return new DockerRuntime({
    engine,
    instance,
    courseRoot: FIXTURE_COURSE_ROOT,
    limits,
    agentApiKey: null,
  });
}

// learnerExec, changeWorkFile and readWorkFile repeat runtime.int.test.ts's, which #92 leaves untouched.
function learnerExec(containerId: string, command: readonly string[]): Promise<string> {
  return docker(["exec", "-u", `${LEARNER_UID}:${LEARNER_GID}`, containerId, ...command]);
}

async function changeWorkFile(containerId: string): Promise<void> {
  const path = `${WORK_DIR}/${CHANGED_FILE}`;
  await learnerExec(containerId, [
    "sh",
    "-c",
    `printf '%s' "$1" > "$2"`,
    "sh",
    CHANGED_CONTENT,
    path,
  ]);
}

function readWorkFile(containerId: string): Promise<string> {
  return learnerExec(containerId, ["cat", `${WORK_DIR}/${CHANGED_FILE}`]);
}

async function volumeCreatedAtMs(): Promise<number | undefined> {
  return (await inspectObject("volume", names.volume))?.createdAtMs;
}

async function containerCount(): Promise<number> {
  return (await listObjects("container", [`label=${LABEL.instance}=${instance}`])).length;
}

function idOf(result: { workspace: { containerId: string | null } }): string {
  return result.workspace.containerId ?? "";
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

/** The names of the networks a container is attached to, sorted. */
async function networksOf(containerId: string): Promise<string[]> {
  const template = "{{range $name, $settings := .NetworkSettings.Networks}}{{$name}} {{end}}";
  const output = await docker([
    "inspect",
    "--type",
    "container",
    "--format",
    template,
    containerId,
  ]);
  return output
    .split(" ")
    .filter((name) => name.trim() !== "")
    .sort();
}

/** The image Ids of the CLI's `image ls -q`, empty when the reference names no image. */
async function imageIdsOf(reference: string): Promise<string> {
  return (await docker(["image", "ls", "-q", reference])).trim();
}

describe("DockerRuntime.ensureRunning re-creates a workspace that is not running", () => {
  it("I-recreate-limits: re-creates a stopped workspace whose limits changed, keeping the volume and the learner's file", async () => {
    const engine = new DockerEngine();
    const first = await newRuntime(engine, OTHER_LIMITS).ensureRunning(spec);
    const firstId = idOf(first);
    await changeWorkFile(firstId);
    await engine.stopContainer(firstId, STOP_SECONDS);
    const volumeBefore = await volumeCreatedAtMs();

    const result = await newRuntime(engine).ensureRunning(spec);
    const id = idOf(result);

    expect(id).not.toBe(firstId);
    expect(await engine.inspectContainer(firstId)).toBeNull();
    expect({ outcome: result.outcome, recreated: result.recreated }).toEqual({
      outcome: "started",
      recreated: "spec",
    });
    expect(await readWorkFile(id)).toBe(CHANGED_CONTENT);
    expect(await volumeCreatedAtMs()).toBe(volumeBefore);
    expect(await containerCount()).toBe(1);
    const container = await engine.inspectContainer(id);
    expect(container?.HostConfig.Memory).toBe(TEST_LIMITS.memoryBytes);
    expect(container?.Config.Labels[SPEC_LABEL]).toBe(containerSpecDigest(specInput));
  });

  it("I-recreate-unlabelled: re-creates a stopped container made without the spec label (the pre-#92 shape)", async () => {
    const engine = new DockerEngine();
    const runtime = newRuntime(engine);
    const first = await runtime.ensureRunning(spec);
    await changeWorkFile(idOf(first));
    await engine.stopContainer(idOf(first), STOP_SECONDS);
    await removeTestObject("container", idOf(first));
    const current = buildContainerSpec(specInput);
    const labels = Object.fromEntries(
      Object.entries(current.Labels).filter(([labelKey]) => labelKey !== SPEC_LABEL),
    );
    const unlabelledId = await engine.createContainer(names.container, {
      ...current,
      Labels: labels,
    });
    await engine.startContainer(unlabelledId);
    await engine.stopContainer(unlabelledId, STOP_SECONDS);
    const volumeBefore = await volumeCreatedAtMs();

    const result = await runtime.ensureRunning(spec);
    const id = idOf(result);

    expect(id).not.toBe(unlabelledId);
    expect(result.recreated).toBe("spec");
    expect(await readWorkFile(id)).toBe(CHANGED_CONTENT);
    expect(await volumeCreatedAtMs()).toBe(volumeBefore);
    expect(await containerCount()).toBe(1);
  });

  it("I-migrate: re-creates a stopped pre-#293 workspace on the internal network, keeping its files and the old network", async () => {
    const engine = new DockerEngine();
    const runtime = newRuntime(engine);
    const first = await runtime.ensureRunning(spec);
    await changeWorkFile(idOf(first));
    await engine.stopContainer(idOf(first), STOP_SECONDS);
    await removeTestObject("container", idOf(first));
    // The network and the create body every workspace had before #293: not internal, and `Env` only HOME.
    const oldNetwork = `wks-${instance}-net`;
    await createNetwork(oldNetwork, { ...networkLabels(instance), ...runLabels(runId) });
    const current = buildContainerSpec(specInput);
    const labels = Object.fromEntries(
      Object.entries(current.Labels).filter(([labelKey]) => labelKey !== SPEC_LABEL),
    );
    const oldId = await engine.createContainer(names.container, {
      ...current,
      Env: [`HOME=${LEARNER_HOME}`],
      Labels: labels,
      HostConfig: { ...current.HostConfig, NetworkMode: oldNetwork },
    });
    await engine.startContainer(oldId);
    await engine.stopContainer(oldId, STOP_SECONDS);

    const result = await runtime.ensureRunning(spec);
    const id = idOf(result);
    const initEnvironment = await docker([
      "exec",
      id,
      "sh",
      "-c",
      "tr '\\0' '\\n' < /proc/1/environ",
    ]);

    expect(id).not.toBe(oldId);
    expect({ outcome: result.outcome, recreated: result.recreated }).toEqual({
      outcome: "started",
      recreated: "spec",
    });
    expect(await networksOf(id)).toEqual([instanceNetworkName(instance)]);
    expect(initEnvironment.split("\n")).toContain("HTTPS_PROXY=http://egress:3128");
    expect(await readWorkFile(id)).toBe(CHANGED_CONTENT);
    expect(await networkExists(oldNetwork)).toBe(true);
  });

  it("I-reuse: starts an unchanged stopped workspace without re-creating it", async () => {
    const engine = new DockerEngine();
    const runtime = newRuntime(engine);
    const first = await runtime.ensureRunning(spec);
    const firstId = idOf(first);
    await changeWorkFile(firstId);
    await engine.stopContainer(firstId, STOP_SECONDS);

    const result = await runtime.ensureRunning(spec);

    expect({ id: idOf(result), outcome: result.outcome, recreated: result.recreated }).toEqual({
      id: firstId,
      outcome: "started",
      recreated: null,
    });
    expect(await readWorkFile(firstId)).toBe(CHANGED_CONTENT);
  });

  it("I-running-kept: leaves a running workspace with old limits running, and re-creates it at its next start", async () => {
    const engine = new DockerEngine();
    const first = await newRuntime(engine, OTHER_LIMITS).ensureRunning(spec);
    const firstId = idOf(first);
    const runtime = newRuntime(engine);

    const whileRunning = await runtime.ensureRunning(spec);
    const memoryWhileRunning = (await engine.inspectContainer(firstId))?.HostConfig.Memory;
    await engine.stopContainer(firstId, STOP_SECONDS);
    const afterStop = await runtime.ensureRunning(spec);

    expect({
      id: idOf(whileRunning),
      outcome: whileRunning.outcome,
      recreated: whileRunning.recreated,
    }).toEqual({ id: firstId, outcome: "running", recreated: null });
    expect(memoryWhileRunning).toBe(OTHER_LIMITS.memoryBytes);
    expect(idOf(afterStop)).not.toBe(firstId);
    expect(afterStop.recreated).toBe("spec");
  });

  it("I-image-rebuilt: re-creates a stopped workspace whose image tag now names a rebuilt image", async () => {
    const tag = `wks-rebuilt-image:${runId}`;
    if ((await imageIdsOf(tag)) !== "") {
      throw new TestHarnessError(`${tag} already exists; it is left from an earlier run`);
    }
    // By the tag, never by an Id and never with -f: while the tag still names TEST_IMAGE (a failure before the
    // commit), only the tag form merely untags it. The container goes first, since it holds the image.
    onCleanup(async () => {
      await removeTestObject("container", names.container);
      if ((await imageIdsOf(tag)) !== "") await docker(["image", "rm", tag]);
    });
    await docker(["tag", TEST_IMAGE, tag]);
    const engine = new DockerEngine();
    const runtime = newRuntime(engine);
    const tagSpec: WorkspaceSpec = { ...spec, image: tag };
    const first = await runtime.ensureRunning(tagSpec);
    const firstId = idOf(first);
    await changeWorkFile(firstId);
    await engine.stopContainer(firstId, STOP_SECONDS);
    const sourceId = await createIdleContainer(`${instance}-rebuild-src`, runLabels(runId));
    await docker(["commit", "--change", `LABEL ${SPEC_LABEL}=stale-from-image`, sourceId, tag]);
    const volumeBefore = await volumeCreatedAtMs();

    const result = await runtime.ensureRunning(tagSpec);
    const id = idOf(result);
    const container = await engine.inspectContainer(id);
    const rebuiltId = (await engine.inspectImage(tag))?.Id;
    const testImageId = (await engine.inspectImage(TEST_IMAGE))?.Id;
    await engine.stopContainer(id, STOP_SECONDS);
    const again = await runtime.ensureRunning(tagSpec);

    expect(id).not.toBe(firstId);
    expect(result.recreated).toBe("image");
    expect(container?.Image).toBe(rebuiltId);
    expect(rebuiltId).not.toBe(testImageId);
    expect(container?.Config.Labels[SPEC_LABEL]).toBe(containerSpecDigest(specInput));
    expect(await readWorkFile(id)).toBe(CHANGED_CONTENT);
    expect(await volumeCreatedAtMs()).toBe(volumeBefore);
    expect({ id: idOf(again), outcome: again.outcome, recreated: again.recreated }).toEqual({
      id,
      outcome: "started",
      recreated: null,
    });
  });

  it("I-image-missing-kept: answers ImageMissingError for a stopped workspace whose configured image is absent and leaves its container", async () => {
    const engine = new DockerEngine();
    const runtime = newRuntime(engine);
    const first = await runtime.ensureRunning(spec);
    const firstId = idOf(first);
    await engine.stopContainer(firstId, STOP_SECONDS);
    const volumeBefore = await volumeCreatedAtMs();
    const absentImage = `wks-absent-image:${runId}`;

    const failure = await rejectionOf(runtime.ensureRunning({ ...spec, image: absentImage }));

    expect(failure).toBeInstanceOf(ImageMissingError);
    expect(failure).toMatchObject({ image: absentImage });
    const container = await engine.inspectContainer(firstId);
    expect(container?.Id).toBe(firstId);
    expect(container?.State.Running).toBe(false);
    expect(await volumeCreatedAtMs()).toBe(volumeBefore);
  });

  it("I-crash-after-remove: converges from a volume with the marker and no container, without copying", async () => {
    const engine = new DockerEngine();
    const runtime = newRuntime(engine);
    const first = await runtime.ensureRunning(spec);
    await changeWorkFile(idOf(first));
    await engine.stopContainer(idOf(first), STOP_SECONDS);
    await removeTestObject("container", idOf(first));
    const volumeBefore = await volumeCreatedAtMs();

    const result = await runtime.ensureRunning(spec);

    expect({ outcome: result.outcome, recreated: result.recreated }).toEqual({
      outcome: "started",
      recreated: null,
    });
    expect(await readWorkFile(idOf(result))).toBe(CHANGED_CONTENT);
    expect(await volumeCreatedAtMs()).toBe(volumeBefore);
  });

  it("I-foreign-kept: refuses a container of another key under the workspace's name and leaves it and the volume name alone", async () => {
    const foreignId = await createIdleContainer(names.container, {
      ...workspaceLabels(instance, otherKey, "container"),
      ...runLabels(runId),
    });
    const engine = new DockerEngine();

    const failure = await rejectionOf(newRuntime(engine).ensureRunning(spec));

    expect(failure).toBeInstanceOf(WorkspaceIdentityMismatchError);
    const foreign = await inspectObject("container", names.container);
    expect({ id: foreign?.id, state: foreign?.state }).toEqual({ id: foreignId, state: "created" });
    expect(await inspectObject("volume", names.volume)).toBeNull();
  });
});
