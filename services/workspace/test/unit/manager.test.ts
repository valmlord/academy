import { describe, expect, it } from "vitest";
import { CourseLessons } from "../../src/course/lessons.js";
import {
  DockerUnavailableError,
  LessonHasNoWorkspaceError,
  LessonNotFoundError,
  WorkspaceNotFoundError,
  WorkspaceNotRunningError,
} from "../../src/errors.js";
import { type WorkspaceKey, workspaceId } from "../../src/identity.js";
import { IdleTracker } from "../../src/idle.js";
import { KeyedMutex } from "../../src/lock.js";
import { type ServiceLog, type StopHooks, WorkspaceManager } from "../../src/manager.js";
import type { ContainerStart, WorkspaceInfo } from "../../src/runtime.js";
import type { StartTrust } from "../../src/start-records.js";
import { FakeRuntime, settledOneTurnAfterAbort } from "../support/fake-runtime.js";

// U-manager (design 12.1): the manager's rules against the in-memory runtime (T3).

const INSTANCE = "local";
const MINUTE = 60_000;
const T0 = Date.parse("2026-11-03T10:00:00Z");
const LESSON_IMAGE = "academy-workspace:dev";
const KEY: WorkspaceKey = { userId: "user-1", courseId: "course-a", lessonId: "with-workspace" };
const THEORY_KEY: WorkspaceKey = { ...KEY, lessonId: "theory-only" };
const OTHER_USER_KEY: WorkspaceKey = { ...KEY, userId: "user-2" };
const ID = workspaceId(INSTANCE, KEY);

const COURSE = new CourseLessons([
  {
    courseId: "course-a",
    lessonId: "with-workspace",
    lessonDir: "course-a/01-basics/01-with-workspace",
    workspace: { image: LESSON_IMAGE, starter: "starter" },
    commandChecks: [],
    rubricChecks: [],
    hiddenTaskChecks: [],
  },
  {
    courseId: "course-a",
    lessonId: "theory-only",
    lessonDir: "course-a/01-basics/02-theory-only",
    workspace: null,
    commandChecks: [],
    rubricChecks: [],
    hiddenTaskChecks: [],
  },
]);

interface Setup {
  manager: WorkspaceManager;
  runtime: FakeRuntime;
  clock: { now: number };
  courseReads: { count: number; courseIds: string[] };
  mutex: KeyedMutex;
  /** Every line in order, both levels. */
  logged: string[];
  info: string[];
  warn: string[];
}

function setup(
  options: {
    imageOverride?: string | null;
    courseThrows?: boolean;
    courseGate?: Promise<void>;
    /** The root lists no course of the key. */
    courseUnlisted?: boolean;
    stopHooks?: StopHooks;
  } = {},
): Setup {
  const clock = { now: T0 };
  const now = (): number => clock.now;
  const runtime = new FakeRuntime(INSTANCE);
  const courseReads: Setup["courseReads"] = { count: 0, courseIds: [] };
  const mutex = new KeyedMutex();
  const logged: string[] = [];
  const info: string[] = [];
  const warn: string[] = [];
  const log: ServiceLog = {
    info: (message) => {
      logged.push(message);
      info.push(message);
    },
    warn: (message) => {
      logged.push(message);
      warn.push(message);
    },
  };
  const manager = new WorkspaceManager({
    runtime,
    readCourse: async (courseId) => {
      courseReads.count += 1;
      courseReads.courseIds.push(courseId);
      if (options.courseGate !== undefined) await options.courseGate;
      if (options.courseThrows === true) throw new Error("the course must not be read here");
      return options.courseUnlisted === true ? null : COURSE;
    },
    instance: INSTANCE,
    imageOverride: options.imageOverride ?? null,
    tracker: new IdleTracker({ stopMinutes: 30, warningMinutes: 5, now }),
    mutex,
    log,
    now,
    stopHooks: options.stopHooks,
  });
  return { manager, runtime, clock, courseReads, mutex, logged, info, warn };
}

