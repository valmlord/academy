// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureFirefoxHome, FirefoxHomeRefusedError } from "./firefox-home";

const FOLDER_NAME_PREFIX = "academy-playwright-firefox-home-";
const PERMISSION_BITS = 0o777;

const parents: string[] = [];

function newParent(): string {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "firefox-home-test-"));
  parents.push(parent);
  return parent;
}

function ownUid(): number {
  if (process.getuid === undefined)
    throw new Error(`process.getuid is undefined on ${process.platform}`);
  return process.getuid();
}

function refusalOf(call: () => unknown): FirefoxHomeRefusedError {
  try {
    call();
  } catch (error: unknown) {
    if (error instanceof FirefoxHomeRefusedError) return error;
    throw error;
  }
  throw new Error("expected FirefoxHomeRefusedError, the call returned");
}

afterEach(() => {
  for (const parent of parents.splice(0)) fs.rmSync(parent, { recursive: true, force: true });
});

describe("ensureFirefoxHome", () => {
  it("creates the folder under the parent with mode 0700 and returns its path", () => {
    const parent = newParent();
    const uid = ownUid();

    const folder = ensureFirefoxHome(parent, uid);

    expect(folder).toBe(path.join(parent, `${FOLDER_NAME_PREFIX}${uid}`));
    const stats = fs.lstatSync(folder);
    expect(stats.isDirectory()).toBe(true);
    expect(stats.mode & PERMISSION_BITS).toBe(0o700);
  });

  it("returns the same path on a second call and keeps the files inside", () => {
    const parent = newParent();
    const uid = ownUid();
    const first = ensureFirefoxHome(parent, uid);
    fs.writeFileSync(path.join(first, "kept.txt"), "kept");

    const second = ensureFirefoxHome(parent, uid);

    expect(second).toBe(first);
    expect(fs.readFileSync(path.join(second, "kept.txt"), "utf8")).toBe("kept");
  });

  it("refuses a symlink at the path even when it points to a folder of the same user", () => {
    const parent = newParent();
    const uid = ownUid();
    const target = path.join(parent, "own-folder");
    fs.mkdirSync(target);
    const folder = path.join(parent, `${FOLDER_NAME_PREFIX}${uid}`);
    fs.symlinkSync(target, folder);

    const error = refusalOf(() => ensureFirefoxHome(parent, uid));

    expect(error.message).toContain(folder);
    expect(error.message).toContain("is a symlink");
  });

  it("refuses an existing folder owned by another uid than the one asked for", () => {
    const parent = newParent();
    const otherUid = ownUid() + 1;
    const folder = path.join(parent, `${FOLDER_NAME_PREFIX}${otherUid}`);
    fs.mkdirSync(folder, { mode: 0o700 });

    const error = refusalOf(() => ensureFirefoxHome(parent, otherUid));

    expect(error.message).toContain(folder);
    expect(error.message).toContain(`not ${otherUid}`);
  });

  it("refuses a regular file at the path", () => {
    const parent = newParent();
    const uid = ownUid();
    const folder = path.join(parent, `${FOLDER_NAME_PREFIX}${uid}`);
    fs.writeFileSync(folder, "not a folder");

    const error = refusalOf(() => ensureFirefoxHome(parent, uid));

    expect(error.message).toContain(folder);
    expect(error.message).toContain("is not a directory");
  });
});
