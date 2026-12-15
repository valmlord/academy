// Capture of a workspace's agent CLI sessions into the transcript store: the rules are ADR-0013
// items 3-5.

import {
  type FileHandle,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { type Extract, extract } from "tar-stream";
import { classifyDockerError } from "../docker/classify.js";
import {
  DockerResponseShapeError,
  TranscriptStoreError,
  TranscriptTooLargeError,
} from "../errors.js";
import { LEARNER_UID, type WorkspaceKey, workspaceId } from "../identity.js";
import { errorCode, errorKind } from "../log-fields.js";
import type { ServiceLog } from "../manager.js";
import { AgentKeyRedactor } from "./redact.js";
import type { TranscriptSource } from "./source.js";
import {
  errnoCode,
  lstatOrNull,
  requireStoreRoot,
  storedPath,
  storeFailure,
  type TranscriptStore,
} from "./store.js";

export type CaptureOutcome = "captured" | "existing" | "no-sessions" | "no-container";

/**
 * The caller has validated all three fields (the key by `keyOf`, `attemptId` as a lowercase UUID,
 * `since` as a valid Date), so the capture does not check them again. The ids are joined into store
 * paths as given: that validation is what keeps every capture path inside the store root.
 */
export interface CaptureRequest {
  key: WorkspaceKey;
  attemptId: string;
  since: Date;
}

/** `transcriptPath` is the stored path for `captured` and `existing`, otherwise `null`. */
export interface CaptureResult {
  outcome: CaptureOutcome;
  transcriptPath: string | null;
}

export interface CaptureCaps {
  maxFileBytes: number;
  maxTotalBytes: number;
  maxEntries: number;
  maxArchiveBytes: number;
}

const MIB = 1024 * 1024;

/** ADR-0013 item 3. */
export const CAPTURE_CAPS: CaptureCaps = {
  maxFileBytes: 64 * MIB,
  maxTotalBytes: 128 * MIB,
  maxEntries: 20_000,
  maxArchiveBytes: 1024 * MIB,
};

export interface CaptureDeps {
  store: TranscriptStore;
  source: TranscriptSource;
  agentApiKey: string | null;
  instance: string;
  caps?: CaptureCaps;
  /** Test seam: writes every byte of `chunk` at the handle's position. */
  write?: (handle: FileHandle, chunk: Buffer) => Promise<void>;
  /** Test seam: opens the staging file at `path` as `open` of node:fs/promises does. */
  openFile?: (path: string, flags: string, mode: number) => Promise<FileHandle>;
  /** Test seam: makes the file or directory at `path` durable. */
  syncPath?: (path: string) => Promise<void>;
}

const FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const MS_PER_SECOND = 1000;
const STAGING_REMOVAL = { recursive: true, force: true } as const;
// streamx's code for the placeholder it rejects an iterator with when no error reached the
// iterator (streamx 2.28.1 lib/errors.js:32-33).
const STREAM_DESTROYED_CODE = "STREAM_DESTROYED";

// Only top-level session files of a project directory. The project's first character class leaves
// out `.`, so `.` and `..` never stand in for a project.
const PROJECT = "[A-Za-z0-9_-][A-Za-z0-9._-]{0,254}";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ENTRY_NAME = new RegExp(`^projects/${PROJECT}/(${UUID})\\.jsonl$`);

type Phase = "reading" | "writing";

interface Tally {
  entries: number;
  archiveBytes: number;
  keptBytes: number;
  writtenBytes: number;
  skipped: number;
  refused: number;
  old: number;
  redactions: number;
}

interface KeptFile {
  handle: FileHandle;
  writtenBytes: number;
}

interface CapturePaths {
  root: string;
  userDirectory: string;
  finalDirectory: string;
}

async function writeWhole(handle: FileHandle, chunk: Buffer): Promise<void> {
  let offset = 0;
  while (offset < chunk.length) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset);
    offset += bytesWritten;
  }
}

// Read-only, because the write handle is closed at its entry's end; holding up to 20,000 of them
// open until the stream ended would starve every other request of descriptors.
async function syncReadOnly(path: string): Promise<void> {
  const opened = await open(path, "r");
  try {
    await opened.sync();
  } finally {
    await opened.close();
  }
}

// Docker truncates an mtime to whole seconds, so `since` is floored the same way: a file written
// after `since` within the same second must not look older than it.
function secondFloor(instant: Date): number {
  return Math.floor(instant.getTime() / MS_PER_SECOND) * MS_PER_SECOND;
}

function stagingPrefix(attemptId: string): string {
  return `.staging-${attemptId}-`;
}

/**
 * The store calls whose failure the capture answers go through here, because an errno from our
 * own disk (ENOENT, EACCES) is also one of Docker's "unavailable" codes and must not be read as
 * Docker's. Two store calls stay outside on purpose: the root `stat`, which `requireStoreRoot`
 * converts itself, and the staging discard's `rm`, whose failure is logged, not answered.
 */
