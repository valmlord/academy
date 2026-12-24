import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { destructiveE2eDecision, requireDestructiveE2eInCi } from "./lib/disposable-stack.ts";
import { ensureFirefoxHome, FirefoxUidUnavailableError } from "./lib/firefox-home.ts";
import { loadRootEnv, readRootEnvKeys } from "./lib/root-env.ts";
import { expectedProjectFromShell } from "./lib/stack-web-container.ts";
import { expectedInstanceFromShell } from "./lib/stack-workspace-objects.ts";

// The specs read SEED_EMAIL / SEED_PASSWORD from the root .env when it exists, like pnpm dev and the
// seed; a variable already set in the shell wins over the file. ACADEMY_SKIP_ROOT_ENV=1 skips the file for
// isolated runs (lib/root-env.ts).
const rootEnvFile = path.join(import.meta.dirname, "../../.env");
loadRootEnv({
  env: process.env,
  file: rootEnvFile,
  log: (line) => console.error(line),
});

// The compose web service's default WEB_PORT; E2E_BASE_URL points the run at any other server.
const defaultBaseUrl = "http://127.0.0.1:3080";
export const baseURL = process.env.E2E_BASE_URL ?? defaultBaseUrl;
const isCi = process.env.CI !== undefined;

/** Holds the seeded user's live session cookie: git-ignored, never uploaded with the CI report. */
export const STORAGE_STATE = "playwright/.auth/learner.json";

export class InvalidE2eSwitchError extends Error {
  constructor(name: string) {
    super(`${name} must be 1 or unset`);
    this.name = "InvalidE2eSwitchError";
  }
}

/**
 * The e2e switches of #32 (design 10.5, D12): exported in the shell only. A typo such as `E2E_TERMINAL=true`
 * fails the run at config load instead of silently skipping the terminal specs.
 */
export function isSwitchOn(
  name:
    | "E2E_TERMINAL"
    | "E2E_WEBKIT"
    | "E2E_FIREFOX"
    | "E2E_SERVICE_DOWN"
    | "E2E_DISPOSABLE_STACK"
    | "E2E_COURSE_UNREADABLE"
    | "E2E_FIXTURE_COURSE_ROOT"
    | "E2E_VOLUME_RECREATED"
    | "E2E_HANDOVER"
    | "E2E_FIXTURE_CHECKS",
): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return false;
  if (value !== "1") throw new InvalidE2eSwitchError(name);
  return true;
}

export class RetiredE2eSwitchError extends Error {
  constructor() {
    super("E2E_ALL_BROWSERS was replaced by E2E_WEBKIT and E2E_FIREFOX");
    this.name = "RetiredE2eSwitchError";
  }
}

// An old invocation with E2E_ALL_BROWSERS would otherwise silently run Chromium only (D17).
const retiredSwitch = process.env.E2E_ALL_BROWSERS;
if (retiredSwitch !== undefined && retiredSwitch !== "") throw new RetiredE2eSwitchError();

isSwitchOn("E2E_TERMINAL");
isSwitchOn("E2E_SERVICE_DOWN");
isSwitchOn("E2E_COURSE_UNREADABLE");
const isWebkit = isSwitchOn("E2E_WEBKIT");
const isFirefox = isSwitchOn("E2E_FIREFOX");
isSwitchOn("E2E_DISPOSABLE_STACK");
isSwitchOn("E2E_FIXTURE_COURSE_ROOT");
isSwitchOn("E2E_VOLUME_RECREATED");
isSwitchOn("E2E_HANDOVER");
isSwitchOn("E2E_FIXTURE_CHECKS");

