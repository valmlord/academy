import type { Lesson } from "@academy/lesson-schema/schema";
import { vi } from "vitest";
import { lookupCheckTarget } from "@/lib/check-run/reads";
import { type CheckRunListener, CheckRunRegistry } from "@/lib/check-run/registry";
import { type CheckStreamDeps, serveCheckStream } from "@/lib/check-run/stream";
import type { CourseLookup } from "@/lib/course/courses";
import type { AttemptView } from "@/lib/progress/check-state";
import { commandCheck, lessonWith } from "@/test/progress-facts";
import { COURSE_ID } from "./progress-seed";

// Drives serveCheckStream as the route does, without the Next runtime, and reads its frames.

// Like check-run-helpers.ts: a bound, not a measurement.
const WAIT_LIMIT_MS = 5_000;

export const LESSON: Lesson = {
  ...lessonWith([commandCheck("a"), commandCheck("b")]),
  status: "ready",
};
export const OTHER_LESSON: Lesson = { ...LESSON, id: "other-lesson" };

/** The listed course as getCourseById returns it: one ready module holding LESSON only. */
export async function courseById(courseId: unknown): Promise<CourseLookup> {
  if (courseId !== COURSE_ID) return { kind: "not-found" };
  return {
    kind: "course",
    tree: {
      id: COURSE_ID,
      title: "Course",
      description: "A course.",
      dir: COURSE_ID,
      modules: [
        {
          dir: "00-module",
          number: "00",
          module: {
            id: "module",
            title: "Module",
            summary: "S.",
            outcomes: [],
            status: "ready",
            lessons: ["01-lesson"],
          },
          lessons: [{ dir: "00-module/01-lesson", number: "01", lesson: LESSON }],
        },
      ],
    },
  };
}

export const lookupTarget: CheckStreamDeps["lookupTarget"] = (userId, courseId, lessonId) =>
  lookupCheckTarget(courseById, userId, courseId, lessonId);

/** Counts live subscriptions: one drops only when its own unsubscribe runs, not when the entry closes. */
export class CountingRegistry extends CheckRunRegistry {
  live = 0;

  override subscribe(attemptId: string, listener: CheckRunListener): (() => void) | null {
    const unsubscribe = super.subscribe(attemptId, listener);
    if (unsubscribe === null) return null;
    this.live += 1;
    let isCounted = true;
    return () => {
      if (isCounted) this.live -= 1;
      isCounted = false;
      unsubscribe();
    };
  }
}

/**
 * Spies on setInterval and clearInterval until `vi.restoreAllMocks()`. Counts the intervals set with
 * `delayMs` since the call, and those of them no clearInterval received.
 */
export function watchIntervals(delayMs: number): { set(): number; uncleared(): number } {
  const setSpy = vi.spyOn(globalThis, "setInterval");
  const clearSpy = vi.spyOn(globalThis, "clearInterval");
  const handles = (): unknown[] =>
    setSpy.mock.calls.flatMap((call, index) =>
      call[1] === delayMs ? [setSpy.mock.results[index]?.value] : [],
    );
  return {
    set: () => handles().length,
    uncleared: () => {
      const cleared = new Set<unknown>(clearSpy.mock.calls.map((call) => call[0]));
      return handles().filter((handle) => !cleared.has(handle)).length;
    },
  };
}

type ReadAttempt = CheckStreamDeps["readAttempt"];

export function countingRead(real: ReadAttempt): { read: ReadAttempt; calls: () => number } {
  let calls = 0;
  const read: ReadAttempt = (target) => {
    calls += 1;
    return real(target);
  };
  return { read, calls: () => calls };
}

/** Call `callNumber` waits for `open` before it reads; every other call reads at once. */
export function gatedRead(
  real: ReadAttempt,
  callNumber: number,
): { read: ReadAttempt; open(): void } {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  let calls = 0;
  const read: ReadAttempt = async (target) => {
    calls += 1;
    if (calls === callNumber) await opened;
    return real(target);
  };
  return { read, open: () => open() };
}

/** Rejects call `callNumber` with `error`. */
export function failingRead(real: ReadAttempt, callNumber: number, error: Error): ReadAttempt {
  let calls = 0;
  return (target) => {
    calls += 1;
    return calls === callNumber ? Promise.reject(error) : real(target);
  };
}

