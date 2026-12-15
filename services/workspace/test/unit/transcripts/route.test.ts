import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, type Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WorkspaceNotFoundError } from "../../../src/errors.js";
import { type WorkspaceKey, workspaceId } from "../../../src/identity.js";
import { REDACTION_MARKER } from "../../../src/transcripts/redact.js";
import { READ_ROUTE } from "../../../src/transcripts/route.js";
import {
  type ProjectsArchive,
  type TranscriptSource,
  watchArchive,
} from "../../../src/transcripts/source.js";
import { storedPath, TranscriptStore } from "../../../src/transcripts/store.js";
import { AUTHORIZED, INSTANCE, type TestApp, testApp } from "../../support/http.js";
import { type FixtureEntry, tarOf } from "../../support/tar-fixture.js";

// The transcript routes over a store under the test's own mkdtemp parent. Fixtures are
// synthetic; the sources stand in for Docker.

const SYNTHETIC_LINE = '{"type":"user","text":"synthetic line 1"}\n';
/** Fake: the capture redacts it, so a stored file must hold the marker instead. */
const ROUTE_AGENT_KEY = "t432-route-fake-agent-key";
const opened: TestApp[] = [];
let parent = "";
let root = "";

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "t38-route-"));
  root = join(parent, "store");
  await mkdir(root);
});

afterEach(async () => {
  for (const built of opened.splice(0)) await built.app.close();
  await rm(parent, { recursive: true, force: true });
});

const unusedSource: TranscriptSource = {
  openProjectsArchive: () => Promise.reject(new Error("this test reads no archive")),
};

function openApp(storeRoot: string, source: TranscriptSource = unusedSource): TestApp {
  const built = testApp({
    transcripts: {
      store: new TranscriptStore(storeRoot),
      source,
      agentApiKey: ROUTE_AGENT_KEY,
      instance: INSTANCE,
    },
  });
  opened.push(built);
  return built;
}

async function writeSession(userDirectory: string): Promise<void> {
  const attempt = join(root, userDirectory, `attempt-${randomUUID()}`);
  await mkdir(attempt, { recursive: true });
  await writeFile(join(attempt, `${randomUUID()}.jsonl`), SYNTHETIC_LINE);
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  );
}

describe("DELETE /v1/users/:userId/transcripts", () => {
  it("U-route-delete: answers 204 twice, removes the user's directory and logs removed then absent", async () => {
    await writeSession("user-u");
    const { app, logs } = openApp(root);

    const first = await app.inject({
      method: "DELETE",
      url: "/v1/users/u/transcripts",
      headers: AUTHORIZED,
    });
    const second = await app.inject({
      method: "DELETE",
      url: "/v1/users/u/transcripts",
      headers: AUTHORIZED,
    });

    expect([first.statusCode, first.body]).toEqual([204, ""]);
    expect([second.statusCode, second.body]).toEqual([204, ""]);
    expect(await exists(join(root, "user-u"))).toBe(false);
    const removedAt = logs().indexOf("transcript delete: user directory removed");
    const absentAt = logs().indexOf("transcript delete: user directory absent");
    expect(removedAt).toBeGreaterThanOrEqual(0);
    expect(absentAt).toBeGreaterThan(removedAt);
  });

  it.each(["bad.id", "a".repeat(65)])(
    "U-route-delete-400: answers invalid-workspace-key naming userId for a user id outside the key rule (%s)",
    async (userId) => {
      await writeSession("user-bad.id");
      const { app } = openApp(root);

      const response = await app.inject({
        method: "DELETE",
        url: `/v1/users/${userId}/transcripts`,
        headers: AUTHORIZED,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: { code: "invalid-workspace-key", message: "invalid workspace key: userId" },
      });
      expect(await exists(join(root, "user-bad.id"))).toBe(true);
    },
  );

  it("U-route-delete-401: answers 401 without the secret and removes nothing", async () => {
    await writeSession("user-u");
    const { app } = openApp(root);

    const response = await app.inject({ method: "DELETE", url: "/v1/users/u/transcripts" });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(await exists(join(root, "user-u"))).toBe(true);
  });

  it("U-route-delete-500: answers transcript-store-failed when the store root is missing, with no path in the body or the log", async () => {
    const { app, logs } = openApp(join(parent, "absent"));

    const response = await app.inject({
      method: "DELETE",
      url: "/v1/users/u/transcripts",
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: "transcript-store-failed",
        message: "transcript store failed: delete (root ENOENT)",
      },
    });
    expect(response.body).not.toContain(parent);
    expect(logs()).not.toContain(parent);
  });
});

