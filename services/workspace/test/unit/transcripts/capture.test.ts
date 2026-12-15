import { randomUUID } from "node:crypto";
import {
  chmod,
  type FileHandle,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { PassThrough, type Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DockerApiError,
  DockerResponseShapeError,
  DockerUnavailableError,
  TranscriptStoreError,
  TranscriptTooLargeError,
  WorkspaceNotFoundError,
} from "../../../src/errors.js";
import { type WorkspaceKey, workspaceId } from "../../../src/identity.js";
import { errorKind } from "../../../src/log-fields.js";
import type { ServiceLog } from "../../../src/manager.js";
import {
  CAPTURE_CAPS,
  type CaptureCaps,
  type CaptureDeps,
  type CaptureRequest,
  type CaptureResult,
  TranscriptCapture,
} from "../../../src/transcripts/capture.js";
import { REDACTION_MARKER } from "../../../src/transcripts/redact.js";
import {
  type ProjectsArchive,
  type TranscriptSource,
  watchArchive,
} from "../../../src/transcripts/source.js";
import { TranscriptStore } from "../../../src/transcripts/store.js";
import { deferred } from "../../support/fake-check.js";
import { type FixtureEntry, tarOf } from "../../support/tar-fixture.js";

// Every test builds its store under its own mkdtemp parent and asserts only below it. Archives are
// synthetic tars; the sources stand in for Docker.

const INSTANCE = "local";
const KEY: WorkspaceKey = { userId: "u", courseId: "course-a", lessonId: "lesson-a" };
const PROJECT_DIR = "projects/-workspace-home-work";
const ZERO_COUNTS = "files=0 bytes=0 skipped=0 refused=0 old=0 redactions=0";
const NOW = new Date(Math.floor(Date.now() / 1000) * 1000);
const TAR_BLOCK = 512;
/** Long enough that a delete not waiting for the lock would have settled by then. */
const LOCK_WAIT_MS = 500;
const MIB = 1024 * 1024;
/** How long a capture must stay pending while its awaited helper removal is held. */
const CLOSE_PENDING_MS = 50;
/** An answer that does not wait for a held removal arrives well within this. */
const EARLY_ANSWER_CAP_MS = 1000;
const isRoot = process.getuid?.() === 0;

let parent = "";
let root = "";
let attemptId = "";

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "t367-capture-"));
  root = join(parent, "store");
  await mkdir(root);
  attemptId = randomUUID();
});

afterEach(async () => {
  const userDirectory = join(root, "user-u");
  const restore = (path: string): Promise<void> => chmod(path, 0o755).catch(() => undefined);
  await restore(root);
  await restore(userDirectory);
  const names = await readdir(userDirectory).catch(() => []);
  for (const name of names.filter((entry) => entry.startsWith(".staging-"))) {
    await restore(join(userDirectory, name));
  }
  await rm(parent, { recursive: true, force: true });
});

// --- archive rows and sources ---

function sessionName(id: string, project = PROJECT_DIR): string {
  return `${project}/${id}.jsonl`;
}

function fileRow(name: string, content: string, extra: Partial<FixtureEntry> = {}): FixtureEntry {
  return { name, type: "file", uid: 1000, mtime: NOW, content: Buffer.from(content), ...extra };
}

function directoryRow(name: string): FixtureEntry {
  return { name, type: "directory", uid: 1000, mtime: NOW };
}

/** The offset right after an entry's padded content, for an entry of `size` bytes at `start`. */
function entryEnd(start: number, size: number): number {
  return start + TAR_BLOCK + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
}

/** A stream holding `bytes` as writes of at most `chunkSize`, ended unless `end` is false. */
function streamOf(bytes: Buffer, options: { chunkSize?: number; end?: boolean } = {}): PassThrough {
  const stream = new PassThrough();
  const chunkSize = options.chunkSize ?? bytes.length;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    stream.write(bytes.subarray(offset, offset + chunkSize));
  }
  if (options.end ?? true) stream.end();
  return stream;
}

/** Resolves only after every write and the end, so the capture gets a source already fed. */
async function tarSource(
  rows: readonly FixtureEntry[],
  options: { chunkSize?: number; end?: boolean } = {},
): Promise<PassThrough> {
  return streamOf(await tarOf(rows), options);
}

interface CountingSource extends TranscriptSource {
  calls: number;
}

/**
 * Hands over `stream` as Docker's archive; `afterOpen` runs once the archive was returned, and `close` stands in for
 * the helper's removal.
 */
function archiveSource(
  stream: Readable,
  afterOpen?: () => void,
  close: () => Promise<void> = async () => {},
): CountingSource {
  const source: CountingSource = {
    calls: 0,
    openProjectsArchive: async (): Promise<ProjectsArchive> => {
      source.calls += 1;
      if (afterOpen !== undefined) setImmediate(afterOpen);
      return { kind: "archive", ...watchArchive(stream), close };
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

function missingWorkspaceSource(): CountingSource {
  const source: CountingSource = {
    calls: 0,
    openProjectsArchive: async (): Promise<ProjectsArchive> => {
      source.calls += 1;
      throw new WorkspaceNotFoundError("wks-local-x");
    },
  };
  return source;
}

// --- capture, log and store helpers ---

function captureWith(source: TranscriptSource, deps: Partial<CaptureDeps> = {}): TranscriptCapture {
  return new TranscriptCapture({
    store: new TranscriptStore(root),
    source,
    agentApiKey: null,
    instance: INSTANCE,
    ...deps,
  });
}

function requestOf(since = new Date(0), key = KEY): CaptureRequest {
  return { key, attemptId, since };
}

type Line = [level: "info" | "warn", line: string];

function logs(): { log: ServiceLog; lines: Line[] } {
  const lines: Line[] = [];
  return {
    log: {
      info: (line: string) => lines.push(["info", line]),
      warn: (line: string) => lines.push(["warn", line]),
    },
    lines,
  };
}

function subjectOf(key = KEY): string {
  return `workspace ${workspaceId(INSTANCE, key)} attempt ${attemptId}`;
}

function outcomeLine(outcome: string, counts = ZERO_COUNTS, key = KEY): Line {
  return ["info", `transcript capture ${outcome}: ${subjectOf(key)} ${counts}`];
}

function failedLine(phase: "reading" | "writing", code: string): Line {
  return ["warn", `transcript capture failed while ${phase}: ${subjectOf()} code ${code}`];
}

function removalLine(code: string): Line {
  return ["warn", `transcript staging removal failed: ${subjectOf()} code ${code}`];
}

function unreadableLine(kind: string): Line {
  return [
    "warn",
    `transcript capture failed with an unreadable archive: ${subjectOf()} kind ${kind}`,
  ];
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("the capture resolved where a rejection was expected");
    },
    (error: unknown) => error,
  );
}

async function listing(directory: string): Promise<string[]> {
  return (await readdir(directory, { recursive: true })).sort();
}

async function userNames(): Promise<string[]> {
  return (await readdir(join(root, "user-u"))).sort();
}

async function stagingNames(): Promise<string[]> {
  return (await userNames()).filter((name) => name.startsWith(".staging-"));
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  );
}

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

