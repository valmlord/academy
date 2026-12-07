// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getMaintenanceMarkers } from "@/lib/workspace/maintenance";
import { type CourseFixture, createCourseFixture, FIXTURE_COURSE_ID } from "@/test/course-fixture";
import { useCourseRoot } from "@/test/course-server-fake";
import { resetEnvironment, restartEnvironment } from "./actions";

// W1: the wiring of the guard, the decideMaintenance dep in actions.ts: it must pass the app database
// and the process markers.

const mocked = vi.hoisted(() => ({
  appDb: { name: "the app database" },
  decideMaintenance: vi.fn(async (_db: unknown, _markers: unknown, _key: unknown) => ({
    kind: "check-running",
    runningAttemptId: "attempt-1",
  })),
}));

vi.mock("@/lib/auth", () => ({ getDb: () => mocked.appDb }));
vi.mock("@/lib/session", () => ({
  getSession: async () => ({
    user: { id: "user_a", email: "learner@example.com" },
    session: { expiresAt: new Date("2030-01-01T00:00:00Z") },
  }),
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