describe("WorkspaceManager.ensure and get", () => {
  it("resolves the lesson and passes its image and starter to the runtime", async () => {
    const { manager, runtime } = setup();

    const result = await manager.ensure(KEY);

    expect(runtime.specs).toEqual([
      {
        key: KEY,
        image: LESSON_IMAGE,
        starter: { lessonDir: "course-a/01-basics/01-with-workspace", relPath: "starter" },
      },
    ]);
    expect([result.outcome, result.workspace.state]).toEqual(["created", "running"]);
  });

  it("passes the image override instead of the lesson's image", async () => {
    const { manager, runtime } = setup({ imageOverride: "node:22.23.4-alpine" });

    await manager.ensure(KEY);

    expect(runtime.specs[0]?.image).toBe("node:22.23.4-alpine");
  });

  it("refuses a lesson without a workspace before any runtime call", async () => {
    const { manager, runtime } = setup();

    const failure = await manager.ensure(THEORY_KEY).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LessonHasNoWorkspaceError);
    expect(runtime.calls).toEqual([]);
  });

  it("refuses a lesson the course does not have", async () => {
    const { manager, runtime } = setup();

    const failure = await manager
      .ensure({ ...KEY, lessonId: "no-such-lesson" })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LessonNotFoundError);
    expect(runtime.calls).toEqual([]);
  });

  it("reads only the key's course", async () => {
    const { manager, courseReads } = setup();

    await manager.ensure(KEY);

    expect(courseReads.courseIds).toEqual(["course-a"]);
  });

  it("L1: logs one info line with the workspace id and the reason when the runtime re-created the container", async () => {
    const { manager, runtime, logged } = setup();
    runtime.recreateNext = "image";

    await manager.ensure(KEY);

    expect(logged).toEqual([`workspace re-created: ${ID} (image)`]);
  });

  it("L2: logs nothing for an ensure that did not re-create", async () => {
    const { manager, logged } = setup();

    await manager.ensure(KEY);

    expect(logged).toEqual([]);
  });

  it("answers lesson-not-found when the root lists no such course, before any runtime call", async () => {
    const { manager, runtime } = setup({ courseUnlisted: true });

    const failure = await manager.ensure(KEY).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LessonNotFoundError);
    expect(runtime.calls).toEqual([]);
  });

  it("touches the idle tracker, so the view carries the stop and warning times", async () => {
    const { manager } = setup();

    const result = await manager.ensure(KEY);

    expect(result.workspace.idle).toEqual({
      stopAt: T0 + 30 * MINUTE,
      warningAt: T0 + 25 * MINUTE,
    });
  });

  it("gets a running workspace with its idle window, and refuses one that does not exist", async () => {
    const { manager } = setup();
    const missing = await manager.get(KEY).catch((error: unknown) => error);
    await manager.ensure(KEY);

    const view = await manager.get(KEY);

    expect(missing).toBeInstanceOf(WorkspaceNotFoundError);
    expect([view.id, view.state, view.idle?.stopAt]).toEqual([ID, "running", T0 + 30 * MINUTE]);
  });
});

