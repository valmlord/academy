import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { WorkspaceLimits } from "../../../src/config.js";
import { DockerEngine } from "../../../src/docker/engine.js";
import { GATEWAY_MODE_IPV4_OPTION } from "../../../src/docker/objects.js";
import { DockerRuntime } from "../../../src/docker/runtime.js";
import {
  type ContainerInspect,
  NEVER_STARTED_AT,
  type NetworkSummary,
  type VolumeInspect,
} from "../../../src/docker/schemas.js";
import {
  buildContainerSpec,
  type ContainerCreateBody,
  type ContainerSpecInput,
  containerSpecDigest,
} from "../../../src/docker/spec.js";
import {
  DockerApiError,
  ImageMissingError,
  WorkspaceIdentityMismatchError,
} from "../../../src/errors.js";
import {
  instanceNetworkName,
  type Labels,
  networkLabels,
  SPEC_LABEL,
  type WorkspaceKey,
  workspaceId,
  workspaceLabels,
  workspaceNames,
} from "../../../src/identity.js";
import type { WorkspaceSpec } from "../../../src/runtime.js";

// U-recreate: an ensure that finds the container not running compares it with what the service would create now
// (ADR-0002 item 5 as amended by #92). The engine is the dependency, stubbed as one daemon; `DockerRuntime` is the
// unit under test.

