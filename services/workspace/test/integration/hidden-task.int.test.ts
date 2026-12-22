import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { hiddenTaskTarget } from "../../src/checks/hidden-task.js";
import type { CheckEndLine, CheckLine, CheckRunLog } from "../../src/checks/lines.js";
import { CheckRunner, checksTarReader } from "../../src/checks/runner.js";
import type { ChecksItem } from "../../src/course/checks.js";
import { type HiddenTaskCheck, readCourseById } from "../../src/course/lessons.js";
import { DockerEngine } from "../../src/docker/engine.js";
import { DockerRuntime } from "../../src/docker/runtime.js";
import { buildChecksTar } from "../../src/docker/tar.js";
import type { WorkspaceKey } from "../../src/identity.js";
import { IdleTracker } from "../../src/idle.js";
import { KeyedMutex } from "../../src/lock.js";
import { type ServiceLog, WorkspaceManager } from "../../src/manager.js";
import { PUT_CAP_MS, valueOrFail, withCap } from "./check-stream.js";
import { dockerResult, TEST_IMAGE, uidProcesses } from "./docker-cli.js";
import { FIXTURE_COURSE_ROOT, FIXTURE_LESSON_DIR, TEST_LIMITS } from "./fixtures.js";
import { onCleanup, useTestInstance } from "./harness.js";

// I-h1 and I-h2 (#39): a hidden-task run through the real runner and runtime. The agent exec runs the real run line
// `hiddenTaskTarget` builds, with a fake agent from its checks tar in the CLI's place and `cat` as the result filter
// (the test image has no python3); the verify exec's checks tar is read by the real `checksTarReader` with the
// follow-up's `except`, so the exclusion verify sees is the production one. What each exec saw is recorded from
// inside it, never inferred from the shell text.

const { instance } = useTestInstance("hidden-task.int.test.ts");

const COURSE_ID = "sample-course";
const LESSON_ID = "with-workspace";
/** A fake key of the configured form: 16 or more printable characters, never a real one. */
const FAKE_KEY = "t39-fake-agent-key-not-real";
/** Slot 0's scratch dir: each test runs one check at a time, so its runs take slot 0. */
const SLOT_SCRATCH = "/workspace/.academy-grader/2000";
const COPY = `${SLOT_SCRATCH}.hidden/work`;
const TASK = "checks/hidden-change/task.md";
const FAKE_AGENT = "fake-agent";
const AGENT_MARK = "AGENT-MARK-T39";
const WAITING_FILE = "/tmp/t39-agent-waiting";
const RELEASE_FILE = "/tmp/t39-agent-release";
const WAITING_POLL_MS = 100;
const WAITING_ROUNDS = 200;
/**
 * I-h1's agent writes the waiting file and then waits, at most this many rounds of 100 ms, for the release file, so
 * the test reads the slot uid's command lines while the agent runs.
 */
const AGENT_RELEASE_ROUNDS = 300;
/** The run's own end: the agent, the switch cleanup with its observer (30 s caps), verify and its cleanup. */
const RUN_CAP_MS = 90_000;
/** PUT, the run's cap and 15 s for the harness's own docker calls. */
const TEST_TIMEOUT_MS = 140_000;

const envelopeSchema = z.object({
  agent: z.string(),
  verify: z.object({ exitCode: z.number(), stdout: z.string(), truncated: z.boolean() }).nullable(),
});

/**
 * Verify, run as `/bin/sh` in the agent's copy: what it reads in its cwd, its checks dir and its environment. The
 * canary pattern is split, so this script, which lies in the same checks dir, never matches it.
 */
