import { PassThrough } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { DockerEngine } from "../../../src/docker/engine.js";
import { DockerRuntime } from "../../../src/docker/runtime.js";
import type { ContainerInspect, VolumeInspect } from "../../../src/docker/schemas.js";
import type { CaptureHelperCreateBody, ContainerCreateBody } from "../../../src/docker/spec.js";
import { DockerApiError, WorkspaceNotFoundError } from "../../../src/errors.js";
import * as identity from "../../../src/identity.js";
import type { ProjectsArchive, WatchedArchive } from "../../../src/transcripts/source.js";
import { watchArchive } from "../../../src/transcripts/source.js";
import { type Deferred, deferred } from "../../support/fake-check.js";

// U-hx: the order of a capture helper's Docker calls under the helper lock (ADR-0013 item 10). The engine is the
// dependency, stubbed as one daemon that logs every call in order and can hold one; `DockerRuntime` is under test.

const INSTANCE = "local";
const KEY = { userId: "user-1", courseId: "sample-course", lessonId: "with-workspace" };
const OTHER_KEY = { ...KEY, lessonId: "other-lesson" };
const NAMES = identity.workspaceNames(INSTANCE, identity.workspaceId(INSTANCE, KEY));
const OTHER_NAMES = identity.workspaceNames(INSTANCE, identity.workspaceId(INSTANCE, OTHER_KEY));
const HELPER = identity.captureHelperName(NAMES.container);
const CONTAINER_ID = "workspace-container";
const LEFTOVER_ID = "leftover-helper";
const HELPER_ID = "helper-1";
const HELPER_REMOVAL = { force: true, v: true };
/** Long enough for a call that no lock holds back to reach the stub. */
const QUIET_MS = 50;

type Call = [method: string, ref: string, options?: unknown];
type Labels = identity.Labels;

function inspectOf(id: string, name: string, labels: Labels): ContainerInspect {
  return {
    Id: id,
    Name: `/${name}`,
    Image: "sha256:workspace-image",
    State: { Status: "created", Running: false, StartedAt: "", ExitCode: 0, OOMKilled: false },
    Config: { Image: "workspace-image", Labels: { ...labels } },
    HostConfig: { Memory: 0, MemorySwap: 0 },
  };
}

/** The workspace of `KEY` and at most one helper; a remove of an unknown Id answers 404. */
class HelperDaemon extends DockerEngine {
  readonly log: Call[] = [];
  hasContainer = true;
  hasVolume = true;
  helper: { id: string; name: string; labels: Labels } | null = null;
  archive: "stream" | "not-found" | Error = "stream";
  readonly removeFailures = new Map<string, Error>();
  failContainerInspect = false;
  readonly #holds = new Map<string, { reached: Deferred<void>; released: Deferred<void> }>();

  constructor() {
    super({ socketPath: "/nonexistent/u-capture-helper.sock" });
  }

  /** Holds the next call of `method` on `ref` after its log entry, until `release()`. */
  hold(method: string, ref: string): { reached: Promise<void>; release: () => void } {
    const entry = { reached: deferred(), released: deferred() };
    this.#holds.set(`${method} ${ref}`, entry);
    return { reached: entry.reached.promise, release: () => entry.released.resolve() };
  }

