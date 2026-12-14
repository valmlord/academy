import { lstat, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import {
  fsFailureReason,
  lstatBelowRoot,
  MISSING,
  NOT_A_DIRECTORY,
  NOT_A_REGULAR_FILE,
  openWalkedFile,
} from "../course/files.js";
import {
  CourseFileError,
  InvalidTranscriptRequestError,
  TranscriptNotFoundError,
  TranscriptStoreError,
} from "../errors.js";
import { requireStoreRoot } from "./store.js";

// Reading a stored transcript (ADR-0013 item 9). The file system calls readTranscript makes after its root check
// run in one try, so failRead decides what their errors answer. The body is read after readTranscript returned:
// its read errors are left to Fastify (ADR-0010 item 6).

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
// A stored path, or one and a session file name. Group 1 is the owner, group 2 the session file name.
const LAYOUT = new RegExp(`^user-([A-Za-z0-9_-]{1,64})/attempt-${UUID}(?:/(${UUID}\\.jsonl))?$`);
const SESSION_FILE = new RegExp(`^${UUID}\\.jsonl$`);

export interface TranscriptFile {
  name: string;
  bytes: number;
}

/** `body` owns the open file: the caller sends it or destroys it, or the file stays open. */
export type TranscriptRead =
  | { kind: "list"; files: TranscriptFile[] }
  | { kind: "file"; body: Readable };

export async function readTranscript(
  root: string,
  userId: string,
  rest: string,
): Promise<TranscriptRead> {
  const layout = LAYOUT.exec(rest);
  if (layout === null) throw new InvalidTranscriptRequestError("path");
  const [, owner, sessionFile] = layout;
  if (owner !== userId) throw new TranscriptNotFoundError();
  await requireStoreRoot(root, "read");
  try {
    await requireInsideRoot(root, rest);
    const walked = await lstatBelowRoot(root, rest);
    if (sessionFile === undefined) {
      if (!walked.isDirectory()) throw new TranscriptStoreError("read", NOT_A_DIRECTORY);
      return { kind: "list", files: await listSessions(join(root, rest)) };
    }
    if (!walked.isFile()) throw new TranscriptStoreError("read", NOT_A_REGULAR_FILE);
    return { kind: "file", body: await openBody(root, rest) };
  } catch (error: unknown) {
    return failRead(root, error);
  }
}

/**
 * Exported for its test: a root lost during a read cannot be timed through readTranscript. A path that does not
 * exist is "not found" only when the root, checked again, is still there.
 */
export async function failRead(root: string, error: unknown): Promise<never> {
  const reason = error instanceof CourseFileError ? error.reason : fsFailureReason(error);
  if (reason === undefined) throw error;
  await requireStoreRoot(root, "read");
  if (reason === MISSING) throw new TranscriptNotFoundError();
  throw new TranscriptStoreError("read", reason);
}

/**
 * Refuses a path whose real location is not below the real root (ADR-0007 item 7). Its file system errors are
 * thrown as they are.
 */
async function requireInsideRoot(root: string, rest: string): Promise<void> {
  const realRoot = await realpath(root);
  const realTarget = await realpath(join(root, rest));
  if (!realTarget.startsWith(`${realRoot}/`)) {
    throw new TranscriptStoreError("read", "outside-root");
  }
}

async function listSessions(directory: string): Promise<TranscriptFile[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const names = entries
    .filter((entry) => SESSION_FILE.test(entry.name) && entry.isFile())
    .map((entry) => entry.name)
    // The list's order is part of the answer (ADR-0010 item 15); readdir promises none.
    .sort();
  const files: TranscriptFile[] = [];
  for (const name of names) {
    const { size } = await lstat(join(directory, name));
    files.push({ name, bytes: size });
  }
  return files;
}

async function openBody(root: string, rest: string): Promise<Readable> {
  const path = join(root, rest);
  const identity = await lstat(path, { bigint: true });
  const size = Number(identity.size);
  const handle = await openWalkedFile(
    path,
    { dev: identity.dev, ino: identity.ino, size },
    (reason) => {
      throw new CourseFileError(rest, reason);
    },
  );
  // For an empty file this asks for byte 0 and reads nothing; an end of -1 would throw and leave the handle open.
  return handle.createReadStream({ start: 0, end: Math.max(size - 1, 0) });
}
