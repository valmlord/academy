import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CourseFileError,
  InvalidTranscriptRequestError,
  TranscriptNotFoundError,
  TranscriptStoreError,
} from "../../../src/errors.js";
import { failRead, readTranscript } from "../../../src/transcripts/read.js";
import { storedPath } from "../../../src/transcripts/store.js";

// The reader over a store under the test's own mkdtemp parent. A refusal is compared as its class and its exact
// message, so a message that held a path would fail its row.

const A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const B = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e";
const S = "3f0c9a7e-1d2b-4c5e-8f6a-0b1c2d3e4f51";
const S2 = "3f0c9a7e-1d2b-4c5e-8f6a-0b1c2d3e4f52";
const SESSION_DIRECTORY = "3f0c9a7e-1d2b-4c5e-8f6a-0b1c2d3e4f53";
const SESSION_LINK = "3f0c9a7e-1d2b-4c5e-8f6a-0b1c2d3e4f54";
const LIST = storedPath("u", A);
const FILE = `${LIST}/${S}.jsonl`;
const CONTENT = "synthetic line\n";
// Several 64 KiB chunks of a stream, and every byte value, so no valid UTF-8.
const BINARY_BYTES = 200_000;
/** A read that opened a FIFO and waited for its writer would end here, not at vitest's own limit. */
const NO_WAIT_LIMIT_MS = 2_000;

const NOT_FOUND = [TranscriptNotFoundError, "transcript not found"];

let parent = "";
let root = "";
/** A sibling whose name starts with the root's, so a compare without the separator would take it for the store. */
let outside = "";

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "t324-read-"));
  root = join(parent, "store");
  outside = `${root}-outside`;
  await mkdir(root);
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

function storeFailure(reason: string): unknown[] {
  return [TranscriptStoreError, `transcript store failed: read (${reason})`];
}

/** The class and message `action` rejects with. */
async function refusalOf(action: Promise<unknown>): Promise<unknown[]> {
  try {
    await action;
  } catch (error: unknown) {
    if (error instanceof Error) return [error.constructor, error.message];
    throw error;
  }
  throw new Error("the read was answered");
}

/** Makes the directory `rel` in the store and returns its path. */
async function directory(rel: string): Promise<string> {
  const path = join(root, rel);
  await mkdir(path, { recursive: true });
  return path;
}

/** Writes `<name>.jsonl` into the attempt directory `attemptRel` of the store. */
async function session(attemptRel: string, name: string, content = CONTENT): Promise<string> {
  const path = join(await directory(attemptRel), `${name}.jsonl`);
  await writeFile(path, content);
  return path;
}

async function bodyOf(rel: string): Promise<Buffer> {
  const read = await readTranscript(root, "u", rel);
  if (read.kind !== "file") throw new Error("a file path was answered with a list");
  return buffer(read.body);
}

interface StoreRow {
  row: string;
  arrange: () => Promise<unknown>;
  rest: string;
}

interface RefusedRow extends StoreRow {
  reason: string;
}