const INSTANCE = "local";
const KEY: WorkspaceKey = {
  userId: "user-1",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const OTHER_KEY: WorkspaceKey = { ...KEY, userId: "user-2" };
const NAMES = workspaceNames(INSTANCE, workspaceId(INSTANCE, KEY));
const IMAGE_TAG = "academy-workspace:dev";
const IMAGE_ID = "sha256:current";
const OLD_IMAGE_ID = "sha256:previous";
const OLD_ID = "old-container";
const LIMITS: WorkspaceLimits = {
  nanoCpus: 1_000_000_000,
  memoryBytes: 256 * 1024 ** 2,
  pidsLimit: 64,
};
const OTHER_LIMITS: WorkspaceLimits = { ...LIMITS, memoryBytes: 2 * LIMITS.memoryBytes };
const COURSE_ROOT = fileURLToPath(new URL("../../fixtures/course", import.meta.url));
const SPEC: WorkspaceSpec = {
  key: KEY,
  image: IMAGE_TAG,
  starter: { lessonDir: "sample-course/01-basics/01-with-workspace", relPath: "starter" },
};
const SERVER_ERROR = 500;
const CONFLICT = 409;
const NOT_FOUND = 404;
const FIXTURE_TIME = "2026-11-30T00:00:00Z";
const VOLUME_CREATED_AT = "2026-11-29T00:00:00Z";

function specInput(limits: WorkspaceLimits): ContainerSpecInput {
  return { image: IMAGE_TAG, instance: INSTANCE, key: KEY, names: NAMES, limits };
}

const CURRENT_LABELS: Labels = buildContainerSpec(specInput(LIMITS)).Labels;
const STALE_LABELS: Labels = buildContainerSpec(specInput(OTHER_LIMITS)).Labels;
const CURRENT_DIGEST = containerSpecDigest(specInput(LIMITS));

interface FakeContainer {
  id: string;
  labels: Labels;
  imageId: string;
  configImage: string;
  running: boolean;
  hasRun: boolean;
}

type FaultableCall = "removeContainer" | "createContainer" | "startContainer";

/**
 * One container name, one volume of the key (labelled) and the instance's network, in Docker's answers:
 * a remove without force refuses a running container, a create refuses a taken name (409) and an unknown image
 * (404), a start of an unknown Id answers 404.
 */
class RecreateDaemon extends DockerEngine {
  readonly calls: string[] = [];
  container: FakeContainer | null;
  readonly images = new Map<string, string>([[IMAGE_TAG, IMAGE_ID]]);
  hasVolume = true;
  hasMarker = true;
  /** What an inspect by Id shows instead of the container's labels, as if they changed after the first inspect. */
  labelsOnIdInspect: Labels | null = null;
  /** The next call of this kind throws a 500, once. */
  faultAt: FaultableCall | null = null;
  #created = 0;

  constructor(container: FakeContainer | null) {
    super({ socketPath: "/nonexistent/u-recreate.sock" });
    this.container = container;
  }

  #faultIf(call: FaultableCall): void {
    if (this.faultAt !== call) return;
    this.faultAt = null;
    throw new DockerApiError(call, SERVER_ERROR);
  }

  override async inspectContainer(ref: string): Promise<ContainerInspect | null> {
    this.calls.push(`inspectContainer ${ref}`);
    const container = this.container;
    if (container === null || (ref !== container.id && ref !== NAMES.container)) return null;
    const isById = ref === container.id;
    const labels =
      isById && this.labelsOnIdInspect !== null ? this.labelsOnIdInspect : container.labels;
    return {
      Id: container.id,
      Name: `/${NAMES.container}`,
      Image: container.imageId,
      State: {
        Status: container.running ? "running" : container.hasRun ? "exited" : "created",
        Running: container.running,
        StartedAt: container.hasRun ? FIXTURE_TIME : NEVER_STARTED_AT,
        ExitCode: 0,
        OOMKilled: false,
      },
      Config: { Image: container.configImage, Labels: { ...labels } },
      HostConfig: { Memory: LIMITS.memoryBytes, MemorySwap: LIMITS.memoryBytes },
    };
  }

  override async inspectImage(name: string): Promise<{ Id: string } | null> {
    this.calls.push(`inspectImage ${name}`);
    const id = this.images.get(name);
    return id === undefined ? null : { Id: id };
  }

  override async inspectVolume(name: string): Promise<VolumeInspect | null> {
    this.calls.push(`inspectVolume ${name}`);
    if (!this.hasVolume) return null;
    return {
      Name: name,
      Labels: workspaceLabels(INSTANCE, KEY, "volume"),
      CreatedAt: VOLUME_CREATED_AT,
    };
  }

  override async createVolume(name: string, _labels: Labels): Promise<string> {
    this.calls.push(`createVolume ${name}`);
    this.hasVolume = true;
    return name;
  }

  override async removeVolume(name: string): Promise<void> {
    this.calls.push(`removeVolume ${name}`);
    this.hasVolume = false;
    this.hasMarker = false;
  }

  override async listNetworks(): Promise<NetworkSummary[]> {
    this.calls.push("listNetworks");
    return [
      {
        Id: "net-id",
        Name: instanceNetworkName(INSTANCE),
        Labels: networkLabels(INSTANCE),
        Driver: "bridge",
        Internal: true,
        EnableIPv6: false,
        Options: { [GATEWAY_MODE_IPV4_OPTION]: "isolated" },
      },
    ];
  }

  override async createNetwork(name: string, _labels: Labels): Promise<string> {
    this.calls.push(`createNetwork ${name}`);
    return "net-id";
  }

  override async removeContainer(id: string, options: { force: boolean }): Promise<void> {
    this.calls.push(`removeContainer ${id} force=${options.force}`);
    this.#faultIf("removeContainer");
    if (this.container === null || this.container.id !== id) {
      throw new DockerApiError("remove container", NOT_FOUND);
    }
    if (this.container.running && !options.force) {
      throw new DockerApiError("remove container", CONFLICT);
    }
    this.container = null;
  }

  override async createContainer(name: string, body: ContainerCreateBody): Promise<string> {
    this.calls.push(`createContainer ${name}`);
    this.#faultIf("createContainer");
    if (this.container !== null) throw new DockerApiError("create container", CONFLICT);
    const imageId = this.images.get(body.Image);
    if (imageId === undefined) throw new DockerApiError("create container", NOT_FOUND);
    this.#created += 1;
    const id = `new-${this.#created}`;
    this.container = {
      id,
      labels: { ...body.Labels },
      imageId,
      configImage: body.Image,
      running: false,
      hasRun: false,
    };
    return id;
  }

  override async startContainer(id: string): Promise<void> {
    this.calls.push(`startContainer ${id}`);
    this.#faultIf("startContainer");
    if (this.container === null || this.container.id !== id) {
      throw new DockerApiError("start container", NOT_FOUND);
    }
    this.container.running = true;
    this.container.hasRun = true;
  }

  override async pathExists(id: string, _path: string): Promise<boolean> {
    this.calls.push(`pathExists ${id}`);
    return this.container?.id === id && this.hasMarker;
  }

  override async putArchive(id: string, _path: string, _tar: Buffer): Promise<void> {
    this.calls.push(`putArchive ${id}`);
    this.hasMarker = true;
  }
}

function oldContainer(overrides: Partial<FakeContainer>): FakeContainer {
  return {
    id: OLD_ID,
    labels: CURRENT_LABELS,
    imageId: IMAGE_ID,
    configImage: IMAGE_TAG,
    running: false,
    hasRun: true,
    ...overrides,
  };
}