const KEY: WorkspaceKey = { userId: "u", courseId: "course-a", lessonId: "lesson-a" };
const S1 = "3f0c9a7e-1d2b-4c5e-8f6a-0b1c2d3e4f51";
const S2 = "3f0c9a7e-1d2b-4c5e-8f6a-0b1c2d3e4f52";
// 23 characters before the `Z`, as toISOString writes it, so it stays valid under every mutant of
// the fraction padding.
const SINCE = "2026-12-04T10:00:00.500Z";
const AT_FLOOR = new Date("2026-12-04T10:00:00.000Z");
const BEFORE_FLOOR = new Date("2026-12-04T09:59:59.000Z");
const TAR_BLOCK = 512;
// A tar ends with two zero blocks.
const TAR_END = Buffer.alloc(2 * TAR_BLOCK);
/** Long enough that a delete not waiting for the lock settles within it. */
const LOCK_WAIT_MS = 300;
const POLL_LIMIT_MS = 2_000;
// One past ADR-0013 item 3's 20,000 entries per archive.
const ENTRIES_OVER_CAP = 20_001;

function capturePath(attemptId: string, userId = KEY.userId): string {
  return `/v1/users/${userId}/courses/${KEY.courseId}/lessons/${KEY.lessonId}/workspace/transcripts/${attemptId}`;
}

function sessionRow(id: string, content: string, mtime: Date): FixtureEntry {
  return {
    name: `projects/-workspace-home-work/${id}.jsonl`,
    type: "file",
    uid: 1000,
    mtime,
    content: Buffer.from(content),
  };
}

interface CountingSource extends TranscriptSource {
  calls: number;
}

function archiveSource(stream: Readable): CountingSource {
  const source: CountingSource = {
    calls: 0,
    openProjectsArchive: async (): Promise<ProjectsArchive> => {
      source.calls += 1;
      return { kind: "archive", ...watchArchive(stream), close: async () => {} };
    },
  };
  return source;
}

function kindSource(kind: "no-container" | "no-projects"): CountingSource {
  const source: CountingSource = {
    calls: 0,
    openProjectsArchive: async (): Promise<ProjectsArchive> => {
      source.calls += 1;
      return { kind };
    },
  };
  return source;
}

function throwingSource(error: Error): CountingSource {
  const source: CountingSource = {
    calls: 0,
    openProjectsArchive: async (): Promise<ProjectsArchive> => {
      source.calls += 1;
      throw error;
    },
  };
  return source;
}

/** An ended stream of `rows` as a tar. */
async function endedTar(rows: readonly FixtureEntry[]): Promise<PassThrough> {
  const stream = new PassThrough();
  stream.end(await tarOf(rows));
  return stream;
}

// Building this archive with one `pack.entry` per entry took 2.2-5.4 s of wall time under the
// combined load and never yields to timers, so the timeout fired late. The extract in the capture
// still parses every header.
async function overCapArchive(): Promise<PassThrough> {
  const row: FixtureEntry = { name: "projects/d/", type: "directory", uid: 1000, mtime: AT_FLOOR };
  const header = (await tarOf([row])).subarray(0, TAR_BLOCK);
  const stream = new PassThrough();
  stream.end(Buffer.concat([...Array.from({ length: ENTRIES_OVER_CAP }, () => header), TAR_END]));
  return stream;
}

async function oneSessionSource(): Promise<CountingSource> {
  return archiveSource(await endedTar([sessionRow(S1, "x\n", AT_FLOOR)]));
}

async function listing(dir: string): Promise<string[]> {
  return (await readdir(dir, { recursive: true })).sort();
}

function post(app: TestApp["app"], url: string): Promise<LightMyRequestResponse> {
  return app.inject({ method: "POST", url, headers: AUTHORIZED });
}

