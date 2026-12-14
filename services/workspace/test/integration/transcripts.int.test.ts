import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LightMyRequestResponse } from "fastify";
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
import { REDACTION_MARKER } from "../../src/transcripts/redact.js";
import type { TranscriptSource } from "../../src/transcripts/source.js";
import { TranscriptStore } from "../../src/transcripts/store.js";
import { AUTHORIZED, type TestApp, testApp } from "../support/http.js";
import { bytesOf, tarEntries } from "../support/tar-fixture.js";
import { createIdleContainer, docker, dockerResult } from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT, fixtureSpec, TEST_LIMITS } from "./fixtures.js";
import { onCleanup, runLabels, useTestInstance } from "./harness.js";

// The archive read of the agent CLI's session tree (ADR-0013 item 3) against a real daemon: what Docker puts in the
// tar, how the runtime maps each workspace state to an outcome, and the capture route over both.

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
const U5 = "7d1a3c5e-0f2b-4a6c-9e8d-1b3f5a7c9e05";
const LINES =
  '{"type":"fixture","text":"synthetic line 1"}\n{"type":"fixture","text":"synthetic line 2"}\n';
const OLD_MTIME = "2020-01-01T00:00:00.000Z";
/** OLD_MTIME in seconds, as `stat -c %Y` prints it. */
const OLD_EPOCH_SECONDS = 1577836800;
/** Fake: no real key's prefix. */
const FAKE_AGENT_KEY = "t432-fake-agent-key-not-real";
const KEY_LINE = `{"type":"fixture","text":"printed ${FAKE_AGENT_KEY}"}\n`;
// Docker Desktop's VM clock can differ from the host's; 10 minutes before the host's now still lies
// after 2020, so U2 stays old.
const SINCE_MARGIN_MS = 10 * 60_000;
const PRIVATE_FILE = 0o600;
const PRIVATE_DIRECTORY = 0o700;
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
// A second line holding the agent key, a subagent session and a project memory file: the capture keeps
// only the top-level session and redacts the key in it.
const CAPTURE_FIXTURE = [
  LEARNER_FIXTURE,
  `printf '%s' '${KEY_LINE}' >> "$D/${U1}.jsonl"`,
  `mkdir -p "$D/${U1}/subagents"`,
  `printf 'x' > "$D/${U1}/subagents/${U5}.jsonl"`,
  'mkdir -p "$D/memory"',
  `printf 'x' > "$D/memory/MEMORY.md"`,
].join(" && ");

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

interface CountingSource extends TranscriptSource {
  calls: number;
}

function countingSource(runtime: DockerRuntime): CountingSource {
  const source: CountingSource = {
    calls: 0,
    openProjectsArchive: (archiveKey) => {
      source.calls += 1;
      return runtime.openProjectsArchive(archiveKey);
    },
  };
  return source;
}

/** The transcript routes over the real runtime; the app's manager runs on the in-memory runtime, unused here. */
function captureApp(runtime: DockerRuntime, root: string): TestApp & { source: CountingSource } {
  const source = countingSource(runtime);
  const built = testApp({
    transcripts: {
      store: new TranscriptStore(root),
      source,
      agentApiKey: FAKE_AGENT_KEY,
      instance,
    },
  });
  onCleanup(() => built.app.close());
  return { ...built, source };
}

async function storeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "t432-int-"));
  onCleanup(() => rm(root, { recursive: true, force: true }));
  return root;
}

function recentSince(): string {
  return new Date(Date.now() - SINCE_MARGIN_MS).toISOString();
}

function captureUrl(captureKey: WorkspaceKey, attemptId: string, since: string): string {
  return `/v1/users/${captureKey.userId}/courses/${captureKey.courseId}/lessons/${captureKey.lessonId}/workspace/transcripts/${attemptId}?since=${encodeURIComponent(since)}`;
}

function post(app: TestApp["app"], url: string): Promise<LightMyRequestResponse> {
  return app.inject({ method: "POST", url, headers: AUTHORIZED });
}

async function listing(dir: string): Promise<string[]> {
  return (await readdir(dir, { recursive: true })).sort();
}

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