function runtimeOn(daemon: RecreateDaemon): DockerRuntime {
  return new DockerRuntime({
    engine: daemon,
    instance: INSTANCE,
    courseRoot: COURSE_ROOT,
    limits: LIMITS,
    agentApiKey: null,
    now: () => new Date(0),
  });
}

function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("DockerRuntime.ensureRunning on a container that is not running", () => {
  it("R1: re-creates a stopped container whose spec label is stale: image, volume, remove by Id without force, create, start", async () => {
    const daemon = new RecreateDaemon(oldContainer({ labels: STALE_LABELS }));

    const result = await runtimeOn(daemon).ensureRunning(SPEC);

    expect(daemon.calls).toEqual([
      `inspectContainer ${NAMES.container}`,
      `inspectImage ${IMAGE_TAG}`,
      `inspectVolume ${NAMES.volume}`,
      `inspectContainer ${OLD_ID}`,
      `removeContainer ${OLD_ID} force=false`,
      "listNetworks",
      `createContainer ${NAMES.container}`,
      "pathExists new-1",
      "startContainer new-1",
      "inspectContainer new-1",
    ]);
    expect(result).toMatchObject({ outcome: "started", recreated: "spec" });
    expect(result.workspace.containerId).toBe("new-1");
    expect(result.start).toEqual({ containerId: "new-1", startedAt: FIXTURE_TIME });
  });

  it("R2: re-creates a stopped container whose image Id is not the configured image's, reason image", async () => {
    const daemon = new RecreateDaemon(oldContainer({ imageId: OLD_IMAGE_ID }));

    const result = await runtimeOn(daemon).ensureRunning(SPEC);

    expect(result).toMatchObject({ outcome: "started", recreated: "image" });
    expect(result.workspace.containerId).toBe("new-1");
    expect(daemon.calls).toContain(`removeContainer ${OLD_ID} force=false`);
    expect(daemon.container).toMatchObject({ id: "new-1", imageId: IMAGE_ID, running: true });
  });

  it("R3: starts a stopped container whose label and image match, with no remove and no create", async () => {
    const daemon = new RecreateDaemon(oldContainer({}));

    const result = await runtimeOn(daemon).ensureRunning(SPEC);

    expect(daemon.calls).toEqual([
      `inspectContainer ${NAMES.container}`,
      `inspectImage ${IMAGE_TAG}`,
      `startContainer ${OLD_ID}`,
      `inspectContainer ${OLD_ID}`,
    ]);
    expect(result).toMatchObject({ outcome: "started", recreated: null });
    expect(result.workspace.containerId).toBe(OLD_ID);
    expect(result.start).toEqual({ containerId: OLD_ID, startedAt: FIXTURE_TIME });
  });

  it("R4: leaves a running container with a stale label alone, after a single inspect", async () => {
    const daemon = new RecreateDaemon(oldContainer({ labels: STALE_LABELS, running: true }));

    const result = await runtimeOn(daemon).ensureRunning(SPEC);

    expect(daemon.calls).toEqual([`inspectContainer ${NAMES.container}`]);
    expect(result).toMatchObject({ outcome: "running", recreated: null, start: null });
    expect(result.workspace.containerId).toBe(OLD_ID);
  });

  it("R5: answers ImageMissingError for a stopped container when the configured image is absent, and changes nothing", async () => {
    const daemon = new RecreateDaemon(oldContainer({}));
    daemon.images.clear();

    const failure = await rejectionOf(runtimeOn(daemon).ensureRunning(SPEC));

    expect(failure).toBeInstanceOf(ImageMissingError);
    expect(failure).toMatchObject({ image: IMAGE_TAG });
    expect(daemon.calls).toEqual([
      `inspectContainer ${NAMES.container}`,
      `inspectImage ${IMAGE_TAG}`,
    ]);
    expect(daemon.container).toMatchObject({ id: OLD_ID, running: false });
  });

  it("R6: copies the starter and reports created when the re-created container's volume has no marker", async () => {
    const daemon = new RecreateDaemon(oldContainer({ labels: STALE_LABELS, hasRun: false }));
    daemon.hasMarker = false;

    const result = await runtimeOn(daemon).ensureRunning(SPEC);

    expect(result).toMatchObject({ outcome: "created", recreated: "spec" });
    expect(result.workspace.containerId).toBe("new-1");
    expect(daemon.calls).toContain("putArchive new-1");
  });

  it("R7: re-creates a container that has no spec label", async () => {
    const daemon = new RecreateDaemon(
      oldContainer({ labels: workspaceLabels(INSTANCE, KEY, "container") }),
    );

    const result = await runtimeOn(daemon).ensureRunning(SPEC);

    expect(result).toMatchObject({ outcome: "started", recreated: "spec" });
    expect(result.workspace.containerId).toBe("new-1");
  });

  it.each([
    ["removeContainer", { outcome: "started", recreated: "spec" }],
    ["createContainer", { outcome: "started", recreated: null }],
    ["startContainer", { outcome: "started", recreated: null }],
  ] as const)(
    "R8: converges after a fault at %s during a re-create",
    async (call, secondResult) => {
      const daemon = new RecreateDaemon(oldContainer({ labels: STALE_LABELS }));
      const runtime = runtimeOn(daemon);
      daemon.faultAt = call;

      const failure = await rejectionOf(runtime.ensureRunning(SPEC));
      const result = await runtime.ensureRunning(SPEC);

      expect(failure).toBeInstanceOf(DockerApiError);
      expect(failure).toMatchObject({ statusCode: SERVER_ERROR });
      expect(result).toMatchObject(secondResult);
      expect(daemon.container?.labels[SPEC_LABEL]).toBe(CURRENT_DIGEST);
      expect(daemon.container?.running).toBe(true);
      expect(daemon.calls.filter((line) => line.startsWith("removeVolume"))).toEqual([]);
    },
  );

  it("R9: refuses a stopped container under our name that carries another key's labels, after a single inspect", async () => {
    const foreignLabels = workspaceLabels(INSTANCE, OTHER_KEY, "container");
    const daemon = new RecreateDaemon(oldContainer({ labels: foreignLabels }));

    const failure = await rejectionOf(runtimeOn(daemon).ensureRunning(SPEC));

    expect(failure).toBeInstanceOf(WorkspaceIdentityMismatchError);
    expect(daemon.calls).toEqual([`inspectContainer ${NAMES.container}`]);
    expect(daemon.container).toEqual(oldContainer({ labels: foreignLabels }));
  });

  it("R10: refuses to remove when the fresh inspect by Id shows another key's labels", async () => {
    const daemon = new RecreateDaemon(oldContainer({ labels: STALE_LABELS }));
    daemon.labelsOnIdInspect = workspaceLabels(INSTANCE, OTHER_KEY, "container");

    const failure = await rejectionOf(runtimeOn(daemon).ensureRunning(SPEC));

    expect(failure).toBeInstanceOf(WorkspaceIdentityMismatchError);
    const removesAndCreates = daemon.calls.filter(
      (line) => line.startsWith("removeContainer") || line.startsWith("createContainer"),
    );
    expect(removesAndCreates).toEqual([]);
  });
});

