import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TranscriptStoreError } from "../../../src/errors.js";
import { storedPath, TranscriptStore } from "../../../src/transcripts/store.js";

// Every test builds its store under its own mkdtemp parent and asserts only below it. Fixtures are synthetic.

const SCHEMA = fileURLToPath(new URL("../../../../../packages/db/src/schema.ts", import.meta.url));
const TRANSCRIPT_PATH_CHECK =
  /"attempts_transcript_path_check",\s*sql`\$\{t\.transcriptPath\} ~ '([^']+)'`/;
const SYNTHETIC_LINE = '{"type":"user","text":"synthetic line 1"}\n';
/** Long enough that a delete not waiting for the lock would have settled by then. */
const LOCK_WAIT_MS = 500;

let parent = "";
let root = "";

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "t38-store-"));
  root = join(parent, "store");
  await mkdir(root);
});

afterEach(async () => {
  await chmod(root, 0o755).catch(() => undefined);
  await rm(parent, { recursive: true, force: true });
});

function transcriptPathPattern(): RegExp {
  const match = TRANSCRIPT_PATH_CHECK.exec(readFileSync(SCHEMA, "utf8"));
  if (match?.[1] === undefined) throw new Error(`no attempts_transcript_path_check in ${SCHEMA}`);
  return new RegExp(match[1]);
}

async function writeSession(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${randomUUID()}.jsonl`), SYNTHETIC_LINE);
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  );
}

async function deleteFailure(
  store: TranscriptStore,
  userId: string,
): Promise<TranscriptStoreError> {
  const error: unknown = await store.deleteUser(userId).then(
    () => null,
    (rejection: unknown) => rejection,
  );
  if (!(error instanceof TranscriptStoreError))
    throw new Error("the delete did not fail as expected");
  return error;
}

describe("storedPath", () => {
  it("U-store-path: builds stored paths that the attempts_transcript_path_check pattern accepts", () => {
    const pattern = transcriptPathPattern();
    expect(pattern.test(`.staging-${randomUUID()}-x`)).toBe(false);

    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/),
        fc.uuid().map((uuid) => uuid.toLowerCase()),
        (userId, attemptId) => pattern.test(storedPath(userId, attemptId)),
      ),
    );
  });
});

describe("TranscriptStore.deleteUser", () => {
  it("U-store-delete: removes the user's attempts and staging and leaves other users", async () => {
    const attemptId = randomUUID();
    await writeSession(join(root, "user-u", `attempt-${attemptId}`));
    await mkdir(join(root, "user-u", `.staging-${attemptId}-x`));
    await writeSession(join(root, "user-v", `attempt-${randomUUID()}`));

    const outcome = await new TranscriptStore(root).deleteUser("u");

    expect(outcome).toBe("removed");
    expect(await readdir(root)).toEqual(["user-v"]);
  });

  it("U-store-delete-absent: answers absent twice when the user has no directory", async () => {
    const store = new TranscriptStore(root);

    const first = await store.deleteUser("u");
    const second = await store.deleteUser("u");

    expect([first, second]).toEqual(["absent", "absent"]);
    expect((await lstat(root)).isDirectory()).toBe(true);
  });

  it.each([
    {
      row: "top-level",
      userId: "u",
      arrange: async (): Promise<string> => {
        await mkdir(join(parent, "target"));
        await writeFile(join(parent, "target", "keep.txt"), SYNTHETIC_LINE);
        await symlink(join(parent, "target"), join(root, "user-u"));
        return join(parent, "target", "keep.txt");
      },
    },
    {
      row: "inner",
      userId: "w",
      arrange: async (): Promise<string> => {
        await mkdir(join(parent, "outside"));
        await writeFile(join(parent, "outside", "keep.txt"), SYNTHETIC_LINE);
        const attempt = join(root, "user-w", `attempt-${randomUUID()}`);
        await mkdir(attempt, { recursive: true });
        await symlink(join(parent, "outside"), join(attempt, "link"));
        return join(parent, "outside", "keep.txt");
      },
    },
  ])(
    "U-store-delete-symlink: removes a symlinked user directory, and a link inside a user directory, without touching their targets ($row)",
    async ({ userId, arrange }) => {
      const kept = await arrange();

      const outcome = await new TranscriptStore(root).deleteUser(userId);

      expect(outcome).toBe("removed");
      expect(await exists(join(root, `user-${userId}`))).toBe(false);
      expect(await exists(kept)).toBe(true);
    },
  );

  it.each([
    { row: "missing", rootName: "absent", reason: "root ENOENT" },
    { row: "a file", rootName: "file", reason: "root not-a-directory" },
  ])(
    "U-store-root-missing: refuses a delete when the root is missing or a file, with the reason and no path ($row)",
    async ({ rootName, reason }) => {
      await writeFile(join(parent, "file"), SYNTHETIC_LINE);

      const error = await deleteFailure(new TranscriptStore(join(parent, rootName)), "u");

      expect(error.operation).toBe("delete");
      expect(error.reason).toBe(reason);
      expect(error.message).not.toContain(parent);
    },
  );

  // Root ignores the directory mode, so this test runs only as another user.
  it.skipIf(process.getuid?.() === 0)(
    "U-store-unwritable: refuses a delete it cannot complete with the errno code",
    async () => {
      await writeSession(join(root, "user-u", `attempt-${randomUUID()}`));
      await chmod(root, 0o555);

      const error = await deleteFailure(new TranscriptStore(root), "u");

      expect(error.reason).toBe("EACCES");
      expect(error.message).toBe("transcript store failed: delete (EACCES)");
    },
  );

  it("U-store-lock: runs a delete of a user only after a task holding that user's lock settles, and a delete of another user meanwhile", async () => {
    await writeSession(join(root, "user-u", `attempt-${randomUUID()}`));
    await writeSession(join(root, "user-v", `attempt-${randomUUID()}`));
    const store = new TranscriptStore(root);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isDeleteUSettled = false;

    const holder = store.withUserLock("u", () => held);
    const deleteU = store.deleteUser("u").finally(() => {
      isDeleteUSettled = true;
    });
    const deleteV = await store.deleteUser("v");
    await sleep(LOCK_WAIT_MS);
    const settledWhileHeld = isDeleteUSettled;
    const presentWhileHeld = await exists(join(root, "user-u"));
    release();
    await holder;
    const outcomeU = await deleteU;

    expect(deleteV).toBe("removed");
    expect(settledWhileHeld).toBe(false);
    expect(presentWhileHeld).toBe(true);
    expect(outcomeU).toBe("removed");
    expect(await exists(join(root, "user-u"))).toBe(false);
  });
});