  async #enter(...call: Call): Promise<void> {
    this.log.push(call);
    const entry = this.#holds.get(`${call[0]} ${call[1]}`);
    if (entry === undefined) return;
    this.#holds.delete(`${call[0]} ${call[1]}`);
    entry.reached.resolve();
    await entry.released.promise;
  }

  override async inspectContainer(ref: string): Promise<ContainerInspect | null> {
    await this.#enter("inspectContainer", ref);
    const isWorkspace = ref === NAMES.container || ref === CONTAINER_ID;
    if (isWorkspace && this.failContainerInspect) {
      this.failContainerInspect = false;
      throw new DockerApiError("inspect container", 500);
    }
    const labels = identity.workspaceLabels(INSTANCE, KEY, "container");
    if (isWorkspace && this.hasContainer) return inspectOf(CONTAINER_ID, NAMES.container, labels);
    const { helper } = this;
    if (helper === null || (ref !== helper.name && ref !== helper.id)) return null;
    return inspectOf(helper.id, helper.name, helper.labels);
  }

  override async inspectVolume(name: string): Promise<VolumeInspect | null> {
    await this.#enter("inspectVolume", name);
    if (name !== NAMES.volume || !this.hasVolume) return null;
    return { Name: name, Labels: identity.workspaceLabels(INSTANCE, KEY, "volume"), CreatedAt: "" };
  }

  override async createContainer(
    name: string,
    body: ContainerCreateBody | CaptureHelperCreateBody,
  ): Promise<string> {
    await this.#enter("createContainer", name);
    this.helper = { id: HELPER_ID, name, labels: body.Labels };
    return HELPER_ID;
  }

  override async getArchive(id: string): Promise<WatchedArchive | null> {
    await this.#enter("getArchive", id);
    if (this.archive instanceof Error) throw this.archive;
    return this.archive === "not-found" ? null : watchArchive(new PassThrough().end());
  }

  override async removeContainer(
    id: string,
    options: { force: boolean; v?: boolean },
  ): Promise<void> {
    await this.#enter("removeContainer", id, options);
    const failure = this.removeFailures.get(id);
    if (failure !== undefined) throw failure;
    if (this.helper?.id === id) this.helper = null;
    else if (id === CONTAINER_ID && this.hasContainer) this.hasContainer = false;
    else throw new DockerApiError("remove container", 404);
  }

  override async removeVolume(name: string): Promise<void> {
    await this.#enter("removeVolume", name);
    this.hasVolume = false;
  }
}

function setup(
  helperLabels?: Labels,
  name = HELPER,
): { daemon: HelperDaemon; runtime: DockerRuntime } {
  const daemon = new HelperDaemon();
  if (helperLabels !== undefined) daemon.helper = { id: LEFTOVER_ID, name, labels: helperLabels };
  const limits = { nanoCpus: 1e9, memoryBytes: 1024 ** 3, pidsLimit: 64 };
  const runtime = new DockerRuntime({
    engine: daemon,
    instance: INSTANCE,
    courseRoot: "/nonexistent",
    limits,
    agentApiKey: null,
  });
  return { daemon, runtime };
}

const OWN = identity.captureHelperLabels(INSTANCE, KEY);
const FOREIGN = identity.captureHelperLabels(INSTANCE, OTHER_KEY);

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => new Error("resolved where a rejection was expected"),
    (error: unknown) => error,
  );
}

function removals(daemon: HelperDaemon): Call[] {
  return daemon.log.filter(([method]) => method.startsWith("remove"));
}

async function archiveOf(
  answer: Promise<ProjectsArchive>,
): Promise<{ close: () => Promise<void> }> {
  const archive = await answer;
  if (archive.kind !== "archive") throw new Error(`expected an archive, got ${archive.kind}`);
  return archive;
}