describe("DockerRuntime.inspectStart", () => {
  it("U-is1: inspectStart answers the Id, StartedAt and running state of the labelled container after one inspect", async () => {
    const daemon = new RecreateDaemon(oldContainer({ running: true }));

    const answer = await runtimeOn(daemon).inspectStart(KEY);

    expect(daemon.calls).toEqual([`inspectContainer ${NAMES.container}`]);
    expect(answer).toEqual({
      start: { containerId: OLD_ID, startedAt: FIXTURE_TIME },
      isRunning: true,
    });
  });

  it("U-is2: inspectStart answers null for a missing container after one inspect", async () => {
    const daemon = new RecreateDaemon(null);

    const answer = await runtimeOn(daemon).inspectStart(KEY);

    expect(daemon.calls).toEqual([`inspectContainer ${NAMES.container}`]);
    expect(answer).toBeNull();
  });

  it("U-is3: inspectStart rejects WorkspaceIdentityMismatchError after one inspect when the container carries the labels of another key", async () => {
    const foreignLabels = workspaceLabels(INSTANCE, OTHER_KEY, "container");
    const daemon = new RecreateDaemon(oldContainer({ labels: foreignLabels, running: true }));

    const failure = await rejectionOf(runtimeOn(daemon).inspectStart(KEY));

    expect(failure).toBeInstanceOf(WorkspaceIdentityMismatchError);
    expect(daemon.calls).toEqual([`inspectContainer ${NAMES.container}`]);
  });
});
