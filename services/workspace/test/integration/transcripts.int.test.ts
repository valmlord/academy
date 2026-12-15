import { randomUUID } from "node:crypto";
import { type FileHandle, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LightMyRequestResponse } from "fastify";
import { describe, expect, it } from "vitest";
import { DockerEngine } from "../../src/docker/engine.js";
import { ensureVolume } from "../../src/docker/objects.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import {
  TranscriptTooLargeError,
  WorkspaceIdentityMismatchError,
  WorkspaceNotFoundError,
} from "../../src/errors.js";
import {
  captureHelperName,
  type WorkspaceKey,
  workspaceId,
  workspaceLabels,
  workspaceNames,
} from "../../src/identity.js";
import { CAPTURE_CAPS, TranscriptCapture } from "../../src/transcripts/capture.js";
import { REDACTION_MARKER } from "../../src/transcripts/redact.js";
import type { TranscriptSource } from "../../src/transcripts/source.js";
import { TranscriptStore } from "../../src/transcripts/store.js";
import { heldFirstWrite } from "../support/held-write.js";
import { AUTHORIZED, type TestApp, testApp } from "../support/http.js";
import { bytesOf, tarEntries } from "../support/tar-fixture.js";
import { pollUntil, valueOrFail, withCap } from "./check-stream.js";
import { createIdleContainer, docker, dockerResult, inspectObject } from "./docker-cli.js";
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
    await archive.close();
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

/** Every awaited Docker step of the helper rows; a hang fails as `<step> timed out`. */
const STEP_CAP_MS = 20_000;
/** After an early end, Docker answers the helper's removal only once it stopped sending. */
const EARLY_END_REMOVAL_CAP_MS = 30_000;
const HELPER_POLL_MS = 200;
/** How long a reset must still be pending while a capture's read is held. */
const HELD_RESET_MS = 2_000;
/** Behind a held write, more than the socket and the daemon buffer, so the read holds Docker's lock. */
const BULK_MIB = 64;
const HELD_LINE = '{"type":"fixture","text":"kept before the bulk"}';
const BULK_FIXTURE = [
  `mkdir -p ${PROJECTS}/a-proj ${PROJECTS}/z-bulk`,
  `printf '%s\\n' '${HELD_LINE}' > ${PROJECTS}/a-proj/${U1}.jsonl`,
  `dd if=/dev/zero of=${PROJECTS}/z-bulk/big bs=1M count=${BULK_MIB} 2>/dev/null`,
].join(" && ");

const silentLog = { info: () => undefined, warn: () => undefined };

function helperName(): string {
  return captureHelperName(workspaceNames(instance, workspaceId(instance, key)).container);
}

async function helperExists(): Promise<boolean> {
  return (await inspectObject("container", helperName())) !== null;
}

async function captureThrough(
  runtime: DockerRuntime,
  options: {
    maxEntries?: number;
    write?: (handle: FileHandle, chunk: Buffer) => Promise<void>;
  } = {},
): Promise<{ answer: Promise<unknown>; root: string; attemptId: string }> {
  const root = await storeRoot();
  const capture = new TranscriptCapture({
    store: new TranscriptStore(root),
    source: runtime,
    agentApiKey: null,
    instance,
    caps: { ...CAPTURE_CAPS, maxEntries: options.maxEntries ?? CAPTURE_CAPS.maxEntries },
    ...(options.write === undefined ? {} : { write: options.write }),
  });
  const attemptId = randomUUID();
  const answer = capture.capture({ key, attemptId, since: new Date(0) }, silentLog);
  return { answer, root, attemptId };
}

/** Opens an archive through another runtime of the instance, then destroys it without `close()`. */
async function leaveHelper(): Promise<string> {
  const other = newRuntime(new DockerEngine());
  const archive = valueOrFail(
    await withCap(other.openProjectsArchive(key), STEP_CAP_MS),
    "leftover open",
  );
  if (archive.kind !== "archive")
    return expect.unreachable(`expected an archive, got ${archive.kind}`);
  archive.stream.destroy();
  const helper = await inspectObject("container", helperName());
  if (helper === null) return expect.unreachable("the leftover helper is missing");
  return helper.id;
}

