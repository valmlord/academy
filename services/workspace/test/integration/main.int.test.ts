import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkUid, type WorkspaceKey, workspaceId, workspaceNames } from "../../src/identity.js";
import { REDACTION_MARKER } from "../../src/transcripts/redact.js";
import { TEST_LABEL } from "../support/sweep-predicate.js";
import {
  type CheckStream,
  CLOSE_CAP_MS,
  checksCourseRoot,
  END_CAP_MS,
  graderLeft,
  graderSeen,
  PUT_CAP_MS,
  pollUntil,
  RESPONSE_CAP_MS,
  readCheckStream,
  STARTED_CAP_MS,
  STDOUT_LINE_CAP_MS,
  slotOf,
  valueOrFail,
  withCap,
} from "./check-stream.js";
import { docker, inspectObject, TEST_IMAGE } from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT } from "./fixtures.js";
import { onCleanup, useTestInstance } from "./harness.js";

// I-main (design 12.2): the built entry point as compose runs it, with an explicit environment, so nothing of
// the test runner's own environment (or the root .env) reaches it.

const { instance } = useTestInstance("main.int.test.ts");

const MAIN = fileURLToPath(new URL("../../dist/main.js", import.meta.url));
const SECRET = "i-main-secret-0123456789abcdef-0123";
const STARTUP_TIMEOUT_MS = 15_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;
const POLL_MS = 100;
/** A fake value with no real key's prefix. */
const AGENT_KEY = "t115-fake-agent-key-not-real";
const AUTHORIZED = { authorization: `Bearer ${SECRET}` };
/** No test but I-main-transcripts and I-tr-main-key call a transcript route, and no startup check reads the root. */
const UNUSED_TRANSCRIPT_STORE_ROOT = "/transcript-store-unused";
const CHECK_KEY: WorkspaceKey = {
  userId: "main-check-user",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const WORKSPACE_PATH = `/v1/users/${CHECK_KEY.userId}/courses/${CHECK_KEY.courseId}/lessons/${CHECK_KEY.lessonId}/workspace`;
const MAIN_STOP_TEST_TIMEOUT_MS = 145_000;
const MAIN_SIGTERM_TEST_TIMEOUT_MS = 125_000;
/**
 * The capped steps sum to 82 s: startup 15 s (STARTUP_TIMEOUT_MS), the PUT and the capture POST 30 s each
 * (PUT_CAP_MS), exit 5 s (SHUTDOWN_TIMEOUT_MS) and close 2 s (CLOSE_CAP_MS). The other 8 s cover the fixture's
 * `docker exec`, which has no cap of its own, and the file read.
 */
const MAIN_CAPTURE_TEST_TIMEOUT_MS = 90_000;
const SESSION_ID = "5b2e8c1a-4d6f-4a8b-9c0d-2e4f6a8b0c13";
const SESSION_PROJECT = "/workspace/home/.claude/projects/-workspace-home-work";
// Docker Desktop's VM clock can differ from the host's; 10 minutes before the host's now is still before
// the fixture's write.
const SINCE_MARGIN_MS = 10 * 60_000;

const pinoLineSchema = z.looseObject({ msg: z.string().optional() });

const settingsSchema = z.object({
  idleStopMinutes: z.number(),
  idleWarningMinutes: z.number(),
  startSlowSeconds: z.number(),
  hasAgentApiKey: z.boolean(),
});

/** A port nothing listens on at this moment, picked by the OS. */
async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  if (address === null || typeof address === "string") throw new Error("no port assigned");
  return address.port;
}

interface Started {
  child: ChildProcess;
  /** Pino's request log goes to stdout, so a leak check must read it too. */
  stdout: () => string;
  stderr: () => string;
  exit: Promise<number | null>;
  /** The child's `close`: its stdout and stderr have been read to the end. `exit` can fire before that. */
  closed: Promise<void>;
}

