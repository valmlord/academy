import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLessonCheckState } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import { idleState, stateResult } from "@/test/check-bar-machine";
import { commandCheck, lessonWith, quizCheck } from "@/test/progress-facts";
import { CheckBar } from "./check-bar";
import { CheckBarSlot } from "./check-bar-slot";

// SL (#416): the server side of the check bar, called as the page renders it; the server action
// module is replaced, since its real module builds the database and service clients.

// The marker throws outside Next's bundler (lib/workspace/client.test.ts mocks it the same way).
vi.mock("server-only", () => ({}));
vi.mock("@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions", () => ({
  readLessonCheckState: vi.fn(),
  startLessonCheck: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(readLessonCheckState).mockReset();
  vi.mocked(readLessonCheckState).mockResolvedValue(stateResult(idleState()));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("CheckBarSlot", () => {
  it("SL1 renders no check bar and reads nothing on a lesson without a counted check", async () => {
    const lesson = lessonWith([quizCheck("quiz")]);

    const slot = await CheckBarSlot({ lesson, courseId: "c1", lessonId: "l1" });

    expect(slot).toBeNull();
    expect(readLessonCheckState).not.toHaveBeenCalled();
  });

  it("SL2 passes this request's check-state read and both settings to the bar", async () => {
    vi.stubEnv("CHECK_STATUS_TEXT_GAP_MS", "300");
    vi.stubEnv("CHECK_STREAM_RECONNECT_ATTEMPTS", "7");
    const lesson = lessonWith([commandCheck("tests")]);

    const slot = await CheckBarSlot({ lesson, courseId: "c1", lessonId: "l1" });

    expect(readLessonCheckState).toHaveBeenCalledWith("c1", "l1");
    expect(slot).toEqual(
      <CheckBar
        courseId="c1"
        lessonId="l1"
        initial={stateResult(idleState())}
        readId={expect.any(String)}
        gapMs={300}
        reconnectAttempts={7}
      />,
    );
  });

  it("SL3 gives every request's read its own id", async () => {
    const lesson = lessonWith([commandCheck("tests")]);

    const first = await CheckBarSlot({ lesson, courseId: "c1", lessonId: "l1" });
    const second = await CheckBarSlot({ lesson, courseId: "c1", lessonId: "l1" });

    expect(first).not.toEqual(second);
  });
});