describe("POST W/transcripts/:attemptId against a real daemon", () => {
  it("I-tr-capture: captures through the route from a stopped workspace exactly the learner's recent top-level session, redacted, then answers existing without Docker", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    await docker(["exec", "-u", "1000:1000", id, "sh", "-c", CAPTURE_FIXTURE]);
    // The container drops every capability, so root writes into the uid-1000 directory only when privileged.
    await docker(["exec", "--privileged", "-u", "0:0", id, "sh", "-c", ROOT_FIXTURE]);
    const since = recentSince();
    const sinceSeconds = Math.floor(Date.parse(since) / 1000);
    // Positive controls: U2 and U1 are skipped or kept for their mtime, not because they are absent.
    // Each `docker exec` is its own process, where the fixture's `$D` is not set.
    const sessions = `${PROJECTS}/${PROJECT}`;
    const u2 = await docker(["exec", id, "stat", "-c", "%u %Y", `${sessions}/${U2}.jsonl`]);
    expect(u2.trim()).toBe(`${LEARNER} ${OLD_EPOCH_SECONDS}`);
    const u1 = await docker(["exec", id, "stat", "-c", "%Y", `${sessions}/${U1}.jsonl`]);
    expect(Number(u1.trim())).toBeGreaterThanOrEqual(sinceSeconds);
    await runtime.stop(key);
    expect((await runtime.inspect(key))?.state).toBe("stopped");
    const root = await storeRoot();
    const attemptId = randomUUID();
    const { app, logs, source } = captureApp(runtime, root);

    const first = await post(app, captureUrl(key, attemptId, since));
    const second = await post(app, captureUrl(key, attemptId, since));

    const userDirectory = `user-${key.userId}`;
    const attempt = `${userDirectory}/attempt-${attemptId}`;
    const file = join(root, attempt, `${U1}.jsonl`);
    expect([first.statusCode, first.json()]).toEqual([
      200,
      { outcome: "captured", transcriptPath: attempt },
    ]);
    expect(await listing(root)).toEqual([userDirectory, attempt, `${attempt}/${U1}.jsonl`]);
    expect(await readFile(file, "utf8")).toBe(
      LINES + KEY_LINE.replace(FAKE_AGENT_KEY, REDACTION_MARKER),
    );
    expect(await modeOf(file)).toBe(PRIVATE_FILE);
    expect(await modeOf(join(root, attempt))).toBe(PRIVATE_DIRECTORY);
    expect(await modeOf(join(root, userDirectory))).toBe(PRIVATE_DIRECTORY);
    const captured = logs()
      .split("\n")
      .find((line) => line.includes("transcript capture captured:"));
    expect(captured).toContain("files=1 ");
    expect(captured).toContain("skipped=7 refused=2 old=1 redactions=1");
    for (const absent of [FAKE_AGENT_KEY, root, PROJECT, U1]) {
      expect(logs()).not.toContain(absent);
    }
    expect([second.statusCode, second.json()]).toEqual([
      200,
      { outcome: "existing", transcriptPath: attempt },
    ]);
    expect(source.calls).toBe(1);
  });

  it("I-tr-missing: answers no-sessions for a workspace without a session tree and no-container for a volume alone, writing nothing", async () => {
    const runtime = newRuntime(new DockerEngine());
    const root = await storeRoot();
    const { app, source } = captureApp(runtime, root);
    await runningContainer(runtime);
    const since = recentSince();

    const noTree = await post(app, captureUrl(key, randomUUID(), since));
    await ensureVolume(new DockerEngine(), instance, otherKey);
    const volumeAlone = await post(app, captureUrl(otherKey, randomUUID(), since));

    expect([noTree.statusCode, noTree.json()]).toEqual([
      200,
      { outcome: "no-sessions", transcriptPath: null },
    ]);
    expect([volumeAlone.statusCode, volumeAlone.json()]).toEqual([
      200,
      { outcome: "no-container", transcriptPath: null },
    ]);
    expect(await listing(root)).toEqual([]);
    expect(source.calls).toBe(2);
  });

  it("I-tr-symlinked-projects: a learner's symbolic link in place of the session tree yields no session and no attempt (ADR-0013 residual 11)", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    await docker([
      "exec",
      "-u",
      "1000:1000",
      id,
      "sh",
      "-c",
      `mkdir -p /workspace/home/.claude && ln -s /etc ${PROJECTS}`,
    ]);
    const root = await storeRoot();
    const { app, logs } = captureApp(runtime, root);
    const attemptId = randomUUID();

    const response = await post(app, captureUrl(key, attemptId, recentSince()));

    expect([response.statusCode, response.json()]).toEqual([
      200,
      { outcome: "no-sessions", transcriptPath: null },
    ]);
    expect(await listing(root)).toEqual([`user-${key.userId}`]);
    expect(logs()).toContain(
      `transcript capture no-sessions: workspace ${workspaceId(instance, key)} attempt ${attemptId} files=0 bytes=0 skipped=1 refused=0 old=0 redactions=0`,
    );
  });
});