function startMain(env: Readonly<Record<string, string>>): Started {
  // The Docker endpoint is the one thing taken from the runner, as turbo passes DOCKER_* through.
  const docker = process.env.DOCKER_HOST;
  const child = spawn(process.execPath, [MAIN], {
    env: { ...env, ...(docker === undefined ? {} : { DOCKER_HOST: docker }) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const exit = once(child, "exit").then(([code]: unknown[]) =>
    typeof code === "number" ? code : null,
  );
  const closed = once(child, "close").then(() => undefined);
  onCleanup(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  });
  return { child, stdout: () => stdout, stderr: () => stderr, exit, closed };
}

async function healthzOnceUp(base: string): Promise<number> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  for (;;) {
    try {
      return (await fetch(`${base}/healthz`)).status;
    } catch (error: unknown) {
      if (Date.now() > deadline) throw error;
      await sleep(POLL_MS);
    }
  }
}

function serviceEnv(port: number): Record<string, string> {
  return {
    WORKSPACE_SERVICE_SECRET: SECRET,
    WORKSPACE_INSTANCE: instance,
    WORKSPACE_HOST: "127.0.0.1",
    WORKSPACE_PORT: String(port),
    COURSE_ROOT: FIXTURE_COURSE_ROOT,
    TRANSCRIPT_STORE_ROOT: UNUSED_TRANSCRIPT_STORE_ROOT,
  };
}

function checkMessages(stdout: string): string[] {
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => pinoLineSchema.parse(JSON.parse(line)).msg ?? "")
    .filter((msg) => msg.startsWith("check "));
}

async function checksServiceEnv(port: number): Promise<Record<string, string>> {
  const root = await checksCourseRoot();
  onCleanup(() => rm(root, { recursive: true, force: true }));
  return {
    ...serviceEnv(port),
    COURSE_ROOT: root,
    WORKSPACE_IMAGE: TEST_IMAGE,
    WORKSPACE_CPU_LIMIT: "1",
    WORKSPACE_MEMORY_LIMIT: "256m",
    WORKSPACE_PIDS_LIMIT: "64",
  };
}

interface RunningCheck {
  started: Started;
  base: string;
  containerId: string;
  stream: CheckStream;
}

async function startWithRunningCheck(): Promise<RunningCheck> {
  const port = await freePort();
  const base = `http://127.0.0.1:${String(port)}`;
  const started = startMain(await checksServiceEnv(port));
  expect(await healthzOnceUp(base), "healthz").toBe(200);
  const put = valueOrFail(
    await withCap(
      fetch(`${base}${WORKSPACE_PATH}`, { method: "PUT", headers: AUTHORIZED }),
      PUT_CAP_MS,
    ),
    "PUT",
  );
  expect(put.status, "PUT status").toBe(200);
  const name = workspaceNames(instance, workspaceId(instance, CHECK_KEY)).container;
  const inspected = await inspectObject("container", name);
  expect(inspected?.labels[TEST_LABEL.instance], "the container's instance label").toBe(instance);
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const response = valueOrFail(
    await withCap(
      fetch(`${base}${WORKSPACE_PATH}/checks/long/run`, {
        method: "POST",
        headers: AUTHORIZED,
        signal: controller.signal,
      }),
      RESPONSE_CAP_MS,
    ),
    "the run's response headers",
  );
  const stream = readCheckStream(response);
  expect(await stream.until((line) => line.t === "started", STARTED_CAP_MS), "started").toBe(true);
  const containerId = inspected?.id ?? name;
  expect(await graderSeen(containerId, checkUid(0), "sleep 4272"), "the probe saw the grader").toBe(
    true,
  );
  return { started, base, containerId, stream };
}

