import { describe, expect, it } from "vitest";
import { CourseLessons } from "../../src/course/lessons.js";
import { DockerUnavailableError } from "../../src/errors.js";
import { type WorkspaceKey, workspaceId } from "../../src/identity.js";
import { IdleTracker } from "../../src/idle.js";
import { KeyedMutex } from "../../src/lock.js";
import {
  fanOutStopHooks,
  type ServiceLog,
  type StopHooks,
  WorkspaceManager,
} from "../../src/manager.js";
import { FakeRuntime } from "../support/fake-runtime.js";

const INSTANCE = "local";
const IDLE_STOP_MS = 30 * 60_000;
const T0 = Date.parse("2026-11-03T10:00:00Z");
const KEY: WorkspaceKey = { userId: "user-1", courseId: "course-a", lessonId: "with-workspace" };
const ID = workspaceId(INSTANCE, KEY);

const COURSE = new CourseLessons([
  {
    courseId: "course-a",
    lessonId: "with-workspace",
    lessonDir: "course-a/01-basics/01-with-workspace",
    workspace: { image: "academy-workspace:dev", starter: "starter" },
    commandChecks: [],
    rubricChecks: [],
    hiddenTaskChecks: [],
  },
]);

type HookMethod = keyof StopHooks;

interface Setup {
  manager: WorkspaceManager;
  runtime: FakeRuntime;
  clock: { now: number };
  events: string[];
  logged: string[];
  throwsIn: Record<"a" | "b", Set<HookMethod>>;
}

async function setup(): Promise<Setup> {
  const clock = { now: T0 };
  const now = (): number => clock.now;
  const runtime = new FakeRuntime(INSTANCE);
  const events: string[] = [];
  const logged: string[] = [];
  const log: ServiceLog = {
    info: (message) => logged.push(message),
    warn: (message) => logged.push(message),
  };
  const throwsIn: Setup["throwsIn"] = { a: new Set(), b: new Set() };
  const recording = (name: "a" | "b"): StopHooks => {
    const record = (method: HookMethod, id: string): void => {
      if (throwsIn[name].has(method)) throw new Error(`hook ${name} broke`);
      events.push(`${name}:${method}:${id}`);
    };
    return {
      onStopping: (id) => record("onStopping", id),
      onStopRejected: (id) => record("onStopRejected", id),
    };
  };
  const hooks = [recording("a"), recording("b")];
  const manager = new WorkspaceManager({
    runtime,
    readCourse: async () => COURSE,
    instance: INSTANCE,
    imageOverride: null,
    tracker: new IdleTracker({ stopMinutes: 30, warningMinutes: 5, now }),
    mutex: new KeyedMutex(),
    log,
    now,
    stopHooks: fanOutStopHooks(() => hooks, log),
  });
  await manager.ensure(KEY);
  const stop = runtime.stop.bind(runtime);
  runtime.stop = async (key) => {
    events.push("runtime");
    return stop(key);
  };
  const remove = runtime.remove.bind(runtime);
  runtime.remove = async (key) => {
    events.push("runtime");
    return remove(key);
  };
  return { manager, runtime, clock, events, logged, throwsIn };
}

describe("the stop hook fan-out", () => {
  it.each([
    ["stop", (current: Setup) => current.manager.stop(KEY).then(() => undefined)],
    ["remove", (current: Setup) => current.manager.remove(KEY)],
    [
      "idle stop",
      (current: Setup) => {
        current.clock.now += IDLE_STOP_MS;
        return current.manager.sweepIdle();
      },
    ],
  ])("a %s tells every hook, in order, before the runtime call", async (_name, stop) => {
    const current = await setup();

    await stop(current);

    expect(current.events).toEqual([`a:onStopping:${ID}`, `b:onStopping:${ID}`, "runtime"]);
  });

  it("a hook that throws is logged and neither skips the next hook nor rejects the stop", async () => {
    const current = await setup();
    current.throwsIn.a.add("onStopping");

    const outcome = await current.manager.stop(KEY).then(
      () => "resolved",
      (error: unknown) => error,
    );

    expect(current.events).toEqual([`b:onStopping:${ID}`, "runtime"]);
    expect(outcome).toBe("resolved");
    expect(current.logged).toEqual([`stop hook failed: onStopping: ${ID}: hook 0: Error`]);
  });

  it("a stop that rejects tells every hook onStopRejected, even when one throws, and rejects with the runtime's error", async () => {
    const current = await setup();
    current.throwsIn.a.add("onStopRejected");
    current.runtime.stop = async () => {
      throw new DockerUnavailableError("stop container", "ECONNREFUSED");
    };

    const rejected = expect(current.manager.stop(KEY)).rejects.toBeInstanceOf(
      DockerUnavailableError,
    );
    await rejected;

    expect(current.events).toContain(`b:onStopRejected:${ID}`);
  });
});
