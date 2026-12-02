// The CFFIXED_USER_HOME folder of Playwright's Firefox on macOS (#111). Under `env -i` (isolated-stack.sh)
// TMPDIR is unset and os.tmpdir() is /tmp, where any local user can create files, so a symlink, a file, or a
// folder owned by another user at our path is refused instead of handed to Firefox.
// Erasable syntax only (no enum, namespace or parameter property): playwright.config.ts imports this file by its
// .ts path, as it does lib/disposable-stack.ts.

import fs from "node:fs";
import path from "node:path";

const FOLDER_NAME_PREFIX = "academy-playwright-firefox-home-";
// Owner only: Firefox keeps its app-data and caches in this folder.
const OWNER_ONLY_MODE = 0o700;

export class FirefoxHomeRefusedError extends Error {
  constructor(folder: string, reason: string) {
    super(`refusing ${folder} as CFFIXED_USER_HOME for Firefox: it ${reason}`);
    this.name = "FirefoxHomeRefusedError";
  }
}

export class FirefoxUidUnavailableError extends Error {
  constructor(platform: string) {
    super(
      `process.getuid is undefined on process.platform ${platform}, so the Firefox home folder has no owner to check`,
    );
    this.name = "FirefoxUidUnavailableError";
  }
}

function isAlreadyExists(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

function lstatOrCreate(folder: string): fs.Stats {
  const existing = fs.lstatSync(folder, { throwIfNoEntry: false });
  if (existing !== undefined) return existing;
  try {
    fs.mkdirSync(folder, { mode: OWNER_ONLY_MODE });
  } catch (error: unknown) {
    // Another process (a Playwright worker loading the config, or a second run) created it after the lstat.
    if (!isAlreadyExists(error)) throw error;
  }
  return fs.lstatSync(folder);
}

/**
 * Creates `<parentDir>/academy-playwright-firefox-home-<uid>` when absent and returns its path, or throws
 * FirefoxHomeRefusedError when it is a symlink, is not a directory, or is owned by a uid other than `uid`.
 */
export function ensureFirefoxHome(parentDir: string, uid: number): string {
  const folder = path.join(parentDir, `${FOLDER_NAME_PREFIX}${uid}`);
  const stats = lstatOrCreate(folder);
  if (stats.isSymbolicLink()) throw new FirefoxHomeRefusedError(folder, "is a symlink");
  if (!stats.isDirectory()) throw new FirefoxHomeRefusedError(folder, "is not a directory");
  if (stats.uid !== uid)
    throw new FirefoxHomeRefusedError(folder, `is owned by uid ${stats.uid}, not ${uid}`);
  return folder;
}
