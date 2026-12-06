import { migrateDatabase } from "@academy/db";
import { readEveryCourse } from "./course/courses";
import { nodeCourseFs } from "./course/node-fs";
import { courseRoot } from "./course/root";
import { recomputeOutcomesOnStartup } from "./progress/recompute";
import { migrateOnStartup } from "./startup";

// Node-only wiring of migrateOnStartup and the lesson outcome recompute. #34 adds the stale-attempt
// sweep between them, so the recompute sees the swept attempts.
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
    readHoldEnv: { ACADEMY_E2E_READ_HOLD: process.env.ACADEMY_E2E_READ_HOLD },
    migrate: (url) => migrateDatabase(url),
    exit: (code) => process.exit(code),
    logError: (line) => console.error(line),
    logInfo: (line) => console.log(line),
  });
  const databaseUrl = process.env.DATABASE_URL;
  // migrateOnStartup has exited on an unset URL; this narrows the type for the compiler.
  if (databaseUrl === undefined) return;
  await recomputeOutcomesOnStartup({
    databaseUrl,
    // Not lib/course/server: its reads are per-request cache() of React, and this runs outside any request.
    readCourses: () =>
      readEveryCourse({ fs: nodeCourseFs, root: () => courseRoot(process.env, process.cwd()) }),
    logError: (line) => console.error(line),
    logInfo: (line) => console.log(line),
  });
}