describe("the capture helper on a real daemon", () => {
  it("I-tr-helper-gone: no helper is left after a capture that read to the end, one refused by a cap, or a missing tree", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    await docker(["exec", "-u", "1000:1000", id, "sh", "-c", LEARNER_FIXTURE]);

    const captured = await captureThrough(runtime);
    const capturedAnswer = valueOrFail(await withCap(captured.answer, STEP_CAP_MS), "captured");
    const leftAfterCaptured = await helperExists();
    const refused = await captureThrough(runtime, { maxEntries: 1 });
    const refusal = await withCap(refused.answer, STEP_CAP_MS);
    const leftAfterRefusal = await pollUntil(
      helperExists,
      (exists) => !exists,
      HELPER_POLL_MS,
      EARLY_END_REMOVAL_CAP_MS,
    );
    await docker(["exec", "-u", "1000:1000", id, "rm", "-rf", PROJECTS]);
    const missing = await captureThrough(runtime);
    const missingAnswer = valueOrFail(await withCap(missing.answer, STEP_CAP_MS), "no-sessions");
    const leftAfterMissing = await helperExists();

    expect(capturedAnswer).toMatchObject({ outcome: "captured" });
    expect(leftAfterCaptured).toBe(false);
    expect(refusal !== "timed-out" && !refusal.ok && refusal.error).toBeInstanceOf(
      TranscriptTooLargeError,
    );
    expect(leftAfterRefusal).toBe(false);
    expect(missingAnswer).toEqual({ outcome: "no-sessions", transcriptPath: null });
    expect(leftAfterMissing).toBe(false);
  });

  it("I-tr-delete-during: a reset waits for a capture's held read without cutting it, then removes the container, the helper and the volume", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    await docker(["exec", "-u", "1000:1000", id, "sh", "-c", BULK_FIXTURE]);
    const { write, entered, release } = heldFirstWrite();
    const capture = await captureThrough(runtime, { write });
    let resetting: Promise<void> | null = null;
    try {
      valueOrFail(await withCap(entered, STEP_CAP_MS), "capture streaming");

      resetting = runtime.remove(key);
      const whileHeld = await withCap(resetting, HELD_RESET_MS);
      release();
      valueOrFail(await withCap(resetting, STEP_CAP_MS), "reset after the release");
      const answer = valueOrFail(await withCap(capture.answer, STEP_CAP_MS), "capture");

      const names = workspaceNames(instance, workspaceId(instance, key));
      const attempt = join(capture.root, `user-${key.userId}`, `attempt-${capture.attemptId}`);
      expect(whileHeld).toBe("timed-out");
      expect(answer).toMatchObject({ outcome: "captured" });
      expect(await readFile(join(attempt, `${U1}.jsonl`), "utf8")).toBe(`${HELD_LINE}\n`);
      expect(await inspectObject("container", names.container)).toBeNull();
      expect(await helperExists()).toBe(false);
      expect(await inspectObject("volume", names.volume)).toBeNull();
    } finally {
      release();
      await withCap(Promise.allSettled([capture.answer, resetting]), STEP_CAP_MS);
    }
  });

  it("I-tr-leftover: a helper left behind is removed by the next capture, by a reset and by reconcile's primitive", async () => {
    const runtime = newRuntime(new DockerEngine());
    const id = await runningContainer(runtime);
    await docker(["exec", "-u", "1000:1000", id, "sh", "-c", LEARNER_FIXTURE]);

    await leaveHelper();
    const capture = await captureThrough(runtime);
    const captured = valueOrFail(
      await withCap(capture.answer, STEP_CAP_MS),
      "capture over a leftover",
    );
    const leftAfterCapture = await helperExists();
    await leaveHelper();
    valueOrFail(await withCap(runtime.remove(key), STEP_CAP_MS), "reset over a leftover");
    const names = workspaceNames(instance, workspaceId(instance, key));
    const afterReset = [
      await inspectObject("container", names.container),
      await helperExists(),
      await inspectObject("volume", names.volume),
    ];
    const again = await runningContainer(runtime);
    await docker(["exec", "-u", "1000:1000", again, "sh", "-c", LEARNER_FIXTURE]);
    const leftoverId = await leaveHelper();
    const collected = valueOrFail(
      await withCap(runtime.removeCaptureHelper(leftoverId), STEP_CAP_MS),
      "reconcile's removal",
    );

    expect(captured).toMatchObject({ outcome: "captured" });
    expect(leftAfterCapture).toBe(false);
    expect(afterReset).toEqual([null, false, null]);
    expect(collected).toBe("done");
    expect(await helperExists()).toBe(false);
  });
});
