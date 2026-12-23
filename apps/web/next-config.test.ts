// @vitest-environment node
import { defaultConfig } from "next/dist/server/config-shared";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("next.config.ts", () => {
  it("NC-1 leaves cacheComponents off, by our config and by Next's default", async () => {
    // Skips the root .env: the config loads it at import (lib/root-env.ts), and a static import would load it
    // into this worker's process.env before the stub.
    vi.stubEnv("ACADEMY_SKIP_ROOT_ENV", "1");

    const { default: config } = await import("./next.config.ts");

    // Next copies experimental.cacheComponents over the top-level key whenever the experimental key is present
    // (warnOptionHasBeenMovedOutOfExperimental, next/dist/server/config.js), so it is read first.
    const isOn =
      config.experimental?.cacheComponents ??
      config.cacheComponents ??
      defaultConfig.cacheComponents;
    expect(
      isOn,
      "cacheComponents keeps a left route in <Activity>, so Back to a practice step keeps its tab state instead of reading ?tab= (LessonTabs, ia.md NV3 defect iii): recheck LessonTabs before turning it on",
    ).toBe(false);
  });
});
