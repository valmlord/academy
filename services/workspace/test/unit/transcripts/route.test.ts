import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TranscriptStore } from "../../../src/transcripts/store.js";
import { AUTHORIZED, type TestApp, testApp } from "../../support/http.js";

// The delete route over a store under the test's own mkdtemp parent. Fixtures are synthetic.

const SYNTHETIC_LINE = '{"type":"user","text":"synthetic line 1"}\n';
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

function openApp(storeRoot: string): TestApp {
  const built = testApp({ transcripts: new TranscriptStore(storeRoot) });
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