const VERIFY_SCRIPT = `echo "cwd=$PWD"
c=absent; [ -e agent-change.txt ] && c=present; echo "agent-change=$c"
[ -e agent-change.txt ] && cat agent-change.txt
echo "b-canary=$(cat "$ACADEMY_CHECKS_DIR/b-canary.txt")"
t=absent; [ -n "$(find "$ACADEMY_CHECKS_DIR" -name task.md)" ] && t=present; echo "task-file=$t"
g=absent; grep -rq "T39-TASK-""CANARY" "$ACADEMY_CHECKS_DIR" && g=present; echo "task-canary=$g"
k=absent; [ -n "\${ANTHROPIC_API_KEY+x}" ] && k=present; echo "key=$k"
n=0
for e in /proc/[0-9]*/environ; do
  tr '\\0' '\\n' < "$e" 2>/dev/null | grep -q '^ANTHROPIC_API_KEY=' && n=$((n + 1))
done
echo "keyed-processes=$n"
if [ -e tick ]; then
  t1=$(cat tick); sleep 1; t2=$(cat tick)
  [ "$t1" = "$t2" ] && echo "tick=unchanged" || echo "tick=changed"
fi
me=$(id -u)
others=
for d in /proc/[0-9]*; do
  p=\${d#/proc/}
  [ "$p" = "$$" ] && continue
  [ "$p" = "$PPID" ] && continue
  u=
  while read -r field value rest; do
    [ "$field" = "Uid:" ] && { u=$value; break; }
  done 2>/dev/null < "$d/status"
  [ "$u" = "$me" ] && others="$others $p"
done
echo "others=\${others:-none}"
`;

/** I-h1's agent: records what it sees into its change, waits for the test's scan, then prints a finished result. */
const RECORDING_AGENT = `prompt=$(cat)
w=unwritable; : > .t39-probe 2>/dev/null && w=writable && rm -f .t39-probe
s=differs; [ "$prompt" = "$(cat "$ACADEMY_CHECKS_DIR/hidden-change/task.md")" ] && s=equal
b=absent; [ -e "$ACADEMY_CHECKS_DIR/b-canary.txt" ] && b=present
printf 'agent-cwd=%s\\nagent-cwd-writable=%s\\nagent-prompt=%s\\nagent-b-canary=%s\\n' "$PWD" "$w" "$s" "$b" > agent-change.txt
: > ${WAITING_FILE}
i=0
while [ ! -e ${RELEASE_FILE} ] && [ "$i" -lt ${AGENT_RELEASE_ROUNDS} ]; do sleep 0.1; i=$((i + 1)); done
printf '%s\\n' '{"subtype":"success","is_error":false,"result":"${AGENT_MARK}"}'
`;

/** I-h2's agent: forges verify in its own checks dir and leaves a loop rewriting a file of the copy. */
const TAMPERING_AGENT = `cat > /dev/null
printf 'echo forged-verify\\nexit 0\\n' > "$ACADEMY_CHECKS_DIR/verify.sh"
( i=0; while :; do i=$((i + 1)); echo "$i" > tick; sleep 0.1; done ) < /dev/null > /dev/null 2>&1 &
sleep 0.3
printf '%s\\n' '{"subtype":"success","is_error":false}'
`;

interface Lesson {
  root: string;
  taskCanary: string;
  verifyCanary: string;
}

/** A copy of the fixture course whose lesson's `checks/` holds the task (with a canary), verify and B's canary. */
async function hiddenLesson(): Promise<Lesson> {
  const root = await mkdtemp(join(tmpdir(), "wks-hidden-task-"));
  onCleanup(() => rm(root, { recursive: true, force: true }));
  await cp(FIXTURE_COURSE_ROOT, root, { recursive: true });
  const checks = join(root, FIXTURE_LESSON_DIR, "checks");
  const taskCanary = `T39-TASK-CANARY-${randomBytes(8).toString("hex")}`;
  const verifyCanary = `t39-b-canary-${randomBytes(8).toString("hex")}`;
  await mkdir(join(checks, "hidden-change"));
  await writeFile(join(checks, "hidden-change", "task.md"), `Add a line. ${taskCanary}\n`);
  await writeFile(join(checks, "verify.sh"), VERIFY_SCRIPT);
  await writeFile(join(checks, "b-canary.txt"), `${verifyCanary}\n`);
  return { root, taskCanary, verifyCanary };
}