describe("DockerRuntime capture helper", () => {
  it("U-hx-1: a remove waits until the open's archive began, then removes nothing before its helper inspect answered", async () => {
    const { daemon, runtime } = setup();
    const create = daemon.hold("createContainer", HELPER);
    const opening = runtime.openProjectsArchive(KEY);
    await create.reached;
    const archive = daemon.hold("getArchive", HELPER_ID);
    const helperInspect = daemon.hold("inspectContainer", HELPER);
    const before = daemon.log.length;

    const removing = runtime.remove(KEY);
    await sleep(QUIET_MS);
    const whileCreateHeld = daemon.log.slice(before);
    create.release();
    await archive.reached;
    await sleep(QUIET_MS);
    const whileArchiveHeld = daemon.log.slice(before);
    archive.release();
    await helperInspect.reached;
    await sleep(QUIET_MS);
    const whileInspectHeld = removals(daemon);
    helperInspect.release();
    await Promise.all([removing, opening]);

    expect(whileCreateHeld).toEqual([]);
    expect(whileArchiveHeld).toEqual([["getArchive", HELPER_ID]]);
    expect(whileInspectHeld).toEqual([]);
    expect(daemon.log.slice(before + 1)).toEqual([
      ["inspectContainer", NAMES.container],
      ["inspectVolume", NAMES.volume],
      ["inspectContainer", HELPER],
      ["removeContainer", CONTAINER_ID, { force: true }],
      ["removeContainer", HELPER_ID, HELPER_REMOVAL],
      ["removeVolume", NAMES.volume],
    ]);
  });

  it("U-hx-2: an open sent while a remove holds the lock makes its first call after the volume removal", async () => {
    const { daemon, runtime } = setup(OWN);
    const helperRemoval = daemon.hold("removeContainer", LEFTOVER_ID);
    const removing = runtime.remove(KEY);
    await helperRemoval.reached;
    const before = daemon.log.length;

    const opening = rejectionOf(runtime.openProjectsArchive(KEY));
    await sleep(QUIET_MS);
    const whileRemovalHeld = daemon.log.slice(before);
    helperRemoval.release();
    await removing;

    expect(whileRemovalHeld).toEqual([]);
    expect(daemon.log.slice(before, before + 2)).toEqual([
      ["removeVolume", NAMES.volume],
      ["inspectContainer", NAMES.container],
    ]);
    // The reset took both objects, so the capture finds no workspace at all.
    expect(await opening).toBeInstanceOf(WorkspaceNotFoundError);
  });

  it("U-hx-3: a remove refuses a helper with another key's labels and removes nothing", async () => {
    const { daemon, runtime } = setup(FOREIGN);

    expect(await rejectionOf(runtime.remove(KEY))).toMatchObject({ objectName: HELPER });
    expect(removals(daemon)).toEqual([]);
  });

  it("U-hx-4: an open removes a leftover of the key by Id before its create, and refuses another key's", async () => {
    const own = setup(OWN);
    const foreign = setup(FOREIGN);

    await archiveOf(own.runtime.openProjectsArchive(KEY));
    const refusal = await rejectionOf(foreign.runtime.openProjectsArchive(KEY));

    expect(own.daemon.log.slice(3, 5)).toEqual([
      ["removeContainer", LEFTOVER_ID, HELPER_REMOVAL],
      ["createContainer", HELPER],
    ]);
    expect(refusal).toMatchObject({ objectName: HELPER });
    expect(foreign.daemon.log.map(([method]) => method)).not.toContain("createContainer");
    expect(removals(foreign.daemon)).toEqual([]);
  });

  const removalFailure = new DockerApiError("remove container", 500);
  const archiveFailure = new DockerApiError("get archive", 500);
  it.each([
    {
      row: "404",
      archive: "not-found" as const,
      removalFailure: null,
      expected: { kind: "no-projects" },
    },
    {
      row: "404, removal fails",
      archive: "not-found" as const,
      removalFailure,
      expected: removalFailure,
    },
    {
      row: "request fails",
      archive: archiveFailure,
      removalFailure: null,
      expected: archiveFailure,
    },
    {
      row: "request and removal fail",
      archive: archiveFailure,
      removalFailure,
      expected: archiveFailure,
    },
  ])("U-hx-5: a read without a stream removes the helper inside the open ($row)", async (row) => {
    const { daemon, runtime } = setup();
    daemon.archive = row.archive;
    if (row.removalFailure !== null) daemon.removeFailures.set(HELPER_ID, row.removalFailure);

    const settled = await runtime.openProjectsArchive(KEY).catch((error: unknown) => error);

    expect(settled).toEqual(row.expected);
    if (row.expected instanceof Error) expect(settled).toBe(row.expected);
    expect(removals(daemon)).toEqual([["removeContainer", HELPER_ID, HELPER_REMOVAL]]);
  });

  it("U-hx-6: close removes the helper by Id, holds the lock meanwhile, and a 404 counts as done", async () => {
    const { daemon, runtime } = setup();
    const archive = await archiveOf(runtime.openProjectsArchive(KEY));
    const removal = daemon.hold("removeContainer", HELPER_ID);
    const closing = archive.close();
    await removal.reached;
    const before = daemon.log.length;

    const reopening = runtime.openProjectsArchive(KEY);
    await sleep(QUIET_MS);
    const whileRemovalHeld = daemon.log.slice(before);
    removal.release();
    await Promise.all([closing, reopening]);
    daemon.helper = null;

    expect(whileRemovalHeld).toEqual([]);
    expect(daemon.log[before - 1]).toEqual(["removeContainer", HELPER_ID, HELPER_REMOVAL]);
    expect(daemon.log[before]).toEqual(["inspectContainer", NAMES.container]);
    expect(await archive.close()).toBeUndefined();
  });

  it.each([
    { row: "removed", status: null, result: "done" },
    { row: "404", status: 404, result: "gone" },
    { row: "409", status: 409, result: "state-changed" },
  ])("U-hx-7: removeCaptureHelper force-removes with v and maps the answer ($row)", async (row) => {
    const { daemon, runtime } = setup(OWN);
    if (row.status !== null) {
      daemon.removeFailures.set(LEFTOVER_ID, new DockerApiError("remove container", row.status));
    }

    expect(await runtime.removeCaptureHelper(LEFTOVER_ID)).toBe(row.result);
    expect(removals(daemon)).toEqual([["removeContainer", LEFTOVER_ID, HELPER_REMOVAL]]);
  });

  it.each([
    { row: "a workspace container", id: CONTAINER_ID, name: HELPER },
    {
      row: "a helper's labels under another name",
      id: LEFTOVER_ID,
      name: identity.captureHelperName(OTHER_NAMES.container),
    },
  ])("U-hx-7: removeCaptureHelper refuses $row and removes nothing", async ({ id, name }) => {
    const { daemon, runtime } = setup(OWN, name);

    expect(await rejectionOf(runtime.removeCaptureHelper(id))).toMatchObject({ objectName: id });
    expect(removals(daemon)).toEqual([]);
  });

  it("U-hx-7: removeCaptureHelper waits while an open of the workspace holds the lock", async () => {
    const { daemon, runtime } = setup();
    const archive = daemon.hold("getArchive", HELPER_ID);
    const opening = runtime.openProjectsArchive(KEY);
    await archive.reached;

    const removing = runtime.removeCaptureHelper(HELPER_ID);
    await sleep(QUIET_MS);
    const whileOpenHeld = removals(daemon);
    archive.release();
    await opening;

    expect(whileOpenHeld).toEqual([]);
    expect(await removing).toBe("done");
  });

  it("U-hx-8: the lock is per helper name, and an open that threw or found no container releases it", async () => {
    const { daemon, runtime } = setup();
    const create = daemon.hold("createContainer", HELPER);
    const openingA = runtime.openProjectsArchive(KEY);
    await create.reached;
    const before = daemon.log.length;

    const openingB = rejectionOf(runtime.openProjectsArchive(OTHER_KEY));
    await sleep(QUIET_MS);
    const whileAHeld = daemon.log.slice(before, before + 1);
    create.release();
    await Promise.all([openingA, openingB]);
    daemon.failContainerInspect = true;
    const threw = await rejectionOf(runtime.openProjectsArchive(KEY));
    daemon.hasContainer = false;
    const noContainer = await runtime.openProjectsArchive(KEY);
    daemon.hasContainer = true;
    const next = runtime.openProjectsArchive(KEY).then((answer) => answer.kind);
    const nextKind = await Promise.race([next, sleep(1000).then(() => "timed out")]);

    expect(whileAHeld).toEqual([["inspectContainer", OTHER_NAMES.container]]);
    expect(threw).toBeInstanceOf(DockerApiError);
    expect(noContainer).toEqual({ kind: "no-container" });
    expect(nextKind).toBe("archive");
  });
});
