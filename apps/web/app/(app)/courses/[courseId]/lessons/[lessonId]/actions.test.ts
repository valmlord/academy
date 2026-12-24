// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { consoleCheckRunLog, getCheckRunRegistry } from "@/lib/check-run/process-registry";
import type { CheckRun, StartCheckRunDeps } from "@/lib/check-run/start";
import { getMaintenanceMarkers } from "@/lib/workspace/maintenance";
import { type CourseFixture, createCourseFixture, FIXTURE_COURSE_ID } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import { lessonWith } from "@/test/progress-facts";
import {
  openTerminal,
  resetEnvironment,
  restartEnvironment,
  startEnvironment,
  startLessonCheck,
} from "./actions";

// W1: the wiring of the guard, the decideMaintenance dep in actions.ts: it must pass the app database
// and the process markers.
// W-start: the check start's wiring: the app database, the production start deps, the check run
// client, the transcript capture client and the driver; W-start-log: its line log.
// W-gate: the terminal's practice gate, the readPracticeLocked dep: the app database and the
// target.
// W-deletion: the readDeletionStarted dep of the environment and of the check start: the app
// database and the session user.

const mocked = vi.hoisted(() => ({
  appDb: { name: "the app database" },
  port: { name: "the check run client" },
  capturePort: { name: "the transcript capture client" },
  decideMaintenance: vi.fn(async (_db: unknown, _markers: unknown, _key: unknown) => ({
    kind: "check-running",
    runningAttemptId: "attempt-1",
  })),
  // FAKE_RUN is read at call time, after the module body declared it.
  startCheckRun: vi.fn(async (_db: unknown, _target: unknown, _deps: StartCheckRunDeps) => ({
    kind: "started",
    run: FAKE_RUN,
  })),
  launchCheckRun: vi.fn(
    (_db: unknown, run: CheckRun, _deps: unknown, _port: unknown, _capturePort: unknown) => ({
      attemptId: run.attemptId,
      abort() {},
      done: Promise.resolve({ kind: "finished" }),
      captured: Promise.resolve(),
    }),
  ),
  readPracticeLocked: vi.fn(async (_db: unknown, _target: unknown) => true),
  isAccountDeletionStarted: vi.fn(async (_db: unknown, _userId: string) => false),
  getSession: vi.fn(async () => ({
    user: { id: "user_a", email: "learner@example.com", name: "Learner" },
    session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
  })),
}));

vi.mock("@/lib/auth", () => ({ getDb: () => mocked.appDb }));
vi.mock("@/lib/session", () => ({ getSession: mocked.getSession }));
// The real client modules start with `import "server-only"`, which throws outside Next's bundler.
vi.mock("@/lib/workspace/check-run-client", () => ({ workspaceCheckRunPort: mocked.port }));
vi.mock("@/lib/workspace/transcript-client", () => ({
  workspaceTranscriptCapturePort: mocked.capturePort,
}));
vi.mock("@/lib/check-run/start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/check-run/start")>()),
  startCheckRun: mocked.startCheckRun,
}));
vi.mock("@/lib/progress/check-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/progress/check-state")>()),
  readPracticeLocked: mocked.readPracticeLocked,
}));
vi.mock("@/lib/account/deletion-record", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/account/deletion-record")>()),
  isAccountDeletionStarted: mocked.isAccountDeletionStarted,
}));
vi.mock("@/lib/check-run/driver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/check-run/driver")>()),
  launchCheckRun: mocked.launchCheckRun,
}));
vi.mock(
  "@/lib/course/server",
  async () => (await import("@/test/course-server-fake")).courseServerFake,
);
vi.mock("@/lib/workspace/client", async () => ({
  workspaceClient: (await import("@/test/workspace-fakes")).fakeWorkspaceClient({}),
}));
vi.mock("@/lib/terminal/mint", () => ({ mintForSession: () => ({ ticket: "t", renewInMs: 1 }) }));
vi.mock("@/lib/workspace/maintenance", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace/maintenance")>()),
  decideMaintenance: mocked.decideMaintenance,
}));

const FAKE_RUN: CheckRun = {
  attemptId: "attempt-2",
  userId: "user_a",
  courseId: FIXTURE_COURSE_ID,
  lesson: lessonWith([]),
  includedChecks: [],
  startedAt: new Date(0),
  previousStartedAt: null,
};

let fixture: CourseFixture;

beforeAll(() => {
  fixture = createCourseFixture();
  useCourseRoot(fixture.root);
});

afterAll(() => {
  fixture.remove();
});