async function storeStep<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error: unknown) {
    throw storeFailure("capture", error);
  }
}

async function removeLeftoverStaging(userDirectory: string, attemptId: string): Promise<void> {
  const prefix = stagingPrefix(attemptId);
  for (const name of await readdir(userDirectory)) {
    if (name.startsWith(prefix)) await rm(join(userDirectory, name), STAGING_REMOVAL);
  }
}

// Runs while the archive stream is open but not yet read, so a disk stall here is a reading-side
// stall for the log and for the capture helper's lock in Docker.
async function prepareStaging(userDirectory: string, attemptId: string): Promise<string> {
  try {
    await mkdir(userDirectory, { mode: DIRECTORY_MODE });
  } catch (error: unknown) {
    if (errnoCode(error) !== "EEXIST") throw error;
  }
  // A symlinked user directory is refused before anything is read or written through it.
  const userStats = await lstat(userDirectory);
  if (!userStats.isDirectory()) throw new TranscriptStoreError("capture", "not-a-directory");
  await removeLeftoverStaging(userDirectory, attemptId);
  const staging = await mkdtemp(join(userDirectory, stagingPrefix(attemptId)));
  return staging;
}

/** Best effort: a failure is logged with its code, and the capture's own answer stands. */
async function discardStaging(staging: string, log: ServiceLog, subject: string): Promise<void> {
  try {
    await rm(staging, STAGING_REMOVAL);
  } catch (error: unknown) {
    // Not our error, so its code reaches the line only through log-fields.
    log.warn(`transcript staging removal failed: ${subject} code ${errorCode(error) ?? "-"}`);
  }
}

/**
 * Never rejects: a helper left by a failed removal is collected later (ADR-0013 item 10), and the
 * capture's own answer stands. The message is not printed, since it is Docker's text.
 */
async function closeArchive(
  archive: { readonly close: () => Promise<void> },
  log: ServiceLog,
  subject: string,
): Promise<void> {
  try {
    await archive.close();
  } catch (error: unknown) {
    log.warn(
      `transcript helper removal failed: ${subject} kind ${errorKind(error)} code ${errorCode(error) ?? "-"}`,
    );
  }
}

/**
 * streamx attaches an iterator's `error` listener only when the iterator is created. An entry
 * destroyed while the capture awaits something before the entry's chunk loop (the staging open)
 * never shows its error to that loop, which then rejects with this placeholder; the cause is in
 * the pipeline's rejection. A cap refusal, a store error and the chunk guard's TypeError are never
 * the placeholder, so they still answer as themselves.
 */
function isDestroyedPlaceholder(result: PromiseSettledResult<void>): boolean {
  return result.status === "rejected" && errorCode(result.reason) === STREAM_DESTROYED_CODE;
}

/**
 * A cap refusal and a store failure answer as themselves. An errno error is read as Docker's,
 * whether it is the archive stream's own error, taken before the extract starts, or one that
 * surfaced from the extract or the pipeline: the capture's own disk calls reach here wrapped by
 * `storeStep`, so an errno can only be the stream's. Anything else, an absent error included, is
 * an unreadable archive. Once the extract starts, the caller passes the error the run settled on,
 * not `archive.error()`: the pipeline's teardown writes into the stream's error too, so it no
 * longer says what Docker did.
 */
function answerOf(failure: unknown, failedWhile: Phase, log: ServiceLog, subject: string): unknown {
  if (failure instanceof TranscriptTooLargeError || failure instanceof TranscriptStoreError) {
    return failure;
  }
  if (errnoCode(failure) !== null) {
    // `-` when log-fields refuses the code (over 64 characters), which errnoCode accepts.
    const code = errorCode(failure) ?? "-";
    log.warn(`transcript capture failed while ${failedWhile}: ${subject} code ${code}`);
    return classifyDockerError("get archive", failure);
  }
  // The kind tells a capture bug (TypeError) from a cut archive (Error); the message is never
  // printed, since an extract message may one day quote archive bytes.
  const kind = errorKind(failure);
  log.warn(`transcript capture failed with an unreadable archive: ${subject} kind ${kind}`);
  return new DockerResponseShapeError("get archive", "tar");
}

export class TranscriptCapture {
  // One field per dependency and no reference to the deps object, so no public property holds the
  // agent key for a logger or serializer to print.
  readonly #store: TranscriptStore;
  readonly #source: TranscriptSource;
  readonly #agentApiKey: string | null;
  readonly #instance: string;
  readonly #caps: CaptureCaps;
  readonly #write: (handle: FileHandle, chunk: Buffer) => Promise<void>;
  readonly #openFile: (path: string, flags: string, mode: number) => Promise<FileHandle>;
  readonly #syncPath: (path: string) => Promise<void>;

