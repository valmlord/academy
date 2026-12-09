// The transcript store (ADR-0013): layout, root check, per-user lock, delete. Every operation checks the root
// first, so a missing volume is an error, never "nothing there".

import type { Stats } from "node:fs";
import { lstat, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { TranscriptStoreError, type TranscriptStoreOperation } from "../errors.js";
import { KeyedMutex } from "../lock.js";

const USER_DIRECTORY_PREFIX = "user-";
const ERRNO_CODE = /^E[A-Z0-9]+$/;

export type DeleteOutcome = "removed" | "absent";

/** ADR-0013 item 2; the guard U-store-path ties it to the attempts_transcript_path_check pattern. */
export function storedPath(userId: string, attemptId: string): string {
  return `${USER_DIRECTORY_PREFIX}${userId}/attempt-${attemptId}`;
}

export function errnoCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code: unknown = Reflect.get(error, "code");
  return typeof code === "string" && ERRNO_CODE.test(code) ? code : null;
}

/** A file system failure as a `TranscriptStoreError` naming its errno code; any other error is returned as it is. */
export function storeFailure(
  operation: TranscriptStoreOperation,
  error: unknown,
  scope?: "root",
): unknown {
  const code = errnoCode(error);
  if (code === null) return error;
  return new TranscriptStoreError(operation, scope === "root" ? `root ${code}` : code);
}

/** `stat`, not `lstat`, as for the course root: the root itself may be reached through a link (macOS `/var` is one). */
export async function requireStoreRoot(
  root: string,
  operation: TranscriptStoreOperation,
): Promise<void> {
  let stats: Stats;
  try {
    stats = await stat(root);
  } catch (error: unknown) {
    throw storeFailure(operation, error, "root");
  }
  if (!stats.isDirectory()) throw new TranscriptStoreError(operation, "root not-a-directory");
}

export async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error: unknown) {
    if (errnoCode(error) === "ENOENT") return null;
    throw error;
  }
}

export class TranscriptStore {
  readonly #root: string;
  readonly #lock = new KeyedMutex();

  constructor(root: string) {
    this.#root = root;
  }

  get root(): string {
    return this.#root;
  }

  withUserLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
    return this.#lock.run(userId, task);
  }

  deleteUser(userId: string): Promise<DeleteOutcome> {
    return this.withUserLock(userId, () => this.#deleteUnlocked(userId));
  }

  async #deleteUnlocked(userId: string): Promise<DeleteOutcome> {
    await requireStoreRoot(this.#root, "delete");
    const directory = join(this.#root, `${USER_DIRECTORY_PREFIX}${userId}`);
    try {
      const existing = await lstatOrNull(directory);
      if (existing === null) return "absent";
      await rm(directory, { recursive: true, force: true });
      return "removed";
    } catch (error: unknown) {
      throw storeFailure("delete", error);
    }
  }
}