interface InvalidRow {
  case: string;
  attemptId: (attemptId: string) => string;
  /** The query string without `?`; `null` sends none. A `+` is sent as `%2B`: Fastify reads a bare one as a space. */
  query: string | null;
  userId?: string;
  code: string;
  message: string;
}

const ATTEMPT_ID_REFUSED = {
  code: "invalid-transcript-request",
  message: "invalid transcript request: attemptId",
};
const SINCE_REFUSED = {
  code: "invalid-transcript-request",
  message: "invalid transcript request: since",
};
const sameId = (attemptId: string): string => attemptId;

const INVALID_ROWS: InvalidRow[] = [
  {
    case: "a: an uppercase attempt id",
    attemptId: (a) => a.toUpperCase(),
    query: `since=${SINCE}`,
    ...ATTEMPT_ID_REFUSED,
  },
  {
    case: "b: an attempt id one digit short",
    attemptId: (a) => a.slice(0, -1),
    query: `since=${SINCE}`,
    ...ATTEMPT_ID_REFUSED,
  },
  { case: "d: no since", attemptId: sameId, query: null, ...SINCE_REFUSED },
  {
    case: "e: a since without a zone",
    attemptId: sameId,
    query: "since=2026-12-04T10:00:00",
    ...SINCE_REFUSED,
  },
  {
    case: "f: a since with an offset",
    attemptId: sameId,
    query: "since=2026-12-04T10:00:00%2B01:00",
    ...SINCE_REFUSED,
  },
  {
    case: "g: February 30",
    attemptId: sameId,
    query: "since=2026-02-30T00:00:00Z",
    ...SINCE_REFUSED,
  },
  { case: "h: hour 24", attemptId: sameId, query: "since=2026-12-04T24:00:00Z", ...SINCE_REFUSED },
  {
    case: "i: an expanded year",
    attemptId: sameId,
    query: "since=%2B020000-01-01T00:00:00.000Z",
    ...SINCE_REFUSED,
  },
  { case: "j: month 13", attemptId: sameId, query: "since=2026-13-01T00:00:00Z", ...SINCE_REFUSED },
  {
    case: "k: a repeated since",
    attemptId: sameId,
    query: "since=2026-12-04T10:00:00Z&since=2026-12-04T10:00:00Z",
    ...SINCE_REFUSED,
  },
  {
    case: "l: a bad user id before a bad attempt id",
    attemptId: () => "x",
    query: null,
    userId: "bad.id",
    code: "invalid-workspace-key",
    message: "invalid workspace key: userId",
  },
  {
    case: "m: a bad attempt id before a missing since",
    attemptId: () => "x",
    query: null,
    ...ATTEMPT_ID_REFUSED,
  },
];

const PATH_ROWS: { case: string; attemptId: (attemptId: string) => string }[] = [
  { case: "p1: the id then an encoded climb", attemptId: (a) => `${a}%2F..%2F..%2F..` },
  { case: "p2: an encoded climb then the id", attemptId: (a) => `..%2F..%2F${a}` },
  { case: "p3: a character after the id", attemptId: (a) => `${a}x` },
  { case: "p4: a character before the id", attemptId: (a) => `x${a}` },
];