function withinLimit<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what}: none within ${WAIT_LIMIT_MS} ms`)),
      WAIT_LIMIT_MS,
    );
  });
  return Promise.race([work, timedOut]).finally(() => clearTimeout(timer));
}

interface EventData {
  type: string;
  checkId?: string;
  [field: string]: unknown;
}

export interface SseEvent {
  id: number;
  /** The frame's lines, so a test can see that the data stayed on one line. */
  lines: string[];
  data: EventData;
}

function isEventData(value: unknown): value is EventData {
  return (
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
  );
}

/** `queued a`, `result b`, `end`: an event as the tests compare sequences. */
export function named(event: SseEvent): string {
  return event.data.checkId === undefined
    ? event.data.type
    : `${event.data.type} ${event.data.checkId}`;
}

export class FrameReader {
  private buffer = "";
  private readonly decoder = new TextDecoder();

  constructor(private readonly reader: ReadableStreamDefaultReader<Uint8Array>) {}

  /** The next frame's text without its blank line, or null when the body closed. */
  async nextRawFrame(): Promise<string | null> {
    for (;;) {
      const boundary = this.buffer.indexOf("\n\n");
      if (boundary >= 0) {
        const frame = this.buffer.slice(0, boundary);
        this.buffer = this.buffer.slice(boundary + 2);
        return frame;
      }
      const chunk = await withinLimit(this.reader.read(), "next frame");
      if (chunk.done) return null;
      this.buffer += this.decoder.decode(chunk.value, { stream: true });
    }
  }

  /** The next event frame; comment and retry frames are skipped. Null when the body closed. */
  async nextEvent(): Promise<SseEvent | null> {
    for (;;) {
      const frame = await this.nextRawFrame();
      if (frame === null) return null;
      const lines = frame.split("\n");
      const data = lines.filter((line) => line.startsWith("data: ")).map((line) => line.slice(6));
      const id = lines.find((line) => line.startsWith("id: "));
      if (data.length === 0 || id === undefined) continue;
      const parsed: unknown = JSON.parse(data.join("\n"));
      if (!isEventData(parsed)) throw new Error(`event ${id} has no type`);
      return { id: Number(id.slice(4)), lines, data: parsed };
    }
  }

  /** Fails when the body closes or stays quiet first, naming the events it read until then. */
  async nextEvents(count: number): Promise<SseEvent[]> {
    const events: SseEvent[] = [];
    while (events.length < count) {
      const read = `${events.length} of ${count} events [${events.map(named).join(", ")}]`;
      let event: SseEvent | null;
      try {
        event = await this.nextEvent();
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`after ${read}: ${reason}`, { cause: error });
      }
      if (event === null) throw new Error(`body closed after ${read}`);
      events.push(event);
    }
    return events;
  }

  /** Every event left until the body closes; fails when it stays open past the limit. */
  async untilClosed(): Promise<SseEvent[]> {
    const events: SseEvent[] = [];
    for (let event = await this.nextEvent(); event !== null; event = await this.nextEvent()) {
      events.push(event);
    }
    return events;
  }

  cancel(): Promise<void> {
    return this.reader.cancel();
  }
}

export interface OpenedStream {
  response: Response;
  /** Null unless the answer is 200. */
  frames: FrameReader | null;
  /** The request's signal, so a test can count the abort listeners left on it. */
  signal: AbortSignal;
  abort(): void;
}

// Every 200 stream a test opened, cancelled after the test, so a red assertion leaves no keepalive
// running into the next test's dropped database.
const opened: FrameReader[] = [];

export async function cancelOpenedStreams(): Promise<void> {
  for (const frames of opened.splice(0)) await frames.cancel();
}

export async function openStream(
  deps: CheckStreamDeps,
  attemptId: string,
  options: { lessonId?: string; controller?: AbortController } = {},
): Promise<OpenedStream> {
  const controller = options.controller ?? new AbortController();
  const response = await serveCheckStream(
    {
      courseId: COURSE_ID,
      lessonId: options.lessonId ?? LESSON.id,
      attemptId,
      signal: controller.signal,
    },
    deps,
  );
  let frames: FrameReader | null = null;
  if (response.status === 200 && response.body !== null) {
    frames = new FrameReader(response.body.getReader());
    opened.push(frames);
  }
  return { response, frames, signal: controller.signal, abort: () => controller.abort() };
}

/** The view's result of a check as the stream sends it: dates as ISO strings. */
export function wireResult(view: AttemptView | null, checkId: string): unknown {
  const result = view?.checks.find((check) => check.checkId === checkId)?.result;
  return JSON.parse(JSON.stringify(result ?? null));
}