  constructor(deps: CaptureDeps) {
    this.#store = deps.store;
    this.#source = deps.source;
    this.#agentApiKey = deps.agentApiKey;
    this.#instance = deps.instance;
    this.#caps = deps.caps ?? CAPTURE_CAPS;
    this.#write = deps.write ?? writeWhole;
    this.#openFile = deps.openFile ?? open;
    this.#syncPath = deps.syncPath ?? syncReadOnly;
  }

  /** Takes no workspace lock and no abort signal: it runs to its end when the caller goes away. */
  capture(request: CaptureRequest, log: ServiceLog): Promise<CaptureResult> {
    return this.#store.withUserLock(request.key.userId, () => this.#captureLocked(request, log));
  }

  async #captureLocked(request: CaptureRequest, log: ServiceLog): Promise<CaptureResult> {
    const { attemptId } = request;
    const subject = `workspace ${workspaceId(this.#instance, request.key)} attempt ${attemptId}`;
    const tally: Tally = {
      entries: 0,
      archiveBytes: 0,
      keptBytes: 0,
      writtenBytes: 0,
      skipped: 0,
      refused: 0,
      old: 0,
      redactions: 0,
    };
    const keptFiles: string[] = [];
    const sessions = new Set<string>();
    const phase = { isWritePending: false };
    const caps = this.#caps;
    const write = this.#write;

    const logOutcome = (outcome: CaptureOutcome): void => {
      const counts =
        `files=${keptFiles.length} bytes=${tally.writtenBytes} skipped=${tally.skipped}` +
        ` refused=${tally.refused} old=${tally.old} redactions=${tally.redactions}`;
      log.info(`transcript capture ${outcome}: ${subject} ${counts}`);
    };

    // The length is added and refused before the write, so the disk bound holds even when the
    // redactor grows a chunk, as it can with a key shorter than the 24-byte marker.
    const writeCounted = async (kept: KeptFile, chunk: Buffer): Promise<void> => {
      if (chunk.length === 0) return;
      kept.writtenBytes += chunk.length;
      tally.writtenBytes += chunk.length;
      if (kept.writtenBytes > caps.maxFileBytes) {
        throw new TranscriptTooLargeError("file", caps.maxFileBytes);
      }
      if (tally.writtenBytes > caps.maxTotalBytes) {
        throw new TranscriptTooLargeError("total", caps.maxTotalBytes);
      }
      phase.isWritePending = true;
      try {
        await storeStep(() => write(kept.handle, chunk));
      } finally {
        phase.isWritePending = false;
      }
    };

    const root = this.#store.root;
    const transcriptPath = storedPath(request.key.userId, attemptId);
    const finalDirectory = join(root, transcriptPath);
    const userDirectory = dirname(finalDirectory);
    const paths: CapturePaths = { root, userDirectory, finalDirectory };
    const sinceFloorMs = secondFloor(request.since);

    await requireStoreRoot(root, "capture");
    const attemptStats = await storeStep(() => lstatOrNull(finalDirectory));
    if (attemptStats !== null) {
      if (!attemptStats.isDirectory()) throw new TranscriptStoreError("capture", "not-a-directory");
      logOutcome("existing");
      return { outcome: "existing", transcriptPath };
    }

    const archive = await this.#source.openProjectsArchive(request.key);
    if (archive.kind === "no-container") {
      logOutcome("no-container");
      return { outcome: "no-container", transcriptPath: null };
    }
    if (archive.kind === "no-projects") {
      logOutcome("no-sessions");
      return { outcome: "no-sessions", transcriptPath: null };
    }
    // The phase is read when the error arrives, not when it surfaces after a pending write
    // resolved.
    let failedWhile: Phase | undefined;
    archive.stream.on("error", () => {
      failedWhile ??= phase.isWritePending ? "writing" : "reading";
    });