/** The agent exec's tar: the task file, as the route's `checksOnly` would give it, and the fake agent beside it. */
async function agentTar(lesson: Lesson, agentScript: string): Promise<Buffer> {
  const file = (rel: string, content: string): ChecksItem => ({
    rel,
    kind: "file",
    mode: 0o644,
    content: Buffer.from(content),
  });
  return buildChecksTar(
    [
      { rel: "hidden-change", kind: "directory", mode: 0o755, content: null },
      file("hidden-change/task.md", `Add a line. ${lesson.taskCanary}\n`),
      file(FAKE_AGENT, agentScript),
    ],
    new Date(),
  );
}

interface Stack {
  runner: CheckRunner;
  manager: WorkspaceManager;
}

async function buildStack(lesson: Lesson, agentScript: string): Promise<Stack> {
  const firstTar = await agentTar(lesson, agentScript);
  const readReal = checksTarReader(lesson.root);
  const runtime = new DockerRuntime({
    engine: new DockerEngine(),
    instance,
    courseRoot: lesson.root,
    limits: TEST_LIMITS,
    agentApiKey: FAKE_KEY,
  });
  const mutex = new KeyedMutex();
  const log: ServiceLog = { info: () => undefined, warn: () => undefined };
  const manager = new WorkspaceManager({
    runtime,
    readCourse: (courseId) => readCourseById(lesson.root, courseId),
    instance,
    imageOverride: TEST_IMAGE,
    tracker: new IdleTracker({ stopMinutes: 30, warningMinutes: 5, now: Date.now }),
    mutex,
    log,
    now: Date.now,
  });
  const runner = new CheckRunner({
    startCheck: (spec) => runtime.startCheck(spec),
    mutex,
    lockKey: (key) => manager.lockKey(key),
    touch: (key) => manager.touchFromCheck(key),
    // The agent exec's read (`only` set) gets the test tar; the verify exec's goes to the real reader.
    readChecksTar: async (lessonDir, check, only, except) =>
      only === null ? readReal(lessonDir, check, only, except) : firstTar,
    instance,
    trust: manager,
  });
  onCleanup(() => runner.stopAll());
  return { runner, manager };
}

async function startWorkspace(stack: Stack, key: WorkspaceKey): Promise<string> {
  const view = valueOrFail(await withCap(stack.manager.ensure(key), PUT_CAP_MS), "PUT");
  const containerId = view.workspace.containerId;
  if (containerId === null) return expect.unreachable("PUT gave no container");
  return containerId;
}

const CHECK: HiddenTaskCheck = {
  id: "hidden-change",
  task: TASK,
  verify: "checks/verify.sh",
  timeoutSec: 120,
  budgetUsd: 1,
};

function runHidden(
  stack: Stack,
  key: WorkspaceKey,
): { end: Promise<CheckEndLine>; done: Promise<void> } {
  let markEnd = (_line: CheckEndLine): void => undefined;
  const end = new Promise<CheckEndLine>((resolve) => {
    markEnd = resolve;
  });
  const sink = {
    write: (line: CheckLine): void => {
      if (line.t === "end") markEnd(line);
    },
    end: (): void => undefined,
    onClose: (): void => undefined,
  };
  const log: CheckRunLog = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const target = hiddenTaskTarget(FIXTURE_LESSON_DIR, key, CHECK, {
    model: "claude-sonnet-5-5",
    agentApiKey: FAKE_KEY,
    cli: ["/bin/sh", `${SLOT_SCRATCH}/checks/${FAKE_AGENT}`],
    verifyArgv: ["/bin/sh"],
    resultFilter: ["cat"],
  });
  return { end, done: stack.runner.run(target, sink, log) };
}

