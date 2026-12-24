import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  readLessonCheckState,
  startLessonCheck,
} from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import {
  LessonLayoutContext,
  type LessonLayoutContextValue,
} from "@/components/lesson/lesson-layout-context";
import type { CheckBarOptions } from "@/lib/check-bar/machine";
import { fetchCheckStreamOpener } from "@/lib/check-bar/protocol";
import type { CheckStateResult } from "@/lib/check-run/reads";
import { runChecksLabel } from "@/lib/copy";
import type { CheckStateView } from "@/lib/progress/check-state";
import {
  FakeStream,
  finishedState,
  idleState,
  runningState,
  stateResult,
  T1,
} from "@/test/check-bar-machine";
import { CheckBar } from "./check-bar";

// BD (#416): the binder over the real panel and machine. The server action module and the stream
// opener factory are replaced, so each test sees which course and lesson every call is bound to.

/** A stream the mocked opener opened, with the ids the opener was built for. */
interface BoundStream {
  courseId: string;
  lessonId: string;
  stream: FakeStream;
}

const built = vi.hoisted((): CheckBarOptions[] => []);
const streams = vi.hoisted((): BoundStream[] => []);
const refresh = vi.hoisted(() => vi.fn<() => void>());

// useRouter throws outside an app router; the bar only refreshes it.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

vi.mock("@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions", () => ({
  readLessonCheckState: vi.fn(),
  startLessonCheck: vi.fn(),
}));

vi.mock("@/lib/check-bar/protocol", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/check-bar/protocol")>()),
  fetchCheckStreamOpener: vi.fn(),
}));

vi.mock("@/lib/check-bar/machine", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/check-bar/machine")>();
  return {
    ...real,
    CheckBarMachine: vi.fn(function (options: CheckBarOptions) {
      built.push(options);
      return new real.CheckBarMachine(options);
    }),
  };
});

const layout: LessonLayoutContextValue = {
  activePane: "lesson",
  showPane: () => undefined,
  environmentAttention: null,
  setEnvironmentAttention: () => undefined,
  checkEnvironment: "running",
  setCheckEnvironment: () => undefined,
  openCheckResults: null,
  setOpenCheckResults: () => undefined,
  checkView: null,
  setCheckView: () => undefined,
  attachCheckRun: () => undefined,
  setAttachCheckRun: () => undefined,
  retryCheckStateRead: () => undefined,
  setRetryCheckStateRead: () => undefined,
};

function bar(initial: CheckStateResult, readId: string = crypto.randomUUID()): ReactElement {
  return (
    <LessonLayoutContext value={layout}>
      <CheckBar
        courseId="c1"
        lessonId="l1"
        initial={initial}
        readId={readId}
        gapMs={150}
        reconnectAttempts={5}
        quizHref={null}
      />
    </LessonLayoutContext>
  );
}

beforeEach(() => {
  built.length = 0;
  streams.length = 0;
  refresh.mockReset();
  vi.mocked(readLessonCheckState).mockReset();
  vi.mocked(readLessonCheckState).mockReturnValue(new Promise(() => undefined));
  vi.mocked(startLessonCheck).mockReset();
  vi.mocked(startLessonCheck).mockReturnValue(new Promise(() => undefined));
  vi.mocked(fetchCheckStreamOpener).mockReset();
  vi.mocked(fetchCheckStreamOpener).mockImplementation(
    (_fetch, courseId, lessonId) => (attemptId, handlers) => {
      const stream = new FakeStream(attemptId, handlers);
      streams.push({ courseId, lessonId, stream });
      return stream;
    },
  );
});

describe("CheckBar", () => {
  it("BD1 starts the check of its own course and lesson on a press", () => {
    render(bar(stateResult(idleState())));

    fireEvent.click(screen.getByRole("button", { name: runChecksLabel }));

    expect(startLessonCheck).toHaveBeenCalledTimes(1);
    expect(startLessonCheck).toHaveBeenCalledWith("c1", "l1");
  });

  it("BD2 follows a run on the lesson's stream and reads the lesson's state at its end", () => {
    render(bar(stateResult(runningState("a1"))));

    expect(fetchCheckStreamOpener).toHaveBeenCalledWith(fetch, "c1", "l1");
    expect(streams.map(({ courseId, lessonId }) => [courseId, lessonId])).toEqual([["c1", "l1"]]);
    const { stream } = streams[0] ?? {};
    act(() => stream?.open());
    act(() => stream?.event({ type: "end", status: "passed", finishedAt: T1 }));

    expect(readLessonCheckState).toHaveBeenCalledTimes(1);
    expect(readLessonCheckState).toHaveBeenCalledWith("c1", "l1");
  });

  it("BD3 keeps its one machine and stream when the page renders it again", () => {
    const view = render(bar(stateResult(runningState("a1"))));

    view.rerender(bar(stateResult(runningState("a1"))));

    expect(built).toHaveLength(1);
    expect(streams).toHaveLength(1);
    expect(streams[0]?.stream.closeCalls).toBe(0);
  });

  it("BD4 reads the lesson's state again when it mounts with a read id it mounted before", () => {
    render(bar(stateResult(idleState()), "read-bd4")).unmount();

    render(bar(stateResult(idleState()), "read-bd4"));

    expect(readLessonCheckState).toHaveBeenCalledTimes(1);
    expect(readLessonCheckState).toHaveBeenCalledWith("c1", "l1");
  });

  it("BD5 refreshes the router once when a followed run of its lesson ends with a lesson outcome", async () => {
    // One included check that did not pass: summary 7, a lesson outcome.
    const ended: CheckStateView = {
      ...finishedState("a1"),
      latestFinishedAttempt: {
        attemptId: "a1",
        finishedAt: T1,
        includedCheckIds: ["c1"],
        errorCheckCount: 0,
      },
    };
    vi.mocked(readLessonCheckState).mockResolvedValue(stateResult(ended));
    render(bar(stateResult(runningState("a1"))));
    const { stream } = streams[0] ?? {};
    act(() => stream?.open());

    await act(async () => stream?.event({ type: "end", status: "failed", finishedAt: T1 }));

    expect(readLessonCheckState).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
