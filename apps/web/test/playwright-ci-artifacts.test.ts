import type { PlaywrightTestConfig } from "@playwright/test";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";

// #708: what the e2e config lets CI record and write. A trace and the html report hold the session cookie, and CI
// uploads its reports to a public artifact, so both are off when CI is set and stay as before locally.

const E2E_SWITCHES = [
  "E2E_TERMINAL",
  "E2E_WEBKIT",
  "E2E_FIREFOX",
  "E2E_SERVICE_DOWN",
  "E2E_DISPOSABLE_STACK",
  "E2E_COURSE_UNREADABLE",
  "E2E_FIXTURE_COURSE_ROOT",
  "E2E_VOLUME_RECREATED",
  "E2E_HANDOVER",
  "E2E_FIXTURE_CHECKS",
  "E2E_ALL_BROWSERS",
];

/** Imports the config afresh, because it reads `CI` at load. */
async function loadConfig(ci: string | undefined): Promise<PlaywrightTestConfig> {
  // A clean import: no root .env, and no switch of the runner's own shell fails the load.
  for (const name of E2E_SWITCHES) vi.stubEnv(name, undefined);
  vi.stubEnv("ACADEMY_SKIP_ROOT_ENV", "1");
  vi.stubEnv("CI", ci);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { default: config } = await import("../playwright.config.ts");
  return config;
}

describe("Playwright CI artifacts", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("records no playwright trace when CI is set", async () => {
    const config = await loadConfig("true");

    const projectTraces = (config.projects ?? []).map((project) => project.use?.trace);

    expect(config.use?.trace).toBe("off");
    expect(projectTraces.filter((trace) => trace !== undefined)).toEqual([]);
  });

  it("keeps a failed test's trace locally when CI is unset", async () => {
    const config = await loadConfig(undefined);

    const trace = config.use?.trace;

    expect(trace).toBe("retain-on-failure");
  });

  it("writes no html report when CI is set", async () => {
    const config = await loadConfig("true");

    const reporter = config.reporter;
    assert(Array.isArray(reporter), "the CI reporter is not a list");
    const names = reporter.map((entry) => entry[0]);

    expect(names).not.toContain("html");
    expect(reporter).toEqual([["github"], ["json", { outputFile: "test-results/e2e.json" }]]);
  });

  it("keeps the list reporter locally when CI is unset", async () => {
    const config = await loadConfig(undefined);

    const reporter = config.reporter;

    expect(reporter).toBe("list");
  });
});