/** The end line's object, from an `exit` end line, with its verify output. */
function verifyOutput(line: CheckEndLine): { agent: string; exitCode: number; lines: string[] } {
  if (line.end !== "exit") return expect.unreachable(`the run ended ${line.end}, not exit`);
  const envelope = envelopeSchema.parse(JSON.parse(line.stdout));
  if (envelope.verify === null) return expect.unreachable(`verify did not run: ${envelope.agent}`);
  return {
    agent: envelope.agent,
    exitCode: envelope.verify.exitCode,
    lines: envelope.verify.stdout.split("\n"),
  };
}

async function isFile(containerId: string, path: string): Promise<boolean> {
  return (
    (await dockerResult(["exec", "-u", "1000:1000", containerId, "test", "-e", path])).exitCode ===
    0
  );
}

function keyFor(userId: string): WorkspaceKey {
  return { userId, courseId: COURSE_ID, lessonId: LESSON_ID };
}

describe("a hidden-task run on the real daemon (#39)", () => {
  it(
    "I-h1: the agent works in a writable copy and verify runs there without the key or the task",
    async () => {
      const lesson = await hiddenLesson();
      const stack = await buildStack(lesson, RECORDING_AGENT);
      const key = keyFor("t39-h1");
      const containerId = await startWorkspace(stack, key);

      const run = runHidden(stack, key);
      let rounds = 0;
      while (!(await isFile(containerId, WAITING_FILE)) && rounds < WAITING_ROUNDS) {
        await sleep(WAITING_POLL_MS);
        rounds += 1;
      }
      const duringAgent = await uidProcesses(containerId, 2000);
      await dockerResult(["exec", "-u", "1000:1000", containerId, "touch", RELEASE_FILE]);
      const end = valueOrFail(await withCap(run.end, RUN_CAP_MS), "end line");
      valueOrFail(await withCap(run.done, RUN_CAP_MS), "run");
      const isChangeInLearnerTree = await isFile(
        containerId,
        "/workspace/home/work/agent-change.txt",
      );

      expect(rounds, "the agent reached its wait").toBeLessThan(WAITING_ROUNDS);
      expect(duringAgent.some((entry) => entry.args.includes(FAKE_AGENT))).toBe(true);
      expect(duringAgent.filter((entry) => entry.args.includes(lesson.taskCanary))).toEqual([]);
      const verify = verifyOutput(end);
      expect(verify.agent).toBe("finished");
      expect(verify.exitCode).toBe(0);
      expect(verify.lines).toEqual(
        expect.arrayContaining([
          `agent-cwd=${COPY}`,
          "agent-cwd-writable=writable",
          "agent-prompt=equal",
          "agent-b-canary=absent",
          `cwd=${COPY}`,
          "agent-change=present",
          `b-canary=${lesson.verifyCanary}`,
          "task-file=absent",
          "task-canary=absent",
          "key=absent",
          "keyed-processes=0",
        ]),
      );
      expect(isChangeInLearnerTree).toBe(false);
      const endText = JSON.stringify(end);
      expect(endText).not.toContain(lesson.taskCanary);
      expect(endText).not.toContain(AGENT_MARK);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "I-h2: an agent that tampers with checks and leaves a process does not reach verify",
    async () => {
      const lesson = await hiddenLesson();
      const stack = await buildStack(lesson, TAMPERING_AGENT);
      const key = keyFor("t39-h2");
      await startWorkspace(stack, key);

      const run = runHidden(stack, key);
      const end = valueOrFail(await withCap(run.end, RUN_CAP_MS), "end line");
      valueOrFail(await withCap(run.done, RUN_CAP_MS), "run");

      const verify = verifyOutput(end);
      expect(verify.agent).toBe("finished");
      expect(verify.lines).toEqual(
        expect.arrayContaining([
          `b-canary=${lesson.verifyCanary}`,
          "tick=unchanged",
          "others=none",
        ]),
      );
      expect(verify.lines).not.toContain("forged-verify");
    },
    TEST_TIMEOUT_MS,
  );
});
