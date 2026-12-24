import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLessonCheckState } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import { idleState, stateResult } from "@/test/check-bar-machine";
import { commandCheck, hiddenTaskCheck, lessonWith } from "@/test/progress-facts";
import { CheckBar } from "./check-bar";
import { CheckBarSlot, readFirstCheckState } from "./check-bar-slot";

// SL (#416, #445): the server side of the check bar, called as the page calls it; the server action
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

describe("readFirstCheckState", () => {
  it("SL1 reads nothing on a lesson without a counted check", async () => {
    const lesson = lessonWith([hiddenTaskCheck("task", 2)]);

    const first = await readFirstCheckState({ lesson, courseId: "c1", lessonId: "l1" });

    expect(first).toBeNull();
    expect(readLessonCheckState).not.toHaveBeenCalled();
  });

  it("SL2 reads the state of its own course and lesson", async () => {
    const lesson = lessonWith([commandCheck("tests")]);

    const first = await readFirstCheckState({ lesson, courseId: "c1", lessonId: "l1" });

    expect(first).toEqual(stateResult(idleState()));
    expect(readLessonCheckState).toHaveBeenCalledTimes(1);
    expect(readLessonCheckState).toHaveBeenCalledWith("c1", "l1");
  });
});

describe("CheckBarSlot", () => {
  it("SL3 passes the page's read, the quiz address and both settings to the bar around its children and reads nothing itself", () => {
    vi.stubEnv("CHECK_STATUS_TEXT_GAP_MS", "300");
    vi.stubEnv("CHECK_STREAM_RECONNECT_ATTEMPTS", "7");
    const initial = stateResult(idleState());

    const slot = CheckBarSlot({
      courseId: "c1",
      lessonId: "l1",
      initial,
      quizHref: "/quiz",
      children: "the workspace",
    });

    expect(slot).toEqual(
      <CheckBar
        courseId="c1"
        lessonId="l1"
        initial={initial}
        readId={expect.any(String)}
        gapMs={300}
        reconnectAttempts={7}
        quizHref="/quiz"
      >
        the workspace
      </CheckBar>,
    );
    expect(readLessonCheckState).not.toHaveBeenCalled();
  });

  it("SL4 gives every render of the page its own read id", () => {
    const initial = stateResult(idleState());

    const props = { courseId: "c1", lessonId: "l1", initial, quizHref: "/quiz", children: null };

    const first = CheckBarSlot(props);
    const second = CheckBarSlot(props);

    expect(first).not.toEqual(second);
  });
});