describe("WorkspaceManager.stop, remove and activity", () => {
  it("stops a running workspace and forgets its idle entry", async () => {
    const { manager } = setup();
    await manager.ensure(KEY);

    const view = await manager.stop(KEY);
    const activity = (() => {
      try {
        manager.activity(KEY);
        return null;
      } catch (error: unknown) {
        return error;
      }
    })();

    expect([view.state, view.idle]).toEqual(["stopped", null]);
    expect(activity).toBeInstanceOf(WorkspaceNotRunningError);
  });

  it("removes a workspace and forgets its idle entry", async () => {
    const { manager, runtime } = setup();
    await manager.ensure(KEY);

    await manager.remove(KEY);

    expect(runtime.calls).toContain(`remove ${ID}`);
    expect(() => manager.activity(KEY)).toThrow(WorkspaceNotRunningError);
  });

  it("refuses activity on an untracked workspace without asking the runtime", () => {
    const { manager, runtime } = setup();

    expect(() => manager.activity(KEY)).toThrow(WorkspaceNotRunningError);
    expect(runtime.calls).toEqual([]);
  });

  it("moves the idle window on activity", async () => {
    const { manager, clock } = setup();
    await manager.ensure(KEY);
    clock.now = T0 + 10 * MINUTE;

    manager.activity(KEY);

    expect((await manager.get(KEY)).idle?.stopAt).toBe(T0 + 40 * MINUTE);
  });

  it("a check touch moves the window of a tracked workspace and ignores an untracked one", async () => {
    const { manager, clock } = setup();
    manager.touchFromCheck(KEY);
    const untracked = (() => {
      try {
        manager.activity(KEY);
        return null;
      } catch (error: unknown) {
        return error;
      }
    })();
    await manager.ensure(KEY);
    clock.now = T0 + 10 * MINUTE;

    manager.touchFromCheck(KEY);

    expect(untracked).toBeInstanceOf(WorkspaceNotRunningError);
    expect((await manager.get(KEY)).idle?.stopAt).toBe(T0 + 40 * MINUTE);
  });

  it("runs a delete that arrives after an ensure only once that ensure is done, however slow the course read", async () => {
    let releaseCourse = (): void => {};
    const courseGate = new Promise<void>((resolve) => {
      releaseCourse = resolve;
    });
    const { manager, runtime } = setup({ courseGate });

    const ensured = manager.ensure(KEY);
    const removed = manager.remove(KEY);
    releaseCourse();
    await Promise.all([ensured, removed]);

    expect(runtime.calls).toEqual([`ensureRunning ${ID}`, `remove ${ID}`]);
  });

  it("never reads the course for get, stop and delete", async () => {
    const { manager, runtime, courseReads } = setup({ courseThrows: true });
    runtime.seed({
      id: ID,
      key: KEY,
      state: "running",
      containerId: "c1",
      image: LESSON_IMAGE,
      exit: null,
    });

    await manager.get(KEY);
    await manager.stop(KEY);
    await manager.remove(KEY);

    expect(courseReads.count).toBe(0);
  });
});

function seeded(state: WorkspaceInfo["state"]): WorkspaceInfo {
  return { id: ID, key: KEY, state, containerId: "c1", image: LESSON_IMAGE, exit: null };
}

describe("WorkspaceManager start records", () => {
  it.each([
    { outcome: "created", seed: null },
    { outcome: "started", seed: "stopped" },
  ] as const)(
    "U-mgr1: an ensure that started the container records its start as trusted, $outcome",
    async ({ outcome, seed }) => {
      const { manager, runtime } = setup();
      if (seed !== null) runtime.seed(seeded(seed));

      const result = await manager.ensure(KEY);
      const start = runtime.currentStart(KEY)?.start ?? null;

      expect(result.outcome).toBe(outcome);
      expect(start === null ? null : manager.judgeStart(KEY, start)).toBe("trusted");
    },
  );

  it("U-mgr2: an ensure that found it running leaves the record as it was", async () => {
    const { manager, runtime } = setup();
    runtime.seed(seeded("running"));

    const result = await manager.ensure(KEY);
    const start = runtime.currentStart(KEY)?.start ?? null;

    expect(result.outcome).toBe("running");
    expect(start === null ? null : manager.judgeStart(KEY, start)).toBe("unrecorded");
  });

  it("U-mgr3: DELETE W drops the record", async () => {
    const { manager, runtime } = setup();
    await manager.ensure(KEY);
    const start = runtime.currentStart(KEY)?.start ?? null;

    await manager.remove(KEY);

    expect(start === null ? null : manager.judgeStart(KEY, start)).toBe("unrecorded");
  });
});

/** One real macrotask: every await of the manager over the in-memory runtime is an in-process promise. */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Records each hook call as `<hook> <id>`. */
function recordingHooks(calls: string[]): StopHooks {
  return {
    onStopping: (id) => calls.push(`onStopping ${id}`),
    onStopRejected: (id) => calls.push(`onStopRejected ${id}`),
  };
}

describe("WorkspaceManager slot-trust stops", () => {
  it("U-mgr-inhold: stopUntrustedInHold settles inside a task that holds the key lock, with the hooks, the runtime stop and forget, and a stopped line", async () => {
    const hooks: string[] = [];
    const { manager, runtime, mutex, logged } = setup({ stopHooks: recordingHooks(hooks) });
    await manager.ensure(KEY);
    const callsBefore = runtime.calls.length;
    let isSettled = false;

    const held = mutex.run(manager.lockKey(KEY), async () => {
      await manager.stopUntrustedInHold(KEY, "start-unrecorded");
      isSettled = true;
    });
    for (let round = 0; round < 10 && !isSettled; round += 1) await flush();

    expect(isSettled, "settled inside the hold").toBe(true);
    expect(hooks).toEqual([`onStopping ${ID}`]);
    expect(runtime.calls.slice(callsBefore)).toEqual([`stop ${ID}`]);
    expect(() => manager.activity(KEY)).toThrow(WorkspaceNotRunningError);
    expect(logged).toEqual([`slot-trust stop: ${ID} (start-unrecorded): stopped`]);
    await held;
  });
});