describe("POST W/transcripts/:attemptId", () => {
  let attemptId = "";

  beforeEach(() => {
    attemptId = randomUUID();
  });

  it("U-route-capture-captured: answers 200 captured with the stored path, keeps the session at or after since's second (S1 at 10:00:00.000, since .500) and redacts the configured key", async () => {
    const source = archiveSource(
      await endedTar([
        sessionRow(S1, `{"text":"${ROUTE_AGENT_KEY}"}\n`, AT_FLOOR),
        sessionRow(S2, "x\n", BEFORE_FLOOR),
      ]),
    );
    const { app, logs } = openApp(root, source);

    const response = await post(app, `${capturePath(attemptId)}?since=2026-12-04T10:00:00.500Z`);

    const attempt = `user-u/attempt-${attemptId}`;
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ outcome: "captured", transcriptPath: attempt });
    expect(await listing(root)).toEqual(["user-u", attempt, `${attempt}/${S1}.jsonl`]);
    expect(await readFile(join(root, attempt, `${S1}.jsonl`), "utf8")).toBe(
      `{"text":"${REDACTION_MARKER}"}\n`,
    );
    expect(source.calls).toBe(1);
    expect(logs()).toContain(
      `transcript capture captured: workspace ${workspaceId(INSTANCE, KEY)} attempt ${attemptId} files=1 `,
    );
    expect(logs()).not.toContain(ROUTE_AGENT_KEY);
  });

  it("U-route-capture-existing: answers 200 existing for an attempt already stored, without reading the workspace", async () => {
    const attempt = join(root, "user-u", `attempt-${attemptId}`);
    await mkdir(attempt, { recursive: true });
    await writeFile(join(attempt, `${S1}.jsonl`), SYNTHETIC_LINE);
    const source = await oneSessionSource();
    const { app } = openApp(root, source);

    const response = await post(app, `${capturePath(attemptId)}?since=${SINCE}`);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      outcome: "existing",
      transcriptPath: `user-u/attempt-${attemptId}`,
    });
    expect(source.calls).toBe(0);
  });

  it("U-route-capture-no-sessions: answers 200 no-sessions with a null path when the workspace has no session tree", async () => {
    const { app } = openApp(root, kindSource("no-projects"));

    const response = await post(app, `${capturePath(attemptId)}?since=2026-12-04T10:00:00Z`);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ outcome: "no-sessions", transcriptPath: null });
    expect(await listing(root)).toEqual([]);
  });

  it("U-route-capture-no-container: answers 200 no-container with a null path when only the volume exists", async () => {
    const { app } = openApp(root, kindSource("no-container"));

    const response = await post(app, `${capturePath(attemptId)}?since=2026-12-04T10:00:00.5Z`);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ outcome: "no-container", transcriptPath: null });
  });

  it("U-route-capture-404: answers workspace-not-found when neither container nor volume exists", async () => {
    const { app } = openApp(root, throwingSource(new WorkspaceNotFoundError("id")));

    const response = await post(app, `${capturePath(attemptId)}?since=${SINCE}`);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "workspace-not-found" } });
  });

  it("U-route-capture-422: refuses an archive past the entry cap whole", async () => {
    const { app } = openApp(root, archiveSource(await overCapArchive()));

    const response = await post(app, `${capturePath(attemptId)}?since=${SINCE}`);

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({
      error: {
        code: "transcript-too-large",
        message: "transcript too large: entries over 20000 entries",
      },
    });
    expect(await listing(root)).toEqual(["user-u"]);
  });

  it("U-route-capture-500-root: answers transcript-store-failed for a missing store root before reading the workspace", async () => {
    const source = await oneSessionSource();
    const { app, logs } = openApp(join(parent, "absent"), source);

    const response = await post(app, `${capturePath(attemptId)}?since=${SINCE}`);

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: "transcript-store-failed",
        message: "transcript store failed: capture (root ENOENT)",
      },
    });
    expect(source.calls).toBe(0);
    expect(response.body).not.toContain(parent);
    expect(logs()).not.toContain(parent);
  });

  it("U-route-capture-401: answers 401 without the secret and reads nothing", async () => {
    const source = await oneSessionSource();
    const { app } = openApp(root, source);

    const response = await app.inject({
      method: "POST",
      url: `${capturePath(attemptId)}?since=${SINCE}`,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(source.calls).toBe(0);
    expect(await listing(root)).toEqual([]);
  });

  it.each(INVALID_ROWS)(
    "U-route-capture-400: answers $code for $case",
    async ({ attemptId: idOf, query, userId, code, message }) => {
      const source = await oneSessionSource();
      const { app } = openApp(join(parent, "absent"), source);
      const path = capturePath(idOf(attemptId), userId);

      const response = await post(app, query === null ? path : `${path}?${query}`);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: { code, message } });
      expect(source.calls).toBe(0);
    },
  );

  it.each(PATH_ROWS)(
    "U-route-capture-400-path: refuses a path-shaped attempt id before any file system call ($case)",
    async ({ attemptId: idOf }) => {
      const source = await oneSessionSource();
      const { app } = openApp(root, source);

      const response = await post(app, `${capturePath(idOf(attemptId))}?since=${SINCE}`);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: ATTEMPT_ID_REFUSED });
      expect(source.calls).toBe(0);
      expect(await listing(parent)).toEqual(["store"]);
    },
  );

  it("U-route-capture-400-no-source: answers 400 for a since that is no real date without reading the workspace or writing the store", async () => {
    const source = await oneSessionSource();
    const { app } = openApp(root, source);

    const response = await post(app, `${capturePath(attemptId)}?since=2026-02-30T00:00:00Z`);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: SINCE_REFUSED });
    expect(source.calls).toBe(0);
    expect(await listing(root)).toEqual([]);
  });

  it("U-route-capture-lock: a delete of the user sent during a capture settles only after the capture", async () => {
    const tar = await tarOf([sessionRow(S1, "x\n", AT_FLOOR)]);
    const stream = new PassThrough();
    stream.write(tar.subarray(0, TAR_BLOCK));
    const source = archiveSource(stream);
    const { app } = openApp(root, source);

    const capturing = post(app, `${capturePath(attemptId)}?since=${SINCE}`);
    const pollUntil = Date.now() + POLL_LIMIT_MS;
    while (source.calls !== 1 && Date.now() < pollUntil) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    let isDeleteSettled = false;
    // With the secret: without it the root hook's 401 would settle at once, lock or not.
    const deleting = app
      .inject({ method: "DELETE", url: "/v1/users/u/transcripts", headers: AUTHORIZED })
      .then((response) => {
        isDeleteSettled = true;
        return response;
      });
    await sleep(LOCK_WAIT_MS);
    const settledWhileHeld = isDeleteSettled;
    stream.end(tar.subarray(TAR_BLOCK));

    const captured = await capturing;
    const deleted = await deleting;
    expect(source.calls).toBe(1);
    expect(settledWhileHeld).toBe(false);
    expect([captured.statusCode, captured.json()]).toEqual([
      200,
      { outcome: "captured", transcriptPath: `user-u/attempt-${attemptId}` },
    ]);
    expect(deleted.statusCode).toBe(204);
    expect(await exists(join(root, "user-u"))).toBe(false);
  });
});