describe("readTranscript", () => {
  it("U-read-list: lists only the session files of an attempt, sorted, with sizes", async () => {
    await session(LIST, S2, "four");
    const target = await session(LIST, S, "seven b");
    await writeFile(join(root, LIST, "notes.txt"), CONTENT);
    await directory(`${LIST}/${SESSION_DIRECTORY}.jsonl`);
    await symlink(target, join(root, LIST, `${SESSION_LINK}.jsonl`));

    const read = await readTranscript(root, "u", storedPath("u", A));

    expect(read).toEqual({
      kind: "list",
      files: [
        { name: `${S}.jsonl`, bytes: 7 },
        { name: `${S2}.jsonl`, bytes: 4 },
      ],
    });
  });

  it.each([
    { row: "bytes", content: Buffer.from(Array.from({ length: BINARY_BYTES }, (_, i) => i % 256)) },
    { row: "empty", content: Buffer.alloc(0) },
  ])("U-read-file: streams the stored bytes exactly ($row)", async ({ content }) => {
    await directory(LIST);
    await writeFile(join(root, FILE), content);

    const body = await bodyOf(FILE);

    expect(body.equals(content)).toBe(true);
  });

  it("U-read-root-link: reads a store whose root is itself reached through a link", async () => {
    await session(LIST, S);
    const link = join(parent, "link");
    await symlink(root, link);

    const read = await readTranscript(link, "u", LIST);

    expect(read).toEqual({
      kind: "list",
      files: [{ name: `${S}.jsonl`, bytes: CONTENT.length }],
    });
  });

  it.each([
    { row: "l1 a parent segment", rest: ".." },
    { row: "l2 a parent segment after the user", rest: "user-u/.." },
    { row: "l3 an absolute path", rest: `/${LIST}` },
    { row: "l4 an empty segment", rest: `user-u//attempt-${A}` },
    { row: "l5 a staging directory", rest: `user-u/.staging-${A}-x` },
    { row: "l6 a segment below a session file", rest: `${FILE}/x` },
    { row: "l7 an upper case attempt id", rest: `user-u/attempt-${A.toUpperCase()}` },
    { row: "l8 a file of another name", rest: `${LIST}/notes.txt` },
    { row: "l9 a slash at the end", rest: `${LIST}/` },
    { row: "l10 a parent segment before the path", rest: `../${LIST}` },
    { row: "l11 a climb to another user", rest: `${LIST}/../../user-v/attempt-${B}` },
    { row: "l12 an empty path", rest: "" },
    { row: "l13 a NUL at the end", rest: `${LIST}\0` },
    { row: "l14 a line feed at the end", rest: `${LIST}\n` },
  ])(
    "U-read-layout: refuses a path outside the two shapes before touching the file system ($row)",
    async ({ rest }) => {
      // A file system call under a missing root would answer its 500 instead.
      const absent = join(parent, "absent");

      const refusal = await refusalOf(readTranscript(absent, "u", rest));

      expect(refusal).toEqual([InvalidTranscriptRequestError, "invalid transcript request: path"]);
    },
  );

  it.each([
    { row: "list", rest: storedPath("v", A) },
    { row: "file", rest: `${storedPath("v", A)}/${S}.jsonl` },
  ])("U-read-other-user: answers a path of another user as not found ($row)", async ({ rest }) => {
    await session(storedPath("v", A), S);

    const refusal = await refusalOf(readTranscript(root, "u", rest));

    expect(refusal).toEqual(NOT_FOUND);
  });

  const missingRows: StoreRow[] = [
    { row: "no user directory", arrange: async () => {}, rest: LIST },
    { row: "no attempt", arrange: () => directory("user-u"), rest: LIST },
    { row: "no session file", arrange: () => session(LIST, S2), rest: FILE },
    {
      row: "a dangling link at the session file",
      arrange: async () =>
        symlink(join(parent, "absent"), join(await directory(LIST), `${S}.jsonl`)),
      rest: FILE,
    },
    {
      row: "a dangling link at the attempt",
      arrange: async () =>
        symlink(join(parent, "absent"), join(await directory("user-u"), `attempt-${A}`)),
      rest: LIST,
    },
    {
      row: "the attempt a link to an empty directory of the store",
      arrange: async () => symlink(await directory(storedPath("u", B)), join(root, LIST)),
      rest: FILE,
    },
  ];
  it.each(missingRows)(
    "U-read-missing: answers not found for what does not exist ($row)",
    async ({ arrange, rest }) => {
      await arrange();

      const refusal = await refusalOf(readTranscript(root, "u", rest));

      expect(refusal).toEqual(NOT_FOUND);
    },
  );

  it.each([
    { row: "missing", name: "absent", reason: "root ENOENT" },
    { row: "a file", name: "file", reason: "root not-a-directory" },
  ])(
    "U-read-root-missing: fails, never not found, when the root is missing or a file ($row)",
    async ({ name, reason }) => {
      await writeFile(join(parent, "file"), CONTENT);

      const refusal = await refusalOf(readTranscript(join(parent, name), "u", LIST));

      expect(refusal).toEqual(storeFailure(reason));
    },
  );

  const linkRows: RefusedRow[] = [
    {
      row: "k1 the user directory, to outside the store",
      arrange: async () => {
        await mkdir(join(outside, "user", `attempt-${A}`), { recursive: true });
        await symlink(join(outside, "user"), join(root, "user-u"));
      },
      rest: LIST,
      reason: "outside-root",
    },
    {
      row: "k2 the attempt, to outside the store",
      arrange: async () => {
        await mkdir(join(outside, "attempt"), { recursive: true });
        await symlink(join(outside, "attempt"), join(await directory("user-u"), `attempt-${A}`));
      },
      rest: LIST,
      reason: "outside-root",
    },
    {
      row: "k3 the session file, to outside the store",
      arrange: async () => {
        await mkdir(outside);
        await writeFile(join(outside, `${S}.jsonl`), CONTENT);
        await symlink(join(outside, `${S}.jsonl`), join(await directory(LIST), `${S}.jsonl`));
      },
      rest: FILE,
      reason: "outside-root",
    },
    {
      row: "k4 the user directory, to another user's",
      arrange: async () => {
        await session(storedPath("v", A), S);
        await symlink(join(root, "user-v"), join(root, "user-u"));
      },
      rest: LIST,
      reason: "symlink",
    },
    {
      row: "k5 the attempt, to another attempt of the user",
      arrange: async () => symlink(await directory(storedPath("u", B)), join(root, LIST)),
      rest: LIST,
      reason: "symlink",
    },
    {
      row: "k6 the session file, to another one beside it",
      arrange: async () => symlink(await session(LIST, S2), join(root, FILE)),
      rest: FILE,
      reason: "symlink",
    },
    {
      row: "k7 the session file, to itself",
      arrange: async () => {
        await directory(LIST);
        await symlink(join(root, FILE), join(root, FILE));
      },
      rest: FILE,
      reason: "symlink",
    },
    {
      row: "k8 the attempt, to a regular file of the store",
      arrange: async () => symlink(await session(storedPath("u", B), S), join(root, LIST)),
      rest: FILE,
      reason: "not-a-directory",
    },
  ];
  it.each(linkRows)(
    "U-read-link: refuses a link at every level of a stored path ($row)",
    async ({ arrange, rest, reason }) => {
      await arrange();

      const refusal = await refusalOf(readTranscript(root, "u", rest));

      expect(refusal).toEqual(storeFailure(reason));
    },
  );

  const writeAttemptAsFile = async (): Promise<void> =>
    writeFile(join(await directory("user-u"), `attempt-${A}`), CONTENT);
  const shapeRows: RefusedRow[] = [
    {
      row: "s1 the attempt a regular file, list",
      arrange: writeAttemptAsFile,
      rest: LIST,
      reason: "not-a-directory",
    },
    {
      row: "s2 the attempt a regular file, file",
      arrange: writeAttemptAsFile,
      rest: FILE,
      reason: "not-a-directory",
    },
    {
      row: "s3 the session file a directory",
      arrange: () => directory(FILE),
      rest: FILE,
      reason: "not-a-regular-file",
    },
    {
      row: "s4 the session file a FIFO",
      arrange: async () => execFileSync("mkfifo", [join(await directory(LIST), `${S}.jsonl`)]),
      rest: FILE,
      reason: "not-a-regular-file",
    },
  ];
  it.each(shapeRows)(
    "U-read-shape: refuses an entry of the wrong kind ($row)",
    async ({ arrange, rest, reason }) => {
      await arrange();

      const refusal = await refusalOf(readTranscript(root, "u", rest));

      expect(refusal).toEqual(storeFailure(reason));
    },
    NO_WAIT_LIMIT_MS,
  );
});

