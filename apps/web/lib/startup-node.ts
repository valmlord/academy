import { migrateDatabase } from "@academy/db";
import { type EveryCourse, readEveryCourse } from "./course/courses";
import { nodeCourseFs } from "./course/node-fs";
import { courseRoot } from "./course/root";
import { type RecomputeDeps, recomputeOutcomesOnStartup } from "./progress/recompute";
import { sweepStaleAttemptsOnStartup } from "./progress/stale-sweep";
import { migrateOnStartup } from "./startup";

// Node-only wiring of the startup steps: migrateOnStartup, then the stale-attempt sweep, then the
// lesson outcome recompute, then the account deletion sweep, so the recompute sees the swept attempts.

/**
 * The steps after migrate: the stale sweep first, so the recompute sees the swept attempts
 * (ADR-0007 rule 7). Both get one course read, because course content changes only with a new image
 * (ADR-0009 item 8).
 */
export async function runStartupAfterMigrate(deps: RecomputeDeps): Promise<void> {
  let coursesRead: Promise<EveryCourse> | undefined;
  const readCourses = (): Promise<EveryCourse> => {
    coursesRead ??= deps.readCourses();
    return coursesRead;
  };
  await sweepStaleAttemptsOnStartup({ ...deps, readCourses });
  await recomputeOutcomesOnStartup({ ...deps, readCourses });
}

export async function runStartup(): Promise<void> {
  await migrateOnStartup({
    databaseUrl: process.env.DATABASE_URL,
    authEnv: {
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
      BETTER_AUTH_SECRETS: process.env.BETTER_AUTH_SECRETS,
    },
    workspaceEnv: {
      WORKSPACE_SERVICE_URL: process.env.WORKSPACE_SERVICE_URL,
      WORKSPACE_SERVICE_SECRET: process.env.WORKSPACE_SERVICE_SECRET,
      TERMINAL_RECONNECT_ATTEMPTS: process.env.TERMINAL_RECONNECT_ATTEMPTS,
      TERMINAL_RELAY_MAX_SECONDS: process.env.TERMINAL_RELAY_MAX_SECONDS,
      ENVIRONMENT_START_SLOW_SECONDS: process.env.ENVIRONMENT_START_SLOW_SECONDS,
      CHECK_STREAM_RECONNECT_ATTEMPTS: process.env.CHECK_STREAM_RECONNECT_ATTEMPTS,
      CHECK_STATUS_TEXT_GAP_MS: process.env.CHECK_STATUS_TEXT_GAP_MS,
    },
    publicOriginEnv: { ACADEMY_PUBLIC_ORIGIN: process.env.ACADEMY_PUBLIC_ORIGIN },
    smtpEnv: {
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASSWORD: process.env.SMTP_PASSWORD,
      SMTP_FROM: process.env.SMTP_FROM,
    },
    readHoldEnv: { ACADEMY_E2E_READ_HOLD: process.env.ACADEMY_E2E_READ_HOLD },
    migrate: (url) => migrateDatabase(url),
    exit: (code) => process.exit(code),
    logError: (line) => console.error(line),
    logInfo: (line) => console.log(line),
  });
  const databaseUrl = process.env.DATABASE_URL;
  // migrateOnStartup has exited on an unset URL; this narrows the type for the compiler.
  if (databaseUrl === undefined) return;
  await runStartupAfterMigrate({
    databaseUrl,
    // Not lib/course/server: its reads are per-request cache() of React, and this runs outside any request.
    readCourses: () =>
      readEveryCourse({ fs: nodeCourseFs, root: () => courseRoot(process.env, process.cwd()) }),
    logError: (line) => console.error(line),
    logInfo: (line) => console.log(line),
  });
  // Loaded here, not imported at the top: the sweep removes files through the workspace client, whose server-only
  // marker throws outside Next's bundler, and startup.int.test.ts imports this module.
  const { startAccountDeletionSweepOnStartup } = await import("./account/deletion-sweep-start");
  await startAccountDeletionSweepOnStartup({ databaseUrl });
}