const A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const B = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e";
const PATH_REFUSED = {
  code: "invalid-transcript-request",
  message: "invalid transcript request: path",
};

describe("GET /v1/users/:userId/transcripts/*", () => {
  /** Stores one session file of `userId`'s attempt `A` and returns the attempt's stored path. */
  async function storeSession(userId: string): Promise<string> {
    const attempt = storedPath(userId, A);
    await mkdir(join(root, attempt), { recursive: true });
    await writeFile(join(root, attempt, `${S1}.jsonl`), SYNTHETIC_LINE);
    return attempt;
  }

  function get(app: TestApp["app"], rest: string, userId = "u"): Promise<LightMyRequestResponse> {
    const url = `/v1/users/${userId}/transcripts/${rest}`;
    return app.inject({ method: "GET", url, headers: AUTHORIZED });
  }

  it("U-route-read: lists and serves what a capture stored, by the path the capture returned", async () => {
    const { app } = openApp(root, await oneSessionSource());
    const captured = await post(app, `${capturePath(A)}?since=${SINCE}`);
    const { transcriptPath } = captured.json<{ transcriptPath: string }>();

    const list = await get(app, transcriptPath);
    const [listed] = list.json<{ files: { name: string }[] }>().files;
    const file = await get(app, `${transcriptPath}/${listed?.name ?? ""}`);

    expect([list.statusCode, list.headers["content-type"], list.json()]).toEqual([
      200,
      "application/json; charset=utf-8",
      { files: [{ name: `${S1}.jsonl`, bytes: 2 }] },
    ]);
    expect([file.statusCode, file.headers["content-type"], file.body]).toEqual([
      200,
      "application/x-ndjson",
      "x\n",
    ]);
  });

  it("U-route-read-encoded: answers a path with an encoded slash as the plain path", async () => {
    const attempt = await storeSession("u");
    const { app } = openApp(root);

    const plain = await get(app, attempt);
    const encoded = await get(app, `user-u%2Fattempt-${A}`);

    expect(plain.statusCode).toBe(200);
    expect([encoded.statusCode, encoded.body]).toEqual([plain.statusCode, plain.body]);
  });

  it.each([
    { case: "q1 an encoded parent segment", rest: `%2e%2e%2Fattempt-${A}`, ...PATH_REFUSED },
    { case: "q2 a parent segment, its slash encoded", rest: `..%2Fattempt-${A}`, ...PATH_REFUSED },
    {
      case: "q3 an encoded climb to another user",
      rest: `user-u%2Fattempt-${A}%2F..%2F..%2Fuser-v%2Fattempt-${B}`,
      ...PATH_REFUSED,
    },
    { case: "q4 an empty path", rest: "", ...PATH_REFUSED },
    {
      case: "q5 a bad user id before a bad path",
      rest: "x",
      userId: "bad.id",
      code: "invalid-workspace-key",
      message: "invalid workspace key: userId",
    },
    { case: "q6 an encoded NUL at the end", rest: `user-u/attempt-${A}%00`, ...PATH_REFUSED },
  ])("U-route-read-400: answers $code for $case", async ({ rest, userId, code, message }) => {
    // A file system call under a missing root would answer its 500 instead.
    const { app } = openApp(join(parent, "absent"));

    const response = await get(app, rest, userId);

    expect([response.statusCode, response.json()]).toEqual([400, { error: { code, message } }]);
  });

  it("U-route-read-404: answers another user's attempt exactly as a missing one", async () => {
    const othersAttempt = await storeSession("v");
    const { app } = openApp(root);

    const others = await get(app, othersAttempt);
    const missing = await get(app, storedPath("u", A));

    const notFound = [
      404,
      { error: { code: "transcript-not-found", message: "transcript not found" } },
    ];
    expect([others.statusCode, others.json()]).toEqual(notFound);
    expect([missing.statusCode, missing.json()]).toEqual(notFound);
  });

  it("U-route-read-500: answers transcript-store-failed for a missing root, with no path in the body or the log", async () => {
    const { app, logs } = openApp(join(parent, "absent"));

    const response = await get(app, storedPath("u", A));

    const message = "transcript store failed: read (root ENOENT)";
    expect([response.statusCode, response.json()]).toEqual([
      500,
      { error: { code: "transcript-store-failed", message } },
    ]);
    expect(logs()).toContain(message);
    expect(response.body).not.toContain(parent);
    expect(logs()).not.toContain(parent);
  });

  it("U-route-read-401: answers 401 without the secret", async () => {
    const attempt = await storeSession("u");
    const { app } = openApp(root);

    const response = await app.inject({
      method: "GET",
      url: `/v1/users/u/transcripts/${attempt}/${S1}.jsonl`,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(response.body).not.toContain(SYNTHETIC_LINE.trim());
  });

  it("U-route-read-head: answers HEAD 404", async () => {
    const attempt = await storeSession("u");
    const { app } = openApp(root);

    const response = await app.inject({
      method: "HEAD",
      url: `/v1/users/u/transcripts/${attempt}/${S1}.jsonl`,
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(404);
  });

  it("U-route-read-timeout: declares no handlerTimeout, which could drop an open file unsent", () => {
    const { routes } = openApp(root);

    const read = routes.find(({ method, url }) => method === "GET" && url === READ_ROUTE);

    expect(read).toEqual({ method: "GET", url: READ_ROUTE, hasHandlerTimeout: false });
  });

  it("U-route-read-log: logs no attempt id and no session name for a GET that reaches the route", async () => {
    const attempt = await storeSession("u");
    const { app, logs } = openApp(root);

    const statuses: number[] = [];
    for (const rest of [
      attempt,
      `${attempt}/${S1}.jsonl`,
      `${attempt}/${S2}.jsonl`,
      `%2e%2e%2F${S1}.jsonl`,
    ]) {
      statuses.push((await get(app, rest)).statusCode);
    }
    await app.inject({ method: "GET", url: "/v1/settings", headers: AUTHORIZED });

    expect(statuses).toEqual([200, 200, 404, 400]);
    // Another route's line shows that the sink works, so the absences below mean something.
    expect(logs()).toContain("/v1/settings");
    for (const name of [A, S1, S2]) expect(logs()).not.toContain(name);
  });
});
