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
import { terminateSocketsAfterShutdownGrace } from "./terminal/route.js";
import { TranscriptStore } from "./transcripts/store.js";

// Startup order: configuration (exit 1 naming the variable), the HTTP server (it listens even while Docker is
// down, answering 503), then the timers, reconcile, and the sweep of terminal shells a crashed service left behind
// (#125). SIGTERM and SIGINT abort the background passes, clear the timers, close the check runner, which ends
// the response of every running check, end terminal sessions with 1001, arm a `TERMINAL_SHUTDOWN_CLOSE_MS`
// deadline after which every WebSocket still open is terminated, then close the server.
//
// The close waits for the response to every request the service has begun to handle, also while
// that request's body is still arriving, until the response is handed to the system or its
// connection is gone. A connection whose upgrade request got past the onRequest hooks, a terminal's
// or any other one, such as an ordinary route reached with upgrade headers, is left to the
// websocket plugin, or ws under it, which closes it. One whose upgrade was refused before that, by
// the auth hook or before routing, the service ends as soon as its answer is written, during the
// close or not, and closes at most `REFUSED_UPGRADE_LINGER_MS` (1 s, http/drain.ts) later. When no
// response is left on the other connections, the close ends the service's side of each one still
// open and waits for the client to end its own (http/drain.ts): what a client has not received yet
// is lost when a container stops with the process. A connection that Node or the websocket plugin
// closes itself gets no such wait, for example one that is idle when the close begins or whose
// response says `Connection: close`, so the end of its last response can be lost. Apart from a
// refused upgrade's, the wait has no bound of its own: a client that stops reading, never ends its
// request body or keeps its side open can hold it until it disconnects, Node's keep-alive timeout
// closes its connection or the stop timeout kills the process (ADR-0013 item 9). A terminal's
// socket is waited for separately, until its peer answers the close frame or leaves, at most
// `TERMINAL_SHUTDOWN_CLOSE_MS` (2 s, terminal/route.ts) after the sessions end; then every
// WebSocket still open is terminated. The background passes (reconcile at startup and every 5
// minutes, the startup sweep of terminal shells, the idle sweep) no longer hold the exit: the abort
// cuts the Docker request each has in flight, none sends another, and the shell sweep does not start
// after it (#481). Other work that still talks to Docker, the shell kills and check cleanups the
// shutdown starts and a transcript helper's removal, can keep the process alive after the close.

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
    checks: {
      runner: checks,
      readCourse,
      agentApiKey: config.agentApiKey,
      mentor: { model: config.mentorModel, budgetUsd: config.mentorBudgetUsd },
    },
    transcripts: {
      store: new TranscriptStore(config.transcriptStoreRoot),
      source: runtime,
      agentApiKey: config.agentApiKey,
      instance: config.instance,
    },
  });
  logTarget.current = app.log;

  await app.listen({ host: config.host, port: config.port });
  // Aborted first at shutdown, so no background pass holds the exit with a Docker call in flight (#481). Only the
  // passes get its signal: the shell kills and check cleanups the shutdown starts must still reach Docker.
  const stopPasses = new AbortController();
  const timers = [
    every(IDLE_SWEEP_INTERVAL_MS, () => manager.sweepIdle(stopPasses.signal)),
    every(RECONCILE_INTERVAL_MS, () => reconciler.runPass(stopPasses.signal)),
  ];
  const shutdown = (signal: NodeJS.Signals): void => {
    stopPasses.abort();
    app.log.info(`workspace: ${signal}, shutting down`);
    for (const timer of timers) clearInterval(timer);
    checks.stopAll();
    terminals.closeAll();
    terminateSocketsAfterShutdownGrace(app);
    void app.close().then(() => {
      process.exitCode = 0;
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  await reconciler.runPass(stopPasses.signal);
  await sweepOrphanShells({
    runtime,
    terminals,
    workspaces: manager,
    mutex,
    instance: config.instance,
    log,
    signal: stopPasses.signal,
  });
}

main().catch((error: unknown) => {
  console.error(`workspace: startup failed: ${errorKindAndCode(error)}`);
  process.exit(1);
});
