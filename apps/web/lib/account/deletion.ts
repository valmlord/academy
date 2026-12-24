import type { Database } from "@academy/db";
import { describeDbError } from "../db-error";
import { dropAccountDeletionOfExistingUser, recordAccountDeletionStart } from "./deletion-record";
import type { AccountFiles } from "./files";

// The account deletion's record (ADR-0007 item 6 as amended by #78): written before any file of the account is
// removed, so a record exists whenever a deletion may have happened. A refused deletion drops it only while the user
// row exists, no other deletion of the user in this process has begun writing it, and it still carries the start
// this deletion wrote; the account deletion sweep (deletion-sweep.ts) drops the rest.

export type DeleteRefusal = "not-recorded" | "files-kept";

export interface AccountDeletion {
  /** Null when Better Auth may delete the rows. */
  beforeDelete(userId: string): Promise<DeleteRefusal | null>;
  /** Never rejects. */
  afterDelete(userId: string): Promise<void>;
}

export interface AccountDeletionDeps {
  db: Database;
  files: AccountFiles;
  log: (line: string) => void;
}

export function createAccountDeletion(deps: AccountDeletionDeps): AccountDeletion {
  const { db, files, log } = deps;
  // Deletes per user that have begun their record write and were neither refused nor reached afterDelete. Counted
  // before the write is sent, so a refusal whose check runs after that point keeps the record.
  const pastRecord = new Map<string, number>();

  function enter(userId: string): void {
    pastRecord.set(userId, (pastRecord.get(userId) ?? 0) + 1);
  }

  /** True when no other delete of the user is past its record write any more. */
  function leave(userId: string): boolean {
    const remaining = (pastRecord.get(userId) ?? 1) - 1;
    if (remaining > 0) {
      pastRecord.set(userId, remaining);
      return false;
    }
    pastRecord.delete(userId);
    return true;
  }

  async function dropOwnRecord(userId: string, startedAt: string): Promise<void> {
    if (!leave(userId)) return;
    try {
      await dropAccountDeletionOfExistingUser(db, userId, startedAt);
    } catch (error: unknown) {
      log(`web: account deletion record kept: ${describeDbError(error)}`);
    }
  }

  async function beforeDelete(userId: string): Promise<DeleteRefusal | null> {
    enter(userId);
    let startedAt: string;
    try {
      startedAt = await recordAccountDeletionStart(db, userId);
    } catch (error: unknown) {
      leave(userId);
      log(`web: account delete refused: deletion not recorded: ${describeDbError(error)}`);
      return "not-recorded";
    }
    let isRemoved = false;
    try {
      isRemoved = await files.removeAll(userId);
    } finally {
      // The entry of a delete whose files are gone stays until afterDelete: its rows go next.
      if (!isRemoved) await dropOwnRecord(userId, startedAt);
    }
    return isRemoved ? null : "files-kept";
  }

  async function afterDelete(userId: string): Promise<void> {
    leave(userId);
    await files.removeTranscriptsAfterDelete(userId);
  }

  return { beforeDelete, afterDelete };
}