describe("main", () => {
  it("I-main: serves /healthz and the authorized settings, and exits 0 within 5 s of SIGTERM", async () => {
    const port = await freePort();
    const base = `http://127.0.0.1:${String(port)}`;
    const started = startMain(serviceEnv(port));

    const health = await healthzOnceUp(base);
    const settings = await fetch(`${base}/v1/settings`, {
      headers: { authorization: `Bearer ${SECRET}` },
    });
    const settingsBody = settingsSchema.parse(await settings.json());
    const stoppingAt = Date.now();
    started.child.kill("SIGTERM");
    const code = await Promise.race([started.exit, sleep(SHUTDOWN_TIMEOUT_MS, "timeout")]);

    expect(health).toBe(200);
    expect(settings.status).toBe(200);
    expect(settingsBody).toEqual({
      idleStopMinutes: 30,
      idleWarningMinutes: 5,
      startSlowSeconds: 10,
      hasAgentApiKey: false,
    });
    expect(code).toBe(0);
    expect(Date.now() - stoppingAt).toBeLessThan(SHUTDOWN_TIMEOUT_MS);
  });

  it("I-main-key: reports that a key is set and prints it nowhere", async () => {
    const port = await freePort();
    const base = `http://127.0.0.1:${String(port)}`;
    const started = startMain({ ...serviceEnv(port), WORKSPACE_AGENT_API_KEY: AGENT_KEY });

    await healthzOnceUp(base);
    const settings = await fetch(`${base}/v1/settings`, {
      headers: { authorization: `Bearer ${SECRET}` },
    });
    const settingsText = await settings.text();
    started.child.kill("SIGTERM");
    await Promise.race([started.exit, sleep(SHUTDOWN_TIMEOUT_MS, "timeout")]);
    const closed = await withCap(started.closed, CLOSE_CAP_MS);

    expect(closed, "the child's output was read to the end").not.toBe("timed-out");
    expect(settingsSchema.parse(JSON.parse(settingsText)).hasAgentApiKey).toBe(true);
    expect(settingsText).not.toContain(AGENT_KEY);
    expect(started.stdout()).not.toContain(AGENT_KEY);
    expect(started.stderr()).not.toContain(AGENT_KEY);
  });

  it("I-main-transcripts: deletes a user's transcripts through the built entry point", async () => {
    const root = await mkdtemp(join(tmpdir(), "i-main-transcripts-"));
    onCleanup(() => rm(root, { recursive: true, force: true }));
    const attempt = join(root, "user-main-user", `attempt-${randomUUID()}`);
    await mkdir(attempt, { recursive: true });
    await writeFile(
      join(attempt, `${randomUUID()}.jsonl`),
      '{"type":"user","text":"synthetic line 1"}\n',
    );
    const port = await freePort();
    const base = `http://127.0.0.1:${String(port)}`;
    const started = startMain({ ...serviceEnv(port), TRANSCRIPT_STORE_ROOT: root });
    const url = `${base}/v1/users/main-user/transcripts`;

    await healthzOnceUp(base);
    const first = await fetch(url, { method: "DELETE", headers: AUTHORIZED });
    const userDirectoryLeft = await lstat(join(root, "user-main-user")).then(
      () => true,
      () => false,
    );
    const rootLeft = (await lstat(root)).isDirectory();
    const second = await fetch(url, { method: "DELETE", headers: AUTHORIZED });
    started.child.kill("SIGTERM");
    const code = await Promise.race([started.exit, sleep(SHUTDOWN_TIMEOUT_MS, "timeout")]);

    expect(first.status).toBe(204);
    expect(userDirectoryLeft).toBe(false);
    expect(rootLeft).toBe(true);
    expect(second.status).toBe(204);
    expect(code).toBe(0);
  });

  it("I-main: exits 1 without the secret, naming the variable", async () => {
    const { WORKSPACE_SERVICE_SECRET: _omitted, ...env } = serviceEnv(await freePort());
    const started = startMain(env);

    const code = await started.exit;
    const closed = await withCap(started.closed, CLOSE_CAP_MS);

    expect(code).toBe(1);
    expect(closed, "the child's output was read to the end").not.toBe("timed-out");
    expect(started.stderr()).toContain("WORKSPACE_SERVICE_SECRET");
  });

  it(
    "I-main-stop: a POST W/stop during a running check ends it service-stop in the service as compose runs it",
    async () => {
      const { started, base, containerId, stream } = await startWithRunningCheck();

      const stopped = valueOrFail(
        await withCap(
          fetch(`${base}${WORKSPACE_PATH}/stop`, { method: "POST", headers: AUTHORIZED }),
          PUT_CAP_MS,
        ),
        "POST W/stop",
      );
      expect(await stream.until((line) => line.t === "end", END_CAP_MS), "end line").toBe(true);

      expect(stream.lines().filter((line) => line.t === "end")).toEqual([
        { t: "end", end: "service-stop" },
      ]);
      expect(stopped.status).toBe(200);
      const messages = await pollUntil(
        () => checkMessages(started.stdout()),
        (lines) => lines.some((msg) => msg.includes("end=service-stop")),
        POLL_MS,
        STDOUT_LINE_CAP_MS,
      );
      expect(messages.filter((msg) => msg.includes("end=service-stop"))).toEqual([
        expect.stringContaining("reason=workspace-stop"),
      ]);
      expect((await inspectObject("container", containerId))?.state).toBe("exited");

      started.child.kill("SIGTERM");
      expect(await withCap(started.exit, SHUTDOWN_TIMEOUT_MS), "exit after SIGTERM").toEqual({
        ok: true,
        value: 0,
      });
      expect(await withCap(started.closed, CLOSE_CAP_MS), "closed").not.toBe("timed-out");
    },
    MAIN_STOP_TEST_TIMEOUT_MS,
  );

  it(
    "I-main-sigterm: SIGTERM during a running check ends it service-stop, starts its cleanup and exits 0 within 5 s, half of compose's 10 s grace",
    async () => {
      const { started, containerId, stream } = await startWithRunningCheck();

      const stoppingAt = Date.now();
      started.child.kill("SIGTERM");
      const [exit] = await Promise.all([
        withCap(started.exit, SHUTDOWN_TIMEOUT_MS),
        stream.until((line) => line.t === "end", SHUTDOWN_TIMEOUT_MS),
      ]);
      const elapsedMs = Date.now() - stoppingAt;
      const closed = await withCap(started.closed, CLOSE_CAP_MS);

      expect(stream.lines().filter((line) => line.t === "end")).toEqual([
        { t: "end", end: "service-stop" },
      ]);
      expect(exit, "exit after SIGTERM").toEqual({ ok: true, value: 0 });
      expect(elapsedMs).toBeLessThan(SHUTDOWN_TIMEOUT_MS);
      expect(closed, "closed").toEqual({ ok: true, value: undefined });
      const messages = checkMessages(started.stdout());
      const ends = messages.filter((msg) => msg.includes("end=service-stop"));
      expect(ends).toEqual([expect.stringContaining("reason=shutdown")]);
      const slot = slotOf(ends[0] ?? "");
      expect(slot, "the end log line's slot").toBe(0);
      expect(messages.filter((msg) => msg.includes(": cleanup="))).toEqual([
        expect.stringContaining(": cleanup=cleanup-started "),
      ]);
      expect(await graderLeft(containerId, checkUid(slot ?? 0))).toEqual([]);
    },
    MAIN_SIGTERM_TEST_TIMEOUT_MS,
  );

  it(
    "I-tr-main-key: captures through the built entry point and redacts the configured agent key",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "i-main-capture-"));
      onCleanup(() => rm(root, { recursive: true, force: true }));
      const port = await freePort();
      const base = `http://127.0.0.1:${String(port)}`;
      const started = startMain({
        ...(await checksServiceEnv(port)),
        WORKSPACE_AGENT_API_KEY: AGENT_KEY,
        TRANSCRIPT_STORE_ROOT: root,
      });
      expect(await healthzOnceUp(base), "healthz").toBe(200);
      const put = valueOrFail(
        await withCap(
          fetch(`${base}${WORKSPACE_PATH}`, { method: "PUT", headers: AUTHORIZED }),
          PUT_CAP_MS,
        ),
        "PUT",
      );
      expect(put.status, "PUT status").toBe(200);
      const name = workspaceNames(instance, workspaceId(instance, CHECK_KEY)).container;
      // printf '%s' prints its argument as given, so the line ends in the real newline the literal holds.
      const fixture = `mkdir -p ${SESSION_PROJECT} && printf '%s' '{"text":"printed ${AGENT_KEY}"}\n' > ${SESSION_PROJECT}/${SESSION_ID}.jsonl`;
      await docker(["exec", "-u", "1000:1000", name, "sh", "-c", fixture]);
      const attemptId = randomUUID();
      const since = new Date(Date.now() - SINCE_MARGIN_MS).toISOString();

      const capture = valueOrFail(
        await withCap(
          fetch(
            `${base}${WORKSPACE_PATH}/transcripts/${attemptId}?since=${encodeURIComponent(since)}`,
            { method: "POST", headers: AUTHORIZED },
          ),
          PUT_CAP_MS,
        ),
        "the capture",
      );
      const captureStatus = capture.status;
      const captureBody: unknown = await capture.json();
      started.child.kill("SIGTERM");
      const exit = await withCap(started.exit, SHUTDOWN_TIMEOUT_MS);
      const closed = await withCap(started.closed, CLOSE_CAP_MS);

      expect(exit, "exit after SIGTERM").not.toBe("timed-out");
      expect(closed, "closed").not.toBe("timed-out");
      expect(captureStatus).toBe(200);
      expect(captureBody).toEqual({
        outcome: "captured",
        transcriptPath: `user-main-check-user/attempt-${attemptId}`,
      });
      const content = await readFile(
        join(root, "user-main-check-user", `attempt-${attemptId}`, `${SESSION_ID}.jsonl`),
        "utf8",
      );
      expect(content).toContain(REDACTION_MARKER);
      expect(content).not.toContain(AGENT_KEY);
      expect(started.stdout()).not.toContain(AGENT_KEY);
      expect(started.stderr()).not.toContain(AGENT_KEY);
    },
    MAIN_CAPTURE_TEST_TIMEOUT_MS,
  );
});