describe("failRead", () => {
  /** An error as Node's file system calls throw it, with the path in its text. */
  function errnoError(code: string): Error {
    return Object.assign(new Error(`${code}: failed, open '${join(root, FILE)}'`), { code });
  }

  it.each([
    {
      row: "f1 ENOENT, the root there",
      rootName: "store",
      error: () => errnoError("ENOENT"),
      expected: NOT_FOUND,
    },
    {
      row: "f2 ENOENT, the root gone",
      rootName: "absent",
      error: () => errnoError("ENOENT"),
      expected: storeFailure("root ENOENT"),
    },
    {
      row: "f3 the walk found no root, the root gone",
      rootName: "absent",
      error: () => new CourseFileError(".", "missing"),
      expected: storeFailure("root ENOENT"),
    },
    {
      row: "f4 the walk found no user directory, the root there",
      rootName: "store",
      error: () => new CourseFileError("user-u", "missing"),
      expected: NOT_FOUND,
    },
    {
      row: "f5 ENOTDIR, the root a file",
      rootName: "file",
      error: () => errnoError("ENOTDIR"),
      expected: storeFailure("root not-a-directory"),
    },
    {
      row: "f6 ELOOP, the root there",
      rootName: "store",
      error: () => errnoError("ELOOP"),
      expected: storeFailure("symlink"),
    },
    {
      row: "f7 EACCES, the root there",
      rootName: "store",
      error: () => errnoError("EACCES"),
      expected: storeFailure("unreadable (EACCES)"),
    },
    {
      row: "f8 a refused open, the root there",
      rootName: "store",
      error: () => new CourseFileError("user-u", "changed-during-read"),
      expected: storeFailure("changed-during-read"),
    },
  ])(
    "U-read-failure: turns an error into one answer ($row)",
    async ({ rootName, error, expected }) => {
      await writeFile(join(parent, "file"), CONTENT);

      const refusal = await refusalOf(failRead(join(parent, rootName), error()));

      expect(refusal).toEqual(expected);
    },
  );

  it("U-read-failure: turns an error into one answer (f9 a programming error, thrown as it is)", async () => {
    const error = new TypeError("not a file state");

    await expect(failRead(root, error)).rejects.toBe(error);
  });
});