    // Skipped entries are drained with `resume()`: `entry.destroy()` or a `break` out of an entry's
    // chunk loop destroys the whole extract.
    const readEntries = async (extractor: Extract, staging: string): Promise<void> => {
      for await (const entry of extractor) {
        const { header } = entry;
        tally.entries += 1;
        if (tally.entries > caps.maxEntries) {
          throw new TranscriptTooLargeError("entries", caps.maxEntries);
        }
        tally.archiveBytes += header.size;
        if (tally.archiveBytes > caps.maxArchiveBytes) {
          throw new TranscriptTooLargeError("archive", caps.maxArchiveBytes);
        }
        const sessionId = ENTRY_NAME.exec(header.name)?.[1];
        if (sessionId === undefined) {
          tally.skipped += 1;
          entry.resume();
          continue;
        }
        // uid 1000 only: Docker reads the volume as root, so a hard link the learner made to a file
        // they cannot read is exported as a regular entry with that file's owner uid.
        if (!(header.type === "file" && header.uid === LEARNER_UID)) {
          tally.refused += 1;
          entry.resume();
          continue;
        }
        const isRecent = header.mtime.getTime() >= sinceFloorMs;
        if (!isRecent) {
          tally.old += 1;
          entry.resume();
          continue;
        }
        if (sessions.has(sessionId)) {
          tally.skipped += 1;
          entry.resume();
          continue;
        }
        // Refused at the header, before the open: only this rule refuses an input over a cap that
        // redaction would shrink under it.
        if (header.size > caps.maxFileBytes) {
          throw new TranscriptTooLargeError("file", caps.maxFileBytes);
        }
        if (tally.keptBytes + header.size > caps.maxTotalBytes) {
          throw new TranscriptTooLargeError("total", caps.maxTotalBytes);
        }
        const path = join(staging, `${sessionId}.jsonl`);
        const kept: KeptFile = {
          handle: await storeStep(() => this.#openFile(path, "wx", FILE_MODE)),
          writtenBytes: 0,
        };
        keptFiles.push(path);
        sessions.add(sessionId);
        // One redactor per file: its `redactions` counter is cumulative per instance, and a fresh
        // one carries no bytes of one session into the next.
        const redactor = new AgentKeyRedactor(this.#agentApiKey);
        try {
          for await (const chunk of entry) {
            // Entry chunks are typed `unknown`; tar-stream yields Buffers (as in docker/tar.ts).
            if (!(chunk instanceof Uint8Array)) {
              throw new TypeError("tar-stream produced a non-binary chunk");
            }
            await writeCounted(kept, redactor.push(chunk));
          }
          await writeCounted(kept, redactor.end());
        } finally {
          // A store that cannot close a file is failing, so this replaces whatever the body threw.
          await storeStep(() => kept.handle.close());
        }
        tally.keptBytes += header.size;
        tally.redactions += redactor.redactions;
      }
    };

    try {
      const staging = await storeStep(() => prepareStaging(userDirectory, attemptId));
      let failure: unknown;
      try {
        // A stream destroyed during the staging setup with no error recorded gets a defined
        // answer (kind `undefined`) rather than Node's premature-close error from the pipeline.
        if (archive.stream.destroyed) {
          failure = archive.error();
        } else {
          const extractor = extract();
          const piping = pipeline(archive.stream, extractor);
          const reading = readEntries(extractor, staging);
          const [read, piped] = await Promise.allSettled([reading, piping]);
          if (piped.status === "rejected" && isDestroyedPlaceholder(read)) throw piped.reason;
          if (read.status === "rejected") throw read.reason;
          if (piped.status === "rejected") throw piped.reason;
          // The extract finishes only after its source ended, so a destroy before the syncs could
          // not change when Docker releases the helper's lock.
          if (keptFiles.length === 0) {
            await storeStep(() => rm(staging, STAGING_REMOVAL));
            logOutcome("no-sessions");
            return { outcome: "no-sessions", transcriptPath: null };
          }
          await storeStep(() => this.#commit(staging, keptFiles, paths));
          logOutcome("captured");
          return { outcome: "captured", transcriptPath };
        }
      } catch (error: unknown) {
        failure = error;
      }
      await discardStaging(staging, log, subject);
      throw answerOf(failure, failedWhile ?? "reading", log, subject);
    } finally {
      // Read before the destroy: only a stream that emitted `end` proves Docker sent everything.
      const hasEnded = archive.stream.readableEnded;
      // On a staging setup failure nothing else destroys the stream: the pipeline destroys it when
      // the extract fails, and on success it has ended. Destroyed first, because a removal sent while
      // the stream is open and unread would wait for a read nobody makes.
      archive.stream.destroy();
      const closing = closeArchive(archive, log, subject);
      // After a read to the end Docker answers the removal at once, so the answer leaves no helper.
      // After an early end it answers only once it stopped sending, seconds later: the answer does
      // not wait, and the next holder of the helper lock does.
      if (hasEnded) await closing;
    }
  }

  /**
   * Makes the attempt durable: each file and the staging directory before the rename, the user
   * directory and the root after it. The root is synced on every capture, so a user directory that
   * an earlier, failed capture created is covered too. The read-only reopen may not report a
   * writeback error from before it. A failure after the rename leaves the attempt complete in
   * place, its files synced but its directory entry not proven durable; a retry answers `existing`.
   */
  async #commit(staging: string, keptFiles: readonly string[], paths: CapturePaths): Promise<void> {
    const syncPath = this.#syncPath;
    const { root, userDirectory, finalDirectory } = paths;
    for (const path of keptFiles) await syncPath(path);
    await syncPath(staging);
    await rename(staging, finalDirectory);
    await syncPath(userDirectory);
    await syncPath(root);
  }
}