// #106 design 2.8: e2e/environment-actions.spec.ts resets a working folder and e2e/check-run.spec.ts passes a
// lesson, so they run only on a disposable stack (isolated-stack.sh --e2e, CI) and skip with this decision's
// reason anywhere else. The root .env's names are read in every Playwright process alike, so a switch from the
// file never counts as one from the shell. Where CI runs the terminal suite, a skip would hide a lost wiring: the
// config fails at load instead.
const rootEnvKeys = readRootEnvKeys({ env: process.env, file: rootEnvFile });
export const DESTRUCTIVE_E2E = destructiveE2eDecision({ env: process.env, rootEnvKeys, baseURL });
// e2e/course-unreadable.spec.ts, e2e/course-states.spec.ts and e2e/frame-states.spec.ts change only a container of
// this compose project, and e2e/volume-recreated.spec.ts removes workspace objects only when this project's workspace
// service runs with STACK_WORKSPACE_INSTANCE; their stage names it. (frame-states.spec.ts also renames
// lesson_progress or attempts in the DATABASE_URL database, after checking that it holds the user the spec signed up
// through this stack: e2e/progress-read-fault.ts.)
export const STACK_COMPOSE_PROJECT = expectedProjectFromShell(process.env, rootEnvKeys);
// e2e/volume-recreated.spec.ts removes workspace objects of this instance only, which its stage names.
export const STACK_WORKSPACE_INSTANCE = expectedInstanceFromShell(process.env, rootEnvKeys);
requireDestructiveE2eInCi({ env: process.env, rootEnvKeys, decision: DESTRUCTIVE_E2E });

// The specs that type into a terminal run in their own projects after every other spec, so no other spec has
// a page open on a terminal lesson and takes its session over meanwhile (design 10.5).
const TERMINAL_SPECS = [
  /terminal\.spec\.ts/,
  /region-keys\.spec\.ts/,
  /environment-actions\.spec\.ts/,
  /check-run\.spec\.ts/,
  /bug-hunt\.spec\.ts/,
  /check-end-refresh\.spec\.ts/,
  /step-rail\.spec\.ts/,
];
const REGION_KEYS_SPEC = /region-keys\.spec\.ts/;

function firefoxHome(): string {
  if (process.getuid === undefined) throw new FirefoxUidUnavailableError(process.platform);
  return ensureFirefoxHome(os.tmpdir(), process.getuid());
}

// No webServer: the tests run against the compose stack (or a server the caller started).
export default defineConfig({
  testDir: "./e2e",
  forbidOnly: isCi,
  retries: 0,
  // The github reporter names no passed test; ci.yml reads the JSON report to show that the passing check run ran.
  // No html report in CI (#708): it keeps each failed Playwright API step's own error, with the call log that holds
  // the session cookie, even when the test caught that error and threw a safe one, and CI uploads its reports.
  reporter: isCi ? [["github"], ["json", { outputFile: "test-results/e2e.json" }]] : "list",
  use: {
    baseURL,
    // No traces in CI (#708): a trace holds the session cookie in the context options' storageState, in request
    // headers and in call logs, Playwright has no option to redact them, and CI uploads test-results. Local runs keep
    // a failed test's trace.
    trace: isCi ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: STORAGE_STATE },
      testIgnore: TERMINAL_SPECS,
      dependencies: ["setup"],
    },
    {
      name: "terminal",
      use: { ...devices["Desktop Chrome"], storageState: STORAGE_STATE },
      testMatch: TERMINAL_SPECS,
      dependencies: ["chromium"],
    },
    // The region keys in the other engines (D10). One engine at a time is on the region-keys lesson, so the chain
    // is linear: terminal -> terminal-webkit -> terminal-firefox. WebKit runs with E2E_WEBKIT=1 and Firefox with
    // E2E_FIREFOX=1; isolated-stack.sh --e2e sets both. CI installs Chromium only.
    ...(isWebkit
      ? [
          {
            name: "terminal-webkit",
            use: { ...devices["Desktop Safari"], storageState: STORAGE_STATE },
            testMatch: REGION_KEYS_SPEC,
            dependencies: ["terminal"],
          },
        ]
      : []),
    ...(isFirefox
      ? [
          {
            name: "terminal-firefox",
            use: {
              ...devices["Desktop Firefox"],
              storageState: STORAGE_STATE,
              // On macOS 27 Playwright's Firefox exits with "Could not find profile folder."
              // (microsoft/playwright#42768): Gecko looks up its app-data folder through Cocoa, not $HOME, and -profile
              // does not stop that lookup. CFFIXED_USER_HOME moves it into a folder of our own. Measured on macOS
              // 27.2.1 with Playwright 1.64.1 and 1.65.1 (#111). The folder is reused because one that Firefox has used
              // could not be removed afterwards.
              ...(process.platform === "darwin"
                ? { launchOptions: { env: { ...process.env, CFFIXED_USER_HOME: firefoxHome() } } }
                : {}),
            },
            testMatch: REGION_KEYS_SPEC,
            dependencies: [isWebkit ? "terminal-webkit" : "terminal"],
          },
        ]
      : []),
  ],
});