describe("lesson environment actions", () => {
  it.each([
    { name: "restartEnvironment", action: restartEnvironment },
    { name: "resetEnvironment", action: resetEnvironment },
  ])(
    "W1 $name guards the lesson with the process markers over the app database",
    async ({ action }) => {
      mocked.decideMaintenance.mockClear();

      const result = await action(FIXTURE_COURSE_ID, "second-lesson");

      expect(result).toEqual({ kind: "check-running", runningAttemptId: "attempt-1" });
      expect(mocked.decideMaintenance).toHaveBeenCalledTimes(1);
      const [db, markers, key] = mocked.decideMaintenance.mock.calls[0] ?? [];
      expect(db).toBe(mocked.appDb);
      expect(markers).toBe(getMaintenanceMarkers());
      expect(key).toEqual({
        userId: "user_a",
        courseId: FIXTURE_COURSE_ID,
        lessonId: "second-lesson",
      });
    },
  );
});

describe("account deletion read", () => {
  it("W-deletion the environment and check start read the deletion record over the app database for the session user", async () => {
    mocked.isAccountDeletionStarted.mockClear();
    mocked.isAccountDeletionStarted.mockResolvedValue(true);
    mocked.startCheckRun.mockClear();
    try {
      const started = await startEnvironment(FIXTURE_COURSE_ID, "second-lesson");
      const checked = await startLessonCheck(FIXTURE_COURSE_ID, "second-lesson");

      expect([started, checked]).toEqual([{ kind: "failed" }, { kind: "failed" }]);
      expect(mocked.isAccountDeletionStarted.mock.calls).toEqual([
        [mocked.appDb, "user_a"],
        [mocked.appDb, "user_a"],
      ]);
      expect(mocked.startCheckRun).not.toHaveBeenCalled();
    } finally {
      mocked.isAccountDeletionStarted.mockResolvedValue(false);
    }
  });
});

describe("lesson terminal action", () => {
  it("W-gate openTerminal answers practice-locked from the gate read over the app database for the asked lesson", async () => {
    mocked.readPracticeLocked.mockClear();

    const result = openTerminal(FIXTURE_COURSE_ID, "second-lesson");

    await expect(result).resolves.toEqual({ kind: "practice-locked" });
    expect(mocked.readPracticeLocked).toHaveBeenCalledTimes(1);
    const [db, target] = mocked.readPracticeLocked.mock.calls[0] ?? [];
    expect(db).toBe(mocked.appDb);
    expect(target).toMatchObject({
      userId: "user_a",
      courseId: FIXTURE_COURSE_ID,
      lesson: { id: "second-lesson" },
    });
  });
});

describe("lesson check start action", () => {
  it("W-start startLessonCheck starts over the app database with the production deps and launches on the check run and transcript capture clients", async () => {
    mocked.startCheckRun.mockClear();
    mocked.launchCheckRun.mockClear();

    const result = await startLessonCheck(FIXTURE_COURSE_ID, "second-lesson");

    expect(result).toEqual({ kind: "started", attemptId: "attempt-2" });
    expect(mocked.startCheckRun).toHaveBeenCalledTimes(1);
    const [db, target, deps] = mocked.startCheckRun.mock.calls[0] ?? [];
    expect(db).toBe(mocked.appDb);
    expect(target).toMatchObject({
      userId: "user_a",
      courseId: FIXTURE_COURSE_ID,
      lesson: { id: "second-lesson" },
    });
    expect(deps?.registry).toBe(getCheckRunRegistry());
    expect(deps?.log).toBe(consoleCheckRunLog);
    expect(deps?.maintenance).toBe(getMaintenanceMarkers());
    expect(mocked.launchCheckRun).toHaveBeenCalledTimes(1);
    const [launchDb, run, launchDeps, port, capturePort] =
      mocked.launchCheckRun.mock.calls[0] ?? [];
    expect(launchDb).toBe(mocked.appDb);
    expect(run).toBe(FAKE_RUN);
    expect(launchDeps).toBe(deps);
    expect(port).toBe(mocked.port);
    expect(capturePort).toBe(mocked.capturePort);
  });

  it("W-start-log startLessonCheck logs a failed start through console.error", async () => {
    mocked.startCheckRun.mockClear();
    mocked.getSession.mockRejectedValueOnce(new Error("session read failed: session-secret-7Q2W"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await startLessonCheck(FIXTURE_COURSE_ID, "second-lesson");

      expect(result).toEqual({ kind: "failed" });
      expect(consoleError.mock.calls).toEqual([
        ["web: check start failed failure=other constraint=none"],
      ]);
      expect(mocked.startCheckRun).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });
});
