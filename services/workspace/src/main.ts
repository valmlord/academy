import { CheckRunner, checksTarReader } from "./checks/runner.js";
import { type Config, loadConfig } from "./config.js";
import { readCourseById, readEveryCourse } from "./course/lessons.js";
import { DockerEngine } from "./docker/engine.js";
import { DockerRuntime } from "./docker/runtime.js";
import { InvalidConfigError } from "./errors.js";
import { buildApp } from "./http/app.js";
import { IdleTracker } from "./idle.js";
import { KeyedMutex } from "./lock.js";
import { errorKindAndCode } from "./log-fields.js";
import { fanOutStopHooks, type ServiceLog, WorkspaceManager } from "./manager.js";
import { Reconciler } from "./reconcile.js";
import { sweepOrphanShells } from "./terminal/orphan-sweep.js";
import { TerminalRegistry } from "./terminal/registry.js";
import { TranscriptStore } from "./transcripts/store.js";

// Startup order: configuration (exit 1 naming the variable), the HTTP server (it listens even while Docker is
// down, answering 503), then the timers, reconcile, and the sweep of terminal shells a crashed service left behind
// (#125). SIGTERM and SIGINT clear the timers, close the check runner, end terminal sessions with 1001, then close
// the server. Every check response is ended before the server closes; nothing ends a transcript read. The close
// waits for the connections that were in use when it began, not only for their responses: a client that stops
// reading can hold it, and so can one that has its whole response and keeps the connection alive. Past the stop
// timeout the process is killed.

/** Design 6.4: often enough that a workspace stops within half a minute of its idle time. */
const IDLE_SWEEP_INTERVAL_MS = 30_000;
/** Design 6.5: GC of orphans and re-adoption are not urgent; the startup pass covers a restart. */
const RECONCILE_INTERVAL_MS = 5 * 60_000;

/** The configuration, or `null` after printing the broken rule (never the value). */
function readConfig(): Config | null {
  try {
    return loadConfig(process.env);
  } catch (error: unknown) {
    if (!(error instanceof InvalidConfigError)) throw error;
    console.error(`workspace: invalid configuration: ${error.message}`);
    return null;
  }
}

/** Runs `task` every `intervalMs`, skipping a tick while the previous run is still going. */
function every(intervalMs: number, task: () => Promise<void>): NodeJS.Timeout {
  let isRunning = false;
  return setInterval(() => {
    if (isRunning) return;
    isRunning = true;
    void task().finally(() => {
      isRunning = false;
    });
  }, intervalMs);
}

async function main(): Promise<void> {
  const config = readConfig();
  if (config === null) {
    process.exitCode = 1;
    return;
  }
  const runtime = new DockerRuntime({
    engine: new DockerEngine(),
    instance: config.instance,
    courseRoot: config.courseRoot,
    limits: config.limits,
    agentApiKey: config.agentApiKey,
  });
  const tracker = new IdleTracker({
    stopMinutes: config.idleStopMinutes,
    warningMinutes: config.idleWarningMinutes,
    now: Date.now,
  });
  const mutex = new KeyedMutex();
  const readCourse = (courseId: string) => readCourseById(config.courseRoot, courseId);
  // The manager and reconcile log through Fastify's logger, which exists only once the app is built.
  const logTarget: { current: ServiceLog } = { current: console };
  const log: ServiceLog = {
    info: (message) => logTarget.current.info(message),
    warn: (message) => logTarget.current.warn(message),
  };
  const manager = new WorkspaceManager({
    runtime,
    readCourse,
    instance: config.instance,
    imageOverride: config.imageOverride,
    tracker,
    mutex,
    log,
    now: Date.now,
    // The registry and the runner are built just below; a stop, remove or idle stop reads the getter only after the
    // server is listening.
    stopHooks: fanOutStopHooks(() => [terminals, checks], log),
  });
  const terminals = new TerminalRegistry({
    runtime,
    workspaces: manager,
    mutex,
    instance: config.instance,
    shell: config.terminalShell,
    scrollbackLines: config.terminalScrollbackLines,
    log,
  });
  const reconciler = new Reconciler({
    runtime,
    readCourses: () => readEveryCourse(config.courseRoot),
    instance: config.instance,
    tracker,
    mutex,
    log,
  });
  // Each run logs through its own request's logger, so its lines carry the request id; the runner has no logger.
  const checks = new CheckRunner({
    startCheck: (spec) => runtime.startCheck(spec),
    mutex,
    lockKey: (key) => manager.lockKey(key),
    touch: (key) => manager.touchFromCheck(key),
    readChecksTar: checksTarReader(config.courseRoot),
    instance: config.instance,
    trust: manager,
  });
  const { app } = buildApp({
    secret: config.secret,
    manager,
    settings: {
      idleStopMinutes: config.idleStopMinutes,
      idleWarningMinutes: config.idleWarningMinutes,
      startSlowSeconds: config.startSlowSeconds,
      hasAgentApiKey: config.agentApiKey !== null,
    },
    limits: config.limits,
    terminals,
    checks: { runner: checks, readCourse },
    transcripts: {
      store: new TranscriptStore(config.transcriptStoreRoot),
      source: runtime,
      agentApiKey: config.agentApiKey,
      instance: config.instance,
    },
  });
  logTarget.current = app.log;

  await app.listen({ host: config.host, port: config.port });
  const timers = [
    every(IDLE_SWEEP_INTERVAL_MS, () => manager.sweepIdle()),
    every(RECONCILE_INTERVAL_MS, () => reconciler.runPass()),
  ];
  const shutdown = (signal: NodeJS.Signals): void => {
    app.log.info(`workspace: ${signal}, shutting down`);
    for (const timer of timers) clearInterval(timer);
    checks.stopAll();
    terminals.closeAll();
    void app.close().then(() => {
      process.exitCode = 0;
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  await reconciler.runPass();
  await sweepOrphanShells({
    runtime,
    terminals,
    workspaces: manager,
    mutex,
    instance: config.instance,
    log,
  });
}

main().catch((error: unknown) => {
  console.error(`workspace: startup failed: ${errorKindAndCode(error)}`);
  process.exit(1);
});