function attemptPath(id = attemptId): string {
  return join(root, "user-u", `attempt-${id}`);
}

async function expectNothingKept(result: CaptureResult): Promise<void> {
  expect(result).toEqual({ outcome: "no-sessions", transcriptPath: null });
  expect(await listing(parent)).toEqual(["store", "store/user-u"]);
}

async function expectNoStagingOrAttempt(): Promise<void> {
  const names = await userNames();
  expect(
    names.filter((name) => name.startsWith(".staging-") || name.startsWith("attempt-")),
  ).toEqual([]);
}

// --- write and sync seams ---

async function writeAll(handle: FileHandle, chunk: Buffer): Promise<void> {
  let offset = 0;
  while (offset < chunk.length) {
    offset += (await handle.write(chunk, offset, chunk.length - offset)).bytesWritten;
  }
}

async function realSync(path: string): Promise<void> {
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** The real write, counting every call and the bytes passed to it; `onWrite` runs before a call. */
class RecordingWrite {
  bytes = 0;
  calls = 0;
  #settled = 0;
  #waiters: { count: number; resolve: () => void }[] = [];
  readonly #onWrite: ((callIndex: number) => Promise<void>) | undefined;

  constructor(onWrite?: (callIndex: number) => Promise<void>) {
    this.#onWrite = onWrite;
  }

  readonly write = async (handle: FileHandle, chunk: Buffer): Promise<void> => {
    const callIndex = this.calls;
    this.calls += 1;
    this.bytes += chunk.length;
    await this.#onWrite?.(callIndex);
    try {
      await writeAll(handle, chunk);
    } finally {
      this.#settled += 1;
      for (const waiter of this.#waiters.filter(({ count }) => count <= this.#settled)) {
        waiter.resolve();
      }
    }
  };

  /** Resolves once `count` writes have settled. */
  settledAt(count: number): Promise<void> {
    if (this.#settled >= count) return Promise.resolve();
    return new Promise((resolve) => this.#waiters.push({ count, resolve }));
  }
}

/** A write that starts, then waits for `release()` before writing. */
function blockingWrite(): {
  write: (handle: FileHandle, chunk: Buffer) => Promise<void>;
  started: Promise<void>;
  release: () => void;
} {
  let release = (): void => undefined;
  let markStarted = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const write = async (handle: FileHandle, chunk: Buffer): Promise<void> => {
    markStarted();
    await released;
    await writeAll(handle, chunk);
  };
  return { write, started, release: () => release() };
}

interface CloseRow {
  row: string;
  arrange: () => Promise<{ stream: PassThrough; deps?: Partial<CaptureDeps> }>;
  /** The outcome, or the class of the error the capture rejects with. */
  answer: string;
}

/** Two session files that a cap of one entry refuses while the stream has not ended. */
async function refusedSource(close: () => Promise<void>): Promise<CountingSource> {
  const sessions = [
    fileRow(sessionName(randomUUID()), "a\n"),
    fileRow(sessionName(randomUUID()), "b\n"),
  ];
  return archiveSource(await tarSource(sessions, { end: false }), undefined, close);
}

function errnoError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

function failingWrite(code: string, before?: () => Promise<void>): () => Promise<void> {
  return async (): Promise<void> => {
    await before?.();
    throw errnoError("fixture write", code);
  };
}

/** Destroys `stream` with `reset` while the staging open is pending, then opens for real. */
function resettingOpen(stream: PassThrough, reset: Error): NonNullable<CaptureDeps["openFile"]> {
  return async (path, flags, mode) => {
    stream.destroy(reset);
    // streamx's destroy steps and Node's error emission all run before the next macrotask.
    await new Promise((resolve) => setImmediate(resolve));
    return open(path, flags, mode);
  };
}

function failingSync(pathSuffix: string, code: string): (path: string) => Promise<void> {
  return async (path) => {
    if (path.endsWith(pathSuffix)) throw errnoError("fixture sync", code);
    await realSync(path);
  };
}

async function openFds(): Promise<number> {
  return (await readdir("/dev/fd")).length;
}

describe("TranscriptCapture", () => {
  it("U-cap-keep: keeps every top-level session file byte for byte with private modes", async () => {
    const [u1, u2] = [randomUUID(), randomUUID()];
    const [c1, c2] = ['{"n":1}\n', '{"n":2}\n{"n":3}\n'];
    const source = await tarSource([
      directoryRow("projects/"),
      directoryRow(`${PROJECT_DIR}/`),
      fileRow(sessionName(u1), c1),
      directoryRow("projects/-other/"),
      fileRow(sessionName(u2, "projects/-other"), c2),
    ]);

    const result = await captureWith(archiveSource(source)).capture(requestOf(), logs().log);

    expect(result).toEqual({ outcome: "captured", transcriptPath: `user-u/attempt-${attemptId}` });
    expect((await readdir(attemptPath())).sort()).toEqual([`${u1}.jsonl`, `${u2}.jsonl`].sort());
    expect(await readFile(join(attemptPath(), `${u1}.jsonl`), "utf8")).toBe(c1);
    expect(await readFile(join(attemptPath(), `${u2}.jsonl`), "utf8")).toBe(c2);
    expect(await modeOf(join(attemptPath(), `${u1}.jsonl`))).toBe(0o600);
    expect(await modeOf(join(attemptPath(), `${u2}.jsonl`))).toBe(0o600);
    expect(await modeOf(attemptPath())).toBe(0o700);
    expect(await modeOf(join(root, "user-u"))).toBe(0o700);
    expect(await userNames()).toEqual([`attempt-${attemptId}`]);
  });

  it("U-cap-since: keeps a file of the floored since second and skips an older one", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const source = await tarSource([
      fileRow(sessionName(a), "a\n", { mtime: new Date("2026-12-04T10:00:00Z") }),
      fileRow(sessionName(b), "b\n", { mtime: new Date("2026-12-04T09:59:59Z") }),
    ]);
    const since = new Date("2026-12-04T10:00:00.500Z");

    const result = await captureWith(archiveSource(source)).capture(requestOf(since), logs().log);

    expect(result.outcome).toBe("captured");
    expect(await readdir(attemptPath())).toEqual([`${a}.jsonl`]);
  });

  it("U-cap-duplicate: keeps the first of two files with one session id", async () => {
    const id = randomUUID();
    const source = await tarSource([
      fileRow(sessionName(id, "projects/a"), "content A\n"),
      fileRow(sessionName(id, "projects/b"), "content B\n"),
    ]);

    const result = await captureWith(archiveSource(source)).capture(requestOf(), logs().log);

    expect(result.outcome).toBe("captured");
    expect(await readdir(attemptPath())).toEqual([`${id}.jsonl`]);
    expect(await readFile(join(attemptPath(), `${id}.jsonl`), "utf8")).toBe("content A\n");
  });

  it.each([
    {
      row: "no-container",
      source: () => kindSource("no-container"),
      expected: { outcome: "no-container", transcriptPath: null },
      line: "no-container",
    },
    {
      row: "no-projects",
      source: () => kindSource("no-projects"),
      expected: { outcome: "no-sessions", transcriptPath: null },
      line: "no-sessions",
    },
  ])(
    "U-cap-sources: answers $expected.outcome with zero counts and creates nothing ($row)",
    async ({ source, expected, line }) => {
      const { log, lines } = logs();

      const result = await captureWith(source()).capture(requestOf(), log);

      expect(result).toEqual(expected);
      expect(lines).toEqual([outcomeLine(line)]);
      expect(await listing(parent)).toEqual(["store"]);
    },
  );

  it("U-cap-sources: rejects with WorkspaceNotFoundError and creates nothing (workspace missing)", async () => {
    const error = await rejectionOf(
      captureWith(missingWorkspaceSource()).capture(requestOf(), logs().log),
    );

    expect(error).toBeInstanceOf(WorkspaceNotFoundError);
    expect(await listing(parent)).toEqual(["store"]);
  });

  it("U-cap-existing: answers existing for an attempt directory without calling the source (directory)", async () => {
    await mkdir(attemptPath(), { recursive: true });
    const source = kindSource("no-projects");
    const { log, lines } = logs();

    const result = await captureWith(source).capture(requestOf(), log);

    expect(result).toEqual({ outcome: "existing", transcriptPath: `user-u/attempt-${attemptId}` });
    expect(lines).toEqual([outcomeLine("existing")]);
    expect(source.calls).toBe(0);
  });

  it.each([
    {
      row: "symlink",
      arrange: async (): Promise<void> => {
        await mkdir(join(parent, "elsewhere"));
        await mkdir(join(root, "user-u"));
        await symlink(join(parent, "elsewhere"), attemptPath());
      },
      reason: "not-a-directory",
    },
    {
      row: "file",
      arrange: async (): Promise<void> => {
        await mkdir(join(root, "user-u"));
        await writeFile(attemptPath(), "x");
      },
      reason: "not-a-directory",
    },
    {
      row: "user directory a file",
      arrange: (): Promise<void> => writeFile(join(root, "user-u"), "x"),
      reason: "ENOTDIR",
    },
  ])(
    "U-cap-existing: refuses an attempt path that is not a directory without calling the source ($row)",
    async ({ arrange, reason }) => {
      await arrange();
      const source = kindSource("no-projects");

      const error = await rejectionOf(captureWith(source).capture(requestOf(), logs().log));

      expect(error).toBeInstanceOf(TranscriptStoreError);
      expect(error).toMatchObject({ operation: "capture", reason });
      expect(source.calls).toBe(0);
    },
  );

  it.each([
    { row: "missing", rootName: "absent", reason: "root ENOENT" },
    { row: "file", rootName: "file", reason: "root not-a-directory" },
  ])(
    "U-cap-root-missing: refuses a missing or file root before the source, with no path ($row)",
    async ({ rootName, reason }) => {
      await writeFile(join(parent, "file"), "x");
      const source = kindSource("no-projects");
      const store = new TranscriptStore(join(parent, rootName));

      const error = await rejectionOf(
        captureWith(source, { store }).capture(requestOf(), logs().log),
      );

      expect(error).toBeInstanceOf(TranscriptStoreError);
      expect(error).toMatchObject({ operation: "capture", reason });
      expect(error instanceof Error && error.message.includes(parent)).toBe(false);
      expect(source.calls).toBe(0);
    },
  );

  it("U-cap-destroy: refuses a symlinked user directory, destroys the stream and writes nothing through it", async () => {
    await mkdir(join(parent, "elsewhere"));
    await symlink(join(parent, "elsewhere"), join(root, "user-u"));
    const stream = await tarSource([fileRow(sessionName(randomUUID()), "x\n")]);
    const source = archiveSource(stream);

    const error = await rejectionOf(captureWith(source).capture(requestOf(), logs().log));

    expect(error).toBeInstanceOf(TranscriptStoreError);
    expect(error).toMatchObject({ operation: "capture", reason: "not-a-directory" });
    expect(source.calls).toBe(1);
    expect(stream.destroyed).toBe(true);
    expect(await readdir(join(parent, "elsewhere"))).toEqual([]);
  });

  it("U-cap-leftover: removes this attempt's leftover staging and keeps another attempt's", async () => {
    const other = randomUUID();
    await mkdir(join(root, "user-u", `.staging-${attemptId}-old`), { recursive: true });
    await writeFile(join(root, "user-u", `.staging-${attemptId}-old`, "x"), "x");
    await mkdir(join(root, "user-u", `.staging-${other}-old`));
    const source = await tarSource([fileRow(sessionName(randomUUID()), "x\n")]);

    await captureWith(archiveSource(source)).capture(requestOf(), logs().log);

    expect(await userNames()).toEqual([`.staging-${other}-old`, `attempt-${attemptId}`]);
  });

  it("U-cap-atomic: shows only a staging directory while the archive streams, then the attempt", async () => {
    const content = "y".repeat(1000);
    const tar = await tarOf([fileRow(sessionName(randomUUID()), content)]);
    const cut = TAR_BLOCK + content.length / 2;
    const stream = streamOf(tar.subarray(0, cut), { end: false });
    const recorder = new RecordingWrite();
    const capturing = captureWith(archiveSource(stream), { write: recorder.write }).capture(
      requestOf(),
      logs().log,
    );

    await recorder.settledAt(1);
    const midway = await userNames();
    stream.end(tar.subarray(cut));
    const result = await capturing;

    expect(midway).toHaveLength(1);
    expect(midway[0]?.startsWith(`.staging-${attemptId}-`)).toBe(true);
    expect(result.outcome).toBe("captured");
    expect(await userNames()).toEqual([`attempt-${attemptId}`]);
  });

  it.each([
    { row: "subagents", name: `projects/p/${randomUUID()}/subagents/${randomUUID()}.jsonl` },
    { row: "tool-results", name: `projects/p/${randomUUID()}/tool-results/x.txt` },
    { row: "credentials", name: ".credentials.json" },
    { row: "history", name: "history.jsonl" },
    { row: "leading slash", name: `/projects/p/${randomUUID()}.jsonl` },
    { row: "dot-dot back into projects", name: `projects/../projects/p/${randomUUID()}.jsonl` },
    { row: "dot project", name: `projects/./p/${randomUUID()}.jsonl` },
    { row: "dot-dot uuid", name: `projects/../${randomUUID()}.jsonl` },
    {
      row: "pax path",
      name: sessionName(randomUUID()),
      pax: { path: `../../etc/${randomUUID()}.jsonl` },
    },
    { row: "uppercase uuid", name: `projects/p/${randomUUID().toUpperCase()}.jsonl` },
    { row: "memory directory", name: `${PROJECT_DIR}/memory/`, type: "directory" as const },
    { row: "memory file", name: `${PROJECT_DIR}/memory/MEMORY.md` },
  ])("U-cap-names: keeps no file whose name is not a top-level session ($row)", async (row) => {
    const entry: FixtureEntry = {
      ...fileRow(row.name, row.type === "directory" ? "" : "secret\n"),
      type: row.type ?? "file",
      pax: row.pax,
    };
    const source = await tarSource([entry]);

    const result = await captureWith(archiveSource(source)).capture(requestOf(), logs().log);

    await expectNothingKept(result);
  });

  it.each([
    { row: "symlink", type: "symlink" as const, linkname: "/etc/hostname" },
    { row: "link", type: "link" as const, linkname: "projects/x" },
    { row: "fifo", type: "fifo" as const },
    { row: "contiguous-file", type: "contiguous-file" as const },
    { row: "directory", type: "directory" as const },
  ])(
    "U-cap-types: refuses an entry with a session name that is not a regular file ($row)",
    async ({ type, linkname }) => {
      const { log, lines } = logs();
      const entry: FixtureEntry = { name: sessionName(randomUUID()), type, uid: 1000, mtime: NOW };
      const source = await tarSource([{ ...entry, linkname }]);

      const result = await captureWith(archiveSource(source)).capture(requestOf(), log);

      await expectNothingKept(result);
      expect(lines).toEqual([
        outcomeLine("no-sessions", "files=0 bytes=0 skipped=0 refused=1 old=0 redactions=0"),
      ]);
    },
  );

  it.each([{ uid: 0 }, { uid: 2000 }])(
    "U-cap-uid: refuses a session file not owned by the learner (uid $uid)",
    async ({ uid }) => {
      const { log, lines } = logs();
      const source = await tarSource([fileRow(sessionName(randomUUID()), "secret\n", { uid })]);

      const result = await captureWith(archiveSource(source)).capture(requestOf(), log);

      await expectNothingKept(result);
      expect(lines).toEqual([
        outcomeLine("no-sessions", "files=0 bytes=0 skipped=0 refused=1 old=0 redactions=0"),
      ]);
    },
  );

  // A 30-byte one-form key: two of them shrink 60 input bytes to 48 output bytes.
  const SHRINK_KEY = "sk-ant-cap-0123456789abcdefghi";
  const SMALL_CAPS: CaptureCaps = {
    maxFileBytes: 64,
    maxTotalBytes: 100,
    maxEntries: 4,
    maxArchiveBytes: 200,
  };

  it.each([
    {
      row: "a file at cap",
      key: null,
      contents: ["x".repeat(64)],
      refusal: null,
      written: 64,
    },
    {
      row: "b file over cap",
      key: null,
      contents: ["x".repeat(65)],
      refusal: { limit: "file", max: 64, message: "transcript too large: file over 64 bytes" },
      written: 0,
    },
    {
      row: "c total over cap",
      key: null,
      contents: ["x".repeat(50), "x".repeat(51)],
      refusal: { limit: "total", max: 100, message: "transcript too large: total over 100 bytes" },
      written: 50,
    },
    {
      row: "f file input shrunk under cap",
      key: SHRINK_KEY,
      contents: [`${SHRINK_KEY}${SHRINK_KEY}abcde`],
      refusal: { limit: "file", max: 64, message: "transcript too large: file over 64 bytes" },
      written: 0,
    },
    {
      row: "g total input shrunk under cap",
      key: SHRINK_KEY,
      contents: [`${SHRINK_KEY}${SHRINK_KEY}`, `${SHRINK_KEY}${"x".repeat(15)}`],
      refusal: { limit: "total", max: 100, message: "transcript too large: total over 100 bytes" },
      written: 48,
    },
  ])(
    "U-cap-caps: refuses an input past a kept-file cap whole and writes nothing past it ($row)",
    async ({ key, contents, refusal, written }) => {
      const recorder = new RecordingWrite();
      const rows = contents.map((content) => fileRow(sessionName(randomUUID()), content));
      const capture = captureWith(archiveSource(await tarSource(rows)), {
        agentApiKey: key,
        caps: SMALL_CAPS,
        write: recorder.write,
      });

      const settled = await capture.capture(requestOf(), logs().log).then(
        (result) => ({ result, error: null }),
        (error: unknown) => ({ result: null, error }),
      );

      if (refusal === null) {
        expect(settled.result?.outcome).toBe("captured");
      } else {
        expect(settled.error).toBeInstanceOf(TranscriptTooLargeError);
        expect(settled.error).toMatchObject(refusal);
        await expectNoStagingOrAttempt();
      }
      expect(recorder.bytes).toBe(written);
    },
  );

  it.each([
    {
      row: "d entries over cap",
      rows: ["projects/", "projects/a/", "projects/b/", "projects/c/", "projects/d/"].map(
        directoryRow,
      ),
      refusal: {
        limit: "entries",
        max: 4,
        message: "transcript too large: entries over 4 entries",
      },
    },
    {
      row: "e archive over cap",
      rows: [
        fileRow("projects/p/notes-1.txt", "n".repeat(100)),
        fileRow("projects/p/notes-2.txt", "n".repeat(101)),
      ],
      refusal: {
        limit: "archive",
        max: 200,
        message: "transcript too large: archive over 200 bytes",
      },
    },
  ])(
    "U-cap-caps: refuses an archive past an input cap whole, writing nothing ($row)",
    async ({ rows, refusal }) => {
      const recorder = new RecordingWrite();
      const capture = captureWith(archiveSource(await tarSource(rows)), {
        caps: SMALL_CAPS,
        write: recorder.write,
      });

      const error = await rejectionOf(capture.capture(requestOf(), logs().log));

      expect(error).toBeInstanceOf(TranscriptTooLargeError);
      expect(error).toMatchObject(refusal);
      await expectNoStagingOrAttempt();
      expect(recorder.bytes).toBe(0);
    },
  );

  it.each([
    {
      row: "o1 file output",
      key: "k",
      contents: ["kkkkk"],
      refusal: { limit: "file", max: 100, message: "transcript too large: file over 100 bytes" },
      written: 0,
    },
    {
      row: "o2 total output",
      key: "k",
      contents: ["kkkk", "kkkk"],
      refusal: { limit: "total", max: 150, message: "transcript too large: total over 150 bytes" },
      written: 96,
    },
    {
      row: "o3 end output",
      key: 'a"',
      contents: [`${"x".repeat(98)}a"`],
      refusal: { limit: "file", max: 100, message: "transcript too large: file over 100 bytes" },
      written: 98,
    },
  ])(
    "U-cap-output: refuses redacted output past a cap before writing the chunk that crosses it ($row)",
    async ({ key, contents, refusal, written }) => {
      const recorder = new RecordingWrite();
      const rows = contents.map((content) => fileRow(sessionName(randomUUID()), content));
      const capture = captureWith(archiveSource(await tarSource(rows)), {
        agentApiKey: key,
        caps: { ...CAPTURE_CAPS, maxFileBytes: 100, maxTotalBytes: 150 },
        write: recorder.write,
      });

      const error = await rejectionOf(capture.capture(requestOf(), logs().log));

      expect(error).toBeInstanceOf(TranscriptTooLargeError);
      expect(error).toMatchObject(refusal);
      await expectNoStagingOrAttempt();
      expect(recorder.bytes).toBe(written);
    },
  );

  it("U-cap-redacts: replaces the agent key across 7-byte chunks in a kept file", async () => {
    const key = "sk-ant-api03-REDACTION-TEST";
    const id = randomUUID();
    const content = `{"a":"${key}"}\n{"b":"x ${key} y"}\n`;
    const source = await tarSource([fileRow(sessionName(id), content)], { chunkSize: 7 });

    await captureWith(archiveSource(source), { agentApiKey: key }).capture(requestOf(), logs().log);

    const kept = await readFile(join(attemptPath(), `${id}.jsonl`), "utf8");
    expect(kept).toBe(content.replaceAll(key, REDACTION_MARKER));
    expect(kept).not.toContain(key);
  });

  it("U-cap-separate-redactors: joins no key across two kept files", async () => {
    const [u1, u2] = [randomUUID(), randomUUID()];
    const source = await tarSource([
      fileRow(sessionName(u1), "first ab"),
      fileRow(sessionName(u2), "cd second"),
    ]);

    await captureWith(archiveSource(source), { agentApiKey: "abcd" }).capture(
      requestOf(),
      logs().log,
    );

    expect(await readFile(join(attemptPath(), `${u1}.jsonl`), "utf8")).toBe("first ab");
    expect(await readFile(join(attemptPath(), `${u2}.jsonl`), "utf8")).toBe("cd second");
  });

  it("U-cap-log: logs one outcome line with exact counts and no archive name, content, key or path", async () => {
    const key = "KEY-CANARY-0123456789";
    const logKey: WorkspaceKey = { ...KEY, userId: "logcanary" };
    const [s1, s2, s3, s4] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const project = "projects/-proj-CANARYNAME";
    const c1 = `{"text":"CONTENT-CANARY ${key}"}\n`;
    const c2 = `{"k":"${key}"}\n`;
    const source = await tarSource([
      directoryRow("projects/"),
      directoryRow(`${project}/`),
      fileRow(sessionName(s1, project), c1),
      fileRow(sessionName(s2, project), c2),
      fileRow(sessionName(s3, project), "{}\n", { uid: 0 }),
      fileRow(sessionName(s4, project), "{}\n", { mtime: new Date("2020-01-01T00:00:00Z") }),
      fileRow(sessionName(s1, "projects/-other-CANARYNAME"), "{}\n"),
    ]);
    const { log, lines } = logs();
    const bytes = c1.length + c2.length - 2 * key.length + 2 * REDACTION_MARKER.length;

    const result = await captureWith(archiveSource(source), { agentApiKey: key }).capture(
      requestOf(new Date("2026-01-01T00:00:00Z"), logKey),
      log,
    );

    const counts = `files=2 bytes=${bytes} skipped=3 refused=1 old=1 redactions=2`;
    expect(result.outcome).toBe("captured");
    expect(lines).toEqual([outcomeLine("captured", counts, logKey)]);
    const joined = lines.map(([, line]) => line).join("\n");
    const canaries = ["CANARYNAME", s1, s2, s3, s4, "CONTENT-CANARY", key, "user-", "logcanary"];
    for (const canary of [...canaries, ".staging", parent]) {
      expect(joined).not.toContain(canary);
    }
  });

  it.each([
    // Cut inside an entry: the extract fails while the capture awaits the staging open, so the
    // entry's iterator rejects with streamx's placeholder and the capture answers the pipeline's
    // "Unexpected end of data".
    { row: "mid-entry", tail: null, kind: "Error" },
    { row: "garbage header", tail: Buffer.alloc(TAR_BLOCK, "A"), kind: "Error" },
  ])(
    "U-cap-truncated: answers an unreadable archive as an invalid Docker response ($row)",
    async ({ tail, kind }) => {
      const content = "z".repeat(700);
      const tar = await tarOf([fileRow(sessionName(randomUUID()), content)]);
      const bytes =
        tail === null
          ? tar.subarray(0, TAR_BLOCK + 300)
          : Buffer.concat([tar.subarray(0, entryEnd(0, content.length)), tail]);
      const { log, lines } = logs();

      const error = await rejectionOf(
        captureWith(archiveSource(streamOf(bytes))).capture(requestOf(), log),
      );

      expect(error).toBeInstanceOf(DockerResponseShapeError);
      expect(error).toMatchObject({ operation: "get archive", issuePath: "tar" });
      await expectNoStagingOrAttempt();
      expect(lines).toEqual([unreadableLine(kind)]);
    },
  );

  it("U-cap-truncated: keeps the files before a cut on an entry boundary (entry boundary)", async () => {
    const [u1, u2] = [randomUUID(), randomUUID()];
    const c1 = "first\n";
    const tar = await tarOf([fileRow(sessionName(u1), c1), fileRow(sessionName(u2), "second\n")]);
    const stream = streamOf(tar.subarray(0, entryEnd(0, c1.length)));

    const result = await captureWith(archiveSource(stream)).capture(requestOf(), logs().log);

    expect(result.outcome).toBe("captured");
    expect(await readdir(attemptPath())).toEqual([`${u1}.jsonl`]);
  });

  it.each([
    { row: "reading", code: "ECONNRESET", phase: "reading" as const, logged: "ECONNRESET" },
    { row: "writing", code: "ECONNRESET", phase: "writing" as const, logged: "ECONNRESET" },
    { row: "long code", code: `E${"X".repeat(64)}`, phase: "reading" as const, logged: "-" },
  ])(
    "U-cap-reset: answers a stream error as Docker's and logs the phase and code ($row)",
    async ({ code, phase, logged }) => {
      const content = "r".repeat(1000);
      const tar = await tarOf([fileRow(sessionName(randomUUID()), content)]);
      const stream = streamOf(tar.subarray(0, TAR_BLOCK + 500), { end: false });
      const reset = errnoError("fixture reset", code);
      const recorder = new RecordingWrite();
      const blocker = blockingWrite();
      const write = phase === "writing" ? blocker.write : recorder.write;
      const { log, lines } = logs();
      const capturing = rejectionOf(
        captureWith(archiveSource(stream), { write }).capture(requestOf(), log),
      );

      if (phase === "writing") {
        await blocker.started;
        stream.destroy(reset);
        await new Promise((resolve) => setImmediate(resolve));
        blocker.release();
      } else {
        await recorder.settledAt(1);
        await new Promise((resolve) => setImmediate(resolve));
        stream.destroy(reset);
      }
      const error = await capturing;

      if (logged === "-") {
        expect(error).toBeInstanceOf(DockerApiError);
        expect(error).toMatchObject({ operation: "get archive", statusCode: 0 });
      } else {
        expect(error).toBeInstanceOf(DockerUnavailableError);
        expect(error).toMatchObject({ operation: "get archive", errnoCode: "ECONNRESET" });
      }
      expect(await stagingNames()).toEqual([]);
      expect(lines).toEqual([failedLine(phase, logged)]);
    },
  );

  it("U-cap-reset: answers a stream error during a staging open as Docker's (open pending)", async () => {
    const content = "o".repeat(1000);
    const tar = await tarOf([fileRow(sessionName(randomUUID()), content)]);
    // Half the content and no end: the entry is still being fed, so the extract's destroy reaches
    // it. A fully fed entry is detached from the extract and would not be destroyed.
    const stream = streamOf(tar.subarray(0, TAR_BLOCK + 500), { end: false });
    const openFile = resettingOpen(stream, errnoError("fixture reset", "ECONNRESET"));
    const { log, lines } = logs();

    const error = await rejectionOf(
      captureWith(archiveSource(stream), { openFile }).capture(requestOf(), log),
    );

    expect(error).toBeInstanceOf(DockerUnavailableError);
    expect(error).toMatchObject({ operation: "get archive", errnoCode: "ECONNRESET" });
    await expectNoStagingOrAttempt();
    expect(lines).toEqual([failedLine("reading", "ECONNRESET")]);
  });

  it.each([
    { row: "reset", reset: errnoError("fixture reset", "ECONNRESET") },
    { row: "early end", reset: undefined },
  ])(
    "U-cap-early-error: answers a stream destroyed during the staging setup and removes staging ($row)",
    async ({ reset }) => {
      await mkdir(join(root, "user-u", `.staging-${attemptId}-old`), { recursive: true });
      const stream = new PassThrough();
      const uncaught: unknown[] = [];
      const record = (error: unknown): void => {
        uncaught.push(error);
      };
      const { log, lines } = logs();
      process.on("uncaughtException", record);
      try {
        const source = archiveSource(stream, () => stream.destroy(reset));

        const error = await rejectionOf(captureWith(source).capture(requestOf(), log));

        if (reset === undefined) {
          expect(error).toBeInstanceOf(DockerResponseShapeError);
          expect(error).toMatchObject({ operation: "get archive", issuePath: "tar" });
          expect(lines).toEqual([unreadableLine("undefined")]);
        } else {
          expect(error).toBeInstanceOf(DockerUnavailableError);
          expect(error).toMatchObject({ operation: "get archive", errnoCode: "ECONNRESET" });
          expect(lines).toEqual([failedLine("reading", "ECONNRESET")]);
        }
        expect(await stagingNames()).toEqual([]);
        expect(uncaught).toEqual([]);
      } finally {
        process.off("uncaughtException", record);
      }
    },
  );

  it("U-cap-write-error: answers a failing staging write as a store failure and keeps nothing", async () => {
    const source = await tarSource([fileRow(sessionName(randomUUID()), "w\n")]);
    const { log, lines } = logs();

    const error = await rejectionOf(
      captureWith(archiveSource(source), { write: failingWrite("ENOSPC") }).capture(
        requestOf(),
        log,
      ),
    );

    expect(error).toBeInstanceOf(TranscriptStoreError);
    expect(error).toMatchObject({ operation: "capture", reason: "ENOSPC" });
    await expectNoStagingOrAttempt();
    expect(lines).toEqual([]);
  });

  it.skipIf(isRoot)(
    "U-cap-staging-removal: logs a failing staging removal with its code and answers the original failure",
    async () => {
      const source = await tarSource([fileRow(sessionName(randomUUID()), "w\n")]);
      const write = failingWrite("ENOSPC", () => chmod(join(root, "user-u"), 0o500));
      const { log, lines } = logs();

      const error = await rejectionOf(
        captureWith(archiveSource(source), { write }).capture(requestOf(), log),
      );

      expect(error).toBeInstanceOf(TranscriptStoreError);
      expect(error).toMatchObject({ operation: "capture", reason: "ENOSPC" });
      expect(lines).toEqual([removalLine("EACCES")]);
    },
  );

  it.each([
    { row: "success", write: undefined, settle: "fulfilled" },
    { row: "write error", write: failingWrite("ENOSPC"), settle: "rejected" },
  ])(
    "U-cap-handles: leaves no file descriptor open after the capture ($row)",
    async ({ write, settle }) => {
      const source = await tarSource([fileRow(sessionName(randomUUID()), "h\n")]);
      const capture = captureWith(archiveSource(source), write === undefined ? {} : { write });
      const before = await openFds();

      const [settled] = await Promise.allSettled([capture.capture(requestOf(), logs().log)]);

      expect(settled.status).toBe(settle);
      expect(await openFds()).toBe(before);
    },
  );

  it("U-cap-sync-order: syncs the files and staging before the rename and both directories after, once the stream ended", async () => {
    const [u1, u2] = [randomUUID(), randomUUID()];
    const stream = await tarSource(
      [fileRow(sessionName(u1), "s".repeat(100)), fileRow(sessionName(u2), "t".repeat(MIB))],
      { chunkSize: 16_384 },
    );
    const records: [string, boolean, boolean][] = [];
    const syncPath = async (path: string): Promise<void> => {
      const isEnded = stream.readableEnded;
      records.push([relative(parent, path), await exists(attemptPath()), isEnded]);
      await realSync(path);
    };

    await captureWith(archiveSource(stream), { syncPath }).capture(requestOf(), logs().log);

    const staging = dirname(records[0]?.[0] ?? "");
    expect(staging.startsWith(`store/user-u/.staging-${attemptId}-`)).toBe(true);
    expect(records).toEqual([
      [`${staging}/${u1}.jsonl`, false, true],
      [`${staging}/${u2}.jsonl`, false, true],
      [staging, false, true],
      ["store/user-u", true, true],
      ["store", true, true],
    ]);
  });

  it("U-cap-lock: holds the user's store lock, so a delete waits for the capture", async () => {
    await mkdir(attemptPath(randomUUID()), { recursive: true });
    const store = new TranscriptStore(root);
    let release = (_archive: ProjectsArchive): void => undefined;
    let markCalled = (): void => undefined;
    const called = new Promise<void>((resolve) => {
      markCalled = resolve;
    });
    const source: TranscriptSource = {
      openProjectsArchive: () => {
        markCalled();
        return new Promise<ProjectsArchive>((resolve) => {
          release = resolve;
        });
      },
    };
    let isDeleteSettled = false;

    const capturing = captureWith(source, { store }).capture(requestOf(), logs().log);
    await called;
    const deleting = store.deleteUser("u").finally(() => {
      isDeleteSettled = true;
    });
    await sleep(LOCK_WAIT_MS);
    const settledWhileHeld = isDeleteSettled;
    release({ kind: "no-projects" });

    expect(settledWhileHeld).toBe(false);
    expect(await capturing).toEqual({ outcome: "no-sessions", transcriptPath: null });
    expect(await deleting).toBe("removed");
  });

  it.skipIf(isRoot)(
    "U-cap-mkdir-refused: answers a refused user directory as a store failure and destroys the stream",
    async () => {
      await chmod(root, 0o500);
      const stream = await tarSource([fileRow(sessionName(randomUUID()), "m\n")]);
      const source = archiveSource(stream);
      const { log, lines } = logs();

      const error = await rejectionOf(captureWith(source).capture(requestOf(), log));

      expect(error).toBeInstanceOf(TranscriptStoreError);
      expect(error).toMatchObject({ operation: "capture", reason: "EACCES" });
      expect(source.calls).toBe(1);
      expect(stream.destroyed).toBe(true);
      expect(lines).toEqual([]);
      expect(await listing(parent)).toEqual(["store"]);
    },
  );

  it.skipIf(isRoot)(
    "U-cap-open-refused: answers a refused staging file open as a store failure, not as Docker's",
    async () => {
      const source = await tarSource([
        fileRow(sessionName(randomUUID()), "first\n"),
        fileRow(sessionName(randomUUID()), "second\n"),
      ]);
      const recorder = new RecordingWrite(async (callIndex) => {
        if (callIndex !== 0) return;
        const [staging] = await stagingNames();
        await chmod(join(root, "user-u", staging ?? ""), 0o500);
      });
      const { log, lines } = logs();

      const error = await rejectionOf(
        captureWith(archiveSource(source), { write: recorder.write }).capture(requestOf(), log),
      );

      expect(error).toBeInstanceOf(TranscriptStoreError);
      expect(error).toMatchObject({ operation: "capture", reason: "EACCES" });
      expect((await userNames()).filter((name) => name.startsWith("attempt-"))).toEqual([]);
      expect(lines).toEqual([removalLine("EACCES")]);
    },
  );

  it("U-cap-commit-error: answers a failing file sync as a store failure and keeps nothing (file sync)", async () => {
    const u1 = randomUUID();
    const source = await tarSource([
      fileRow(sessionName(u1), "first\n"),
      fileRow(sessionName(randomUUID()), "second\n"),
    ]);
    const syncPath = failingSync(`${u1}.jsonl`, "EIO");
    const { log, lines } = logs();

    const error = await rejectionOf(
      captureWith(archiveSource(source), { syncPath }).capture(requestOf(), log),
    );

    expect(error).toBeInstanceOf(TranscriptStoreError);
    expect(error).toMatchObject({ operation: "capture", reason: "EIO" });
    await expectNoStagingOrAttempt();
    expect(lines).toEqual([]);
  });

  it("U-cap-commit-error: leaves the attempt in place after a failing user directory sync, and a retry answers existing (user directory sync)", async () => {
    const [u1, u2] = [randomUUID(), randomUUID()];
    const rows = [fileRow(sessionName(u1), "first\n"), fileRow(sessionName(u2), "second\n")];
    const syncPath = failingSync("store/user-u", "EIO");
    const { log, lines } = logs();

    const error = await rejectionOf(
      captureWith(archiveSource(await tarSource(rows)), { syncPath }).capture(requestOf(), log),
    );
    const retry = await captureWith(archiveSource(await tarSource(rows))).capture(
      requestOf(),
      logs().log,
    );

    expect(error).toBeInstanceOf(TranscriptStoreError);
    expect(error).toMatchObject({ operation: "capture", reason: "EIO" });
    expect(await userNames()).toEqual([`attempt-${attemptId}`]);
    expect(await readFile(join(attemptPath(), `${u1}.jsonl`), "utf8")).toBe("first\n");
    expect(await readFile(join(attemptPath(), `${u2}.jsonl`), "utf8")).toBe("second\n");
    expect(lines).toEqual([]);
    expect(retry).toEqual({ outcome: "existing", transcriptPath: `user-u/attempt-${attemptId}` });
  });
  it.each<CloseRow>([
    {
      row: "captured",
      arrange: async () => ({
        stream: await tarSource([fileRow(sessionName(randomUUID()), "c\n")]),
      }),
      answer: "captured",
    },
    {
      row: "read to the end, nothing kept",
      arrange: async () => ({ stream: await tarSource([fileRow("projects/notes.txt", "n\n")]) }),
      answer: "no-sessions",
    },
    {
      row: "cap refusal",
      arrange: async () => ({
        stream: await tarSource(
          [fileRow(sessionName(randomUUID()), "a\n"), fileRow(sessionName(randomUUID()), "b\n")],
          { end: false },
        ),
        deps: { caps: { ...CAPTURE_CAPS, maxEntries: 1 } },
      }),
      answer: "TranscriptTooLargeError",
    },
    {
      row: "write failure",
      arrange: async () => ({
        stream: await tarSource([fileRow(sessionName(randomUUID()), "w\n")]),
        deps: { write: failingWrite("ENOSPC") },
      }),
      answer: "TranscriptStoreError",
    },
    {
      row: "commit failure",
      arrange: async () => ({
        stream: await tarSource([fileRow(sessionName(randomUUID()), "s\n")]),
        deps: { syncPath: failingSync(".jsonl", "EIO") },
      }),
      answer: "TranscriptStoreError",
    },
    {
      row: "staging setup failure, stream unread",
      arrange: async () => {
        await mkdir(join(parent, "elsewhere"));
        await symlink(join(parent, "elsewhere"), join(root, "user-u"));
        return { stream: await tarSource([fileRow(sessionName(randomUUID()), "u\n")]) };
      },
      answer: "TranscriptStoreError",
    },
    {
      row: "stream error after the first chunk",
      arrange: async () => {
        const tar = await tarOf([fileRow(sessionName(randomUUID()), "e".repeat(1000))]);
        const stream = streamOf(tar.subarray(0, TAR_BLOCK + 500), { end: false });
        const write = async (handle: FileHandle, chunk: Buffer): Promise<void> => {
          stream.destroy(errnoError("fixture reset", "ECONNRESET"));
          await writeAll(handle, chunk);
        };
        return { stream, deps: { write } };
      },
      answer: "DockerUnavailableError",
    },
  ])(
    "U-cap-close: removes the helper exactly once, after the stream is destroyed ($row)",
    async ({ arrange, answer }) => {
      const { stream, deps } = await arrange();
      const events: string[] = [];
      const destroy = stream.destroy.bind(stream);
      stream.destroy = (error?: Error): PassThrough => {
        events.push("destroy");
        return destroy(error);
      };
      const source = archiveSource(stream, undefined, async () => {
        events.push("close");
      });

      const [settled] = await Promise.allSettled([
        captureWith(source, deps).capture(requestOf(), logs().log),
      ]);

      const answered =
        settled.status === "fulfilled" ? settled.value.outcome : errorKind(settled.reason);
      expect(answered).toBe(answer);
      expect(events.filter((event) => event === "close")).toHaveLength(1);
      expect(events.slice(-2)).toEqual(["destroy", "close"]);
    },
  );

  it("U-cap-close-await: a capture that read to the end answers only after the helper removal settled", async () => {
    const stream = await tarSource([fileRow(sessionName(randomUUID()), "k\n")]);
    const [called, released] = [deferred(), deferred()];
    const close = async (): Promise<void> => {
      called.resolve();
      await released.promise;
    };
    let isSettled = false;

    const capturing = captureWith(archiveSource(stream, undefined, close)).capture(
      requestOf(),
      logs().log,
    );
    void capturing.finally(() => {
      isSettled = true;
    });
    await called.promise;
    await sleep(CLOSE_PENDING_MS);
    const settledWhileHeld = isSettled;
    released.resolve();

    expect(settledWhileHeld).toBe(false);
    expect((await capturing).outcome).toBe("captured");
  });

  it("U-cap-close-await: a cap refusal answers without waiting for the helper removal", async () => {
    const released = deferred();
    let isCalled = false;
    const close = async (): Promise<void> => {
      isCalled = true;
      await released.promise;
    };
    const caps = { ...CAPTURE_CAPS, maxEntries: 1 };

    const capturing = captureWith(await refusedSource(close), { caps }).capture(
      requestOf(),
      logs().log,
    );
    const answered = await Promise.race([rejectionOf(capturing), sleep(EARLY_ANSWER_CAP_MS)]);
    const closeCalled = isCalled;
    released.resolve();

    expect(answered).toBeInstanceOf(TranscriptTooLargeError);
    expect(closeCalled).toBe(true);
  });

  it("U-cap-close-fails: keeps the cap refusal and logs a failed helper removal without its message", async () => {
    const sentinel = "sentinel-462 docker text that must not be logged";
    const close = async (): Promise<void> => {
      throw errnoError(sentinel, "ECONNREFUSED");
    };
    const { log, lines } = logs();
    const caps = { ...CAPTURE_CAPS, maxEntries: 1 };

    const error = await rejectionOf(
      captureWith(await refusedSource(close), { caps }).capture(requestOf(), log),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(error).toBeInstanceOf(TranscriptTooLargeError);
    expect(lines).toEqual([
      ["warn", `transcript helper removal failed: ${subjectOf()} kind Error code ECONNREFUSED`],
    ]);
    expect(lines.some(([, line]) => line.includes("sentinel-462"))).toBe(false);
  });
});