interface StillRow {
  row: string;
  arrange: (built: Setup, judged: ContainerStart) => Promise<void>;
  calls: string[];
  judged: StartTrust | null;
  hooks: string[] | null;
  log: string;
}

const UNAVAILABLE = new DockerUnavailableError("inspect container", "ECONNREFUSED");

const STILL_ROWS: StillRow[] = [
  {
    row: "1 the record was replaced by a later ensure",
    arrange: async ({ manager }) => {
      await manager.stop(KEY);
      await manager.ensure(KEY);
    },
    calls: [],
    judged: null,
    hooks: null,
    log: "skipped: start-changed",
  },
  {
    row: "2 the container is stopped",
    arrange: async ({ runtime }) => {
      await runtime.stop(KEY);
    },
    calls: [`inspectStart ${ID}`],
    judged: null,
    hooks: null,
    log: "skipped: not-running",
  },
  {
    row: "3 restarted outside",
    arrange: async ({ runtime }) => {
      runtime.restartOutside(KEY);
    },
    calls: [`inspectStart ${ID}`],
    judged: null,
    hooks: null,
    log: "skipped: start-changed",
  },
  {
    row: "4 marked, then inspectStart rejects",
    arrange: async ({ manager, runtime }, judged) => {
      manager.markUntrusted(KEY, judged);
      runtime.inspectStartFailures.push(UNAVAILABLE);
    },
    calls: [`inspectStart ${ID}`],
    judged: "untrusted",
    hooks: null,
    log: "failed: DockerUnavailableError",
  },
  {
    row: "5 marked, then the stop rejects",
    arrange: async ({ manager, runtime }, judged) => {
      manager.markUntrusted(KEY, judged);
      runtime.stopFailures.push(UNAVAILABLE);
    },
    calls: [`inspectStart ${ID}`, `stop ${ID}`],
    judged: "untrusted",
    hooks: null,
    log: "failed: DockerUnavailableError",
  },
  {
    row: "6 still the judged start and running",
    arrange: async () => {},
    calls: [`inspectStart ${ID}`, `stop ${ID}`],
    judged: null,
    hooks: [`onStopping ${ID}`],
    log: "stopped",
  },
  {
    row: "7 the container is gone",
    arrange: async ({ runtime }) => {
      await runtime.remove(KEY);
    },
    calls: [`inspectStart ${ID}`],
    judged: null,
    hooks: null,
    log: "skipped: not-running",
  },
];

describe("WorkspaceManager.stopIfStill", () => {
  it.each(STILL_ROWS)(
    "U-mgr-still: stopIfStill stops only the judged start of a running container, row $row",
    async ({ arrange, calls, judged, hooks, log }) => {
      const hookCalls: string[] = [];
      const built = setup({ stopHooks: recordingHooks(hookCalls) });
      await built.manager.ensure(KEY);
      const start = built.runtime.currentStart(KEY)?.start ?? null;
      if (start === null) throw new Error("the ensure made no start");
      await arrange(built, start);
      const callsBefore = built.runtime.calls.length;
      hookCalls.length = 0;

      await built.manager.stopIfStill(KEY, start, "cleanup");

      expect(built.runtime.calls.slice(callsBefore)).toEqual(calls);
      if (judged !== null) expect(built.manager.judgeStart(KEY, start)).toBe(judged);
      if (hooks !== null) expect(hookCalls).toEqual(hooks);
      expect(built.logged.at(-1)).toBe(`slot-trust stop: ${ID} (cleanup): ${log}`);
    },
  );
});

describe("WorkspaceManager.sweepIdle", () => {
  it("stops a workspace whose idle time is up and forgets it", async () => {
    const { manager, runtime, clock } = setup();
    await manager.ensure(KEY);
    clock.now = T0 + 30 * MINUTE;

    await manager.sweepIdle();

    expect(runtime.calls).toContain(`stop ${ID}`);
    expect((await manager.get(KEY)).state).toBe("stopped");
    expect(() => manager.activity(KEY)).toThrow(WorkspaceNotRunningError);
  });

  it("skips a workspace touched while the sweep waited for its lock", async () => {
    const { manager, runtime, clock, mutex } = setup();
    await manager.ensure(KEY);
    clock.now = T0 + 30 * MINUTE;
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = mutex.run(manager.lockKey(KEY), () => gate);

    const sweep = manager.sweepIdle();
    manager.activity(KEY);
    release();
    await held;
    await sweep;

    expect(runtime.calls).not.toContain(`stop ${ID}`);
    expect((await manager.get(KEY)).state).toBe("running");
  });

  it("keeps the entry for a retry when Docker is unavailable, and logs the failure", async () => {
    const { manager, runtime, clock, logged } = setup();
    await manager.ensure(KEY);
    clock.now = T0 + 30 * MINUTE;
    runtime.stop = async () => {
      throw new DockerUnavailableError("stop container", "ECONNREFUSED");
    };

    await manager.sweepIdle();

    expect(logged).toEqual([`idle stop failed: ${ID}: DockerUnavailableError`]);
    expect(() => manager.activity(KEY)).not.toThrow();
  });

  it.each([
    [
      "a class with an empty name",
      () => new (Object.defineProperty(class extends Error {}, "name", { value: "" }))("x"),
    ],
    [
      "an Error whose constructor getter throws",
      () =>
        Object.defineProperty(new Error("x"), "constructor", {
          get: () => {
            throw new Error("canary");
          },
        }),
    ],
  ])("logs a hostile stop failure as Error and forgets the entry (%s)", async (_case, hostile) => {
    const { manager, runtime, clock, logged } = setup();
    await manager.ensure(KEY);
    clock.now = T0 + 30 * MINUTE;
    runtime.stop = async () => {
      throw hostile();
    };

    await expect(manager.sweepIdle()).resolves.toBeUndefined();

    expect(logged).toEqual([`idle stop failed: ${ID}: Error`]);
    expect(() => manager.activity(KEY)).toThrow(WorkspaceNotRunningError);
  });
});

describe("WorkspaceManager.sweepIdle after its signal aborted (#481)", () => {
  it("U-idle-abort-1: an abort during a stop ends the sweep naming that workspace and keeps both entries", async () => {
    const { manager, runtime, clock, mutex, info, warn } = setup();
    await manager.ensure(KEY);
    await manager.ensure(OTHER_USER_KEY);
    clock.now = T0 + 30 * MINUTE;
    runtime.holdCalls.add("stop");
    const controller = new AbortController();

    const isSettled = await settledOneTurnAfterAbort(
      runtime,
      controller,
      manager.sweepIdle(controller.signal),
    );

    expect(isSettled).toBe(true);
    expect(runtime.calls.filter((call) => call.startsWith("stop "))).toEqual([`stop ${ID}`]);
    expect(mutex.size).toBe(0);
    expect(warn).toEqual([]);
    expect(info).toEqual([`idle sweep: aborted at stop for ${ID}`]);
    expect(() => manager.activity(KEY)).not.toThrow();
    expect(() => manager.activity(OTHER_USER_KEY)).not.toThrow();
  });

  it("U-idle-abort-2: an abort while the sweep waits for a workspace's lock ends it without a stop once the lock is free", async () => {
    const { manager, runtime, clock, mutex, info, warn } = setup();
    await manager.ensure(KEY);
    clock.now = T0 + 30 * MINUTE;
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = mutex.run(manager.lockKey(KEY), () => gate);
    const controller = new AbortController();

    const sweep = manager.sweepIdle(controller.signal);
    controller.abort();
    release();
    await held;
    await sweep;

    expect(runtime.calls).not.toContain(`stop ${ID}`);
    expect(mutex.size).toBe(0);
    expect(warn).toEqual([]);
    expect(info).toEqual([`idle sweep: aborted at lock for ${ID}`]);
    expect(() => manager.activity(KEY)).not.toThrow();
  });
});
