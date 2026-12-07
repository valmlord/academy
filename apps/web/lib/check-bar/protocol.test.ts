// @vitest-environment node
// Bodies are pull-based fakes; one tied to the request signal errors on abort as undici's does,
// so a body left open shows.
import { ATTEMPT_STATUSES, CHECK_RESULT_STATUSES } from "@academy/db";
import { describe, expect, it, vi } from "vitest";
import { encodeStreamEvent, STREAM_RETRY_MS, type StreamEvent } from "../check-run/stream";
import {
  ATTEMPT_END_STATUS_VALUES,
  CHECK_RESULT_STATUS_VALUES,
  type CheckStreamConnection,
  type CheckStreamEvent,
  type CheckStreamHandlers,
  fetchCheckStreamOpener,
  parseCheckStreamEvent,
  type StreamClose,
} from "./protocol";

type WireResult = Extract<StreamEvent, { type: "result" }>["result"];
type Entry =
  | { kind: "open" }
  | { kind: "event"; event: CheckStreamEvent }
  | { kind: "close"; close: StreamClose };
type BodyEnd = "close" | "error" | "open";

interface BodyRecord {
  cancels: number;
  isReleased: boolean;
}

interface FakeBodyOptions {
  end: BodyEnd;
  signal?: AbortSignal;
  cancel?: "resolve" | "reject";
}

interface RecordedRequest {
  url: string;
  init: RequestInit | undefined;
  signal: AbortSignal;
}

interface HandlerExtras {
  onOpen?: () => void;
  onEvent?: () => void;
  onClose?: () => void;
}

const encoder = new TextEncoder();
const EVENT_STREAM = { "content-type": "text/event-stream; charset=utf-8" };
const IDS = { courseId: "c1", lessonId: "l1", attemptId: "a1" };

const STARTED_AT = "2026-12-07T10:00:00.000Z";
const RESULT_FINISHED_AT = "2026-12-07T10:00:05.000Z";
const END_FINISHED_AT = "2026-12-07T10:00:06.000Z";

const wireQueued: StreamEvent = { type: "queued", checkId: "c1" };
const wireRunning: StreamEvent = { type: "running", checkId: "c1", startedAt: STARTED_AT };
const wireResult: WireResult = {
  attemptId: "a1",
  status: "failed",
  isCounted: true,
  isFormatError: false,
  isBudgetExhausted: false,
  details: "line 1\n<b>2</b>",
  rawError: null,
  costUsd: 0.25,
  finishedAt: RESULT_FINISHED_AT,
};
const wireResultEvent: StreamEvent = { type: "result", checkId: "c1", result: wireResult };
const wireEnd: StreamEvent = { type: "end", status: "passed", finishedAt: END_FINISHED_AT };

const queuedEvent: CheckStreamEvent = { type: "queued", checkId: "c1" };
const runningEvent: CheckStreamEvent = {
  type: "running",
  checkId: "c1",
  startedAt: new Date(STARTED_AT),
};
const resultEvent: CheckStreamEvent = {
  type: "result",
  checkId: "c1",
  result: { ...wireResult, finishedAt: new Date(RESULT_FINISHED_AT) },
};
const endEvent: CheckStreamEvent = {
  type: "end",
  status: "passed",
  finishedAt: new Date(END_FINISHED_AT),
};

function frame(seq: number, event: StreamEvent): string {
  return encodeStreamEvent(seq, event);
}

function resultEventWith(patch: Record<string, unknown>): string {
  return JSON.stringify({ type: "result", checkId: "c1", result: { ...wireResult, ...patch } });
}

function fakeBody(
  chunks: Array<string | Uint8Array>,
  options: FakeBodyOptions,
): { stream: ReadableStream<Uint8Array>; record: BodyRecord } {
  const record: BodyRecord = { cancels: 0, isReleased: false };
  const queue = [...chunks];
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const signal = options.signal;
        signal?.addEventListener("abort", () => {
          record.isReleased = true;
          controller.error(signal.reason);
        });
      },
      pull(controller) {
        const chunk = queue.shift();
        if (chunk !== undefined) {
          controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
          return;
        }
        if (options.end === "close") controller.close();
        if (options.end === "error") controller.error(new TypeError("terminated"));
      },
      cancel() {
        record.cancels += 1;
        record.isReleased = true;
        if (options.cancel === "reject") return Promise.reject(new Error("cancel failed"));
        return undefined;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, record };
}

function fakeFetch(respond: (signal: AbortSignal) => Response | Promise<Response>): {
  fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
  requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
    const signal = init?.signal;
    if (!(signal instanceof AbortSignal)) throw new Error("fetch called without a signal");
    requests.push({ url: String(input), init, signal });
    return respond(signal);
  });
  return { fetchFn, requests };
}

function streamResponse(body: ReadableStream<Uint8Array> | null): Response {
  return new Response(body, { status: 200, headers: EVENT_STREAM });
}

function tiedFetch(
  chunks: Array<string | Uint8Array>,
  end: BodyEnd,
): ReturnType<typeof fakeFetch> & { records: BodyRecord[] } {
  const records: BodyRecord[] = [];
  const fake = fakeFetch((signal) => {
    const { stream, record } = fakeBody(chunks, { end, signal });
    records.push(record);
    return streamResponse(stream);
  });
  return { ...fake, records };
}

function redirected(response: Response): Response {
  Object.defineProperty(response, "redirected", { value: true });
  return response;
}

function recorder(extras: HandlerExtras = {}): { log: Entry[]; handlers: CheckStreamHandlers } {
  const log: Entry[] = [];
  const handlers: CheckStreamHandlers = {
    onOpen: () => {
      log.push({ kind: "open" });
      extras.onOpen?.();
    },
    onEvent: (event) => {
      log.push({ kind: "event", event });
      extras.onEvent?.();
    },
    onClose: (close) => {
      log.push({ kind: "close", close });
      extras.onClose?.();
    },
  };
  return { log, handlers };
}

function openWith(
  fetchFn: typeof fetch,
  handlers: CheckStreamHandlers,
  ids: typeof IDS = IDS,
): CheckStreamConnection {
  return fetchCheckStreamOpener(fetchFn, ids.courseId, ids.lessonId)(ids.attemptId, handlers);
}

function settle(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

async function collectUnhandled(act: () => void): Promise<unknown[]> {
  const seen: unknown[] = [];
  const collect = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on("unhandledRejection", collect);
  try {
    act();
    await settle();
  } finally {
    process.off("unhandledRejection", collect);
  }
  return seen;
}

function thrower(): never {
  throw new Error("handler failed");
}

const opened: Entry = { kind: "open" };
const ended: Entry = { kind: "close", close: { kind: "ended" } };
const network: Entry = { kind: "close", close: { kind: "network" } };

function eventEntry(event: CheckStreamEvent): Entry {
  return { kind: "event", event };
}

function refusedEntry(status: number): Entry {
  return { kind: "close", close: { kind: "refused", status } };
}

describe("parseCheckStreamEvent", () => {
  it("U-proto-1e a result with an extra field parses without it", () => {
    const data = JSON.stringify({ ...wireResultEvent, result: { ...wireResult, extra: "x" } });

    const event = parseCheckStreamEvent(data);

    expect(event).toEqual(resultEvent);
  });

  it.each([
    { id: "U-proto-2a", case: "text that is not JSON", data: "not json" },
    { id: "U-proto-2b", case: "an array", data: "[]" },
    { id: "U-proto-2c", case: "an unknown type", data: JSON.stringify({ type: "other" }) },
    {
      id: "U-proto-2d",
      case: "a queued event without checkId",
      data: JSON.stringify({ type: "queued" }),
    },
    {
      id: "U-proto-2e",
      case: "a running event with an unparseable startedAt",
      data: JSON.stringify({ ...wireRunning, startedAt: "not a date" }),
    },
    {
      id: "U-proto-2f",
      case: 'a result with status "skipped"',
      data: resultEventWith({ status: "skipped" }),
    },
    {
      id: "U-proto-2g",
      case: 'a result with isCounted "yes"',
      data: resultEventWith({ isCounted: "yes" }),
    },
    {
      id: "U-proto-2h",
      case: 'a result with costUsd "0.1"',
      data: resultEventWith({ costUsd: "0.1" }),
    },
    {
      id: "U-proto-2i",
      case: 'an end with status "running"',
      data: JSON.stringify({ ...wireEnd, status: "running" }),
    },
    {
      id: "U-proto-2j",
      case: "an end with an unparseable finishedAt",
      data: JSON.stringify({ ...wireEnd, finishedAt: "not a date" }),
    },
    {
      id: "U-proto-2k",
      case: "a queued event with an empty checkId",
      data: JSON.stringify({ ...wireQueued, checkId: "" }),
    },
    {
      id: "U-proto-2l",
      case: "a running event with an empty checkId",
      data: JSON.stringify({ ...wireRunning, checkId: "" }),
    },
    {
      id: "U-proto-2m",
      case: "a result event with an empty checkId",
      data: JSON.stringify({ ...wireResultEvent, checkId: "" }),
    },
    {
      id: "U-proto-2n",
      case: "a result event whose result is null",
      data: JSON.stringify({ ...wireResultEvent, result: null }),
    },
    {
      id: "U-proto-2o",
      case: "a result with a numeric attemptId",
      data: resultEventWith({ attemptId: 1 }),
    },
    {
      id: "U-proto-2p",
      case: 'a result with isFormatError "no"',
      data: resultEventWith({ isFormatError: "no" }),
    },
    {
      id: "U-proto-2q",
      case: 'a result with isBudgetExhausted "no"',
      data: resultEventWith({ isBudgetExhausted: "no" }),
    },
    {
      id: "U-proto-2r",
      case: "a result with numeric details",
      data: resultEventWith({ details: 1 }),
    },
    {
      id: "U-proto-2s",
      case: "a result with a numeric rawError",
      data: resultEventWith({ rawError: 1 }),
    },
    {
      id: "U-proto-2t",
      case: "a result with an infinite costUsd",
      data: resultEventWith({}).replace('"costUsd":0.25', '"costUsd":1e999'),
    },
    {
      id: "U-proto-2u",
      case: "a result with an unparseable finishedAt",
      data: resultEventWith({ finishedAt: "not a date" }),
    },
  ])("$id parseCheckStreamEvent returns null for $case", ({ data }) => {
    const event = parseCheckStreamEvent(data);

    expect(event).toBeNull();
  });

  it("U-proto-3 the status sets equal @academy/db's", () => {
    expect([...CHECK_RESULT_STATUS_VALUES]).toEqual([...CHECK_RESULT_STATUSES]);
    expect([...ATTEMPT_END_STATUS_VALUES]).toEqual(
      ATTEMPT_STATUSES.filter((status) => status !== "running"),
    );
  });
});

describe("fetchCheckStreamOpener", () => {
  it.each([
    { id: "U-proto-1a", type: "queued", wire: wireQueued, expected: queuedEvent },
    { id: "U-proto-1b", type: "running", wire: wireRunning, expected: runningEvent },
    { id: "U-proto-1c", type: "result", wire: wireResultEvent, expected: resultEvent },
    { id: "U-proto-1d", type: "end", wire: wireEnd, expected: endEvent },
  ])(
    "$id a $type event written by the server after its retry frame reaches onEvent with Dates",
    async ({ wire, expected }) => {
      const { stream } = fakeBody([`retry: ${STREAM_RETRY_MS}\n\n`, frame(1, wire)], {
        end: "close",
      });
      const { fetchFn } = fakeFetch(() => streamResponse(stream));
      const { log, handlers } = recorder();

      openWith(fetchFn, handlers);
      await settle();

      expect(log).toEqual([opened, eventEntry(expected), ended]);
    },
  );

  it("U-proto-4 frames split across chunks arrive whole and in order, keepalive and retry deliver nothing, and the request goes to the attempt's path with each id encoded", async () => {
    const firstText = frame(1, { type: "queued", checkId: "c-\u00e9" });
    const first = encoder.encode(firstText);
    const second = frame(2, { type: "running", checkId: "c2", startedAt: STARTED_AT });
    const insideJson = firstText.indexOf("{") + 3;
    const insideLetter = first.indexOf(0xc3) + 1;
    const { stream } = fakeBody(
      [
        `retry: ${STREAM_RETRY_MS}\n\n`,
        ":\n\n",
        first.slice(0, insideJson),
        first.slice(insideJson, insideLetter),
        first.slice(insideLetter),
        second.slice(0, -1),
        second.slice(-1),
      ],
      { end: "close" },
    );
    const { fetchFn, requests } = fakeFetch(() => streamResponse(stream));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers, { courseId: "c 1", lessonId: "l/1", attemptId: "a?1" });
    await settle();

    expect(log).toEqual([
      opened,
      eventEntry({ type: "queued", checkId: "c-\u00e9" }),
      eventEntry({ type: "running", checkId: "c2", startedAt: new Date(STARTED_AT) }),
      ended,
    ]);
    expect(requests[0]?.url).toBe("/api/courses/c%201/lessons/l%2F1/attempts/a%3F1/events");
    expect(requests[0]?.init).toEqual({
      signal: expect.any(AbortSignal),
      cache: "no-store",
      headers: { Accept: "text/event-stream" },
    });
    expect(fetchFn.mock.contexts).toEqual([undefined]);
  });

  it.each([
    { id: "U-proto-5a", case: "data that is not JSON", invalid: "data: not json\n\n" },
    {
      id: "U-proto-5b",
      case: "a comment line holding an event",
      invalid: ': {"type":"queued","checkId":"c1"}\n\n',
    },
  ])("$id an invalid frame ($case) is skipped and the next one delivered", async ({ invalid }) => {
    const { stream } = fakeBody([invalid, frame(1, { type: "queued", checkId: "c2" })], {
      end: "close",
    });
    const { fetchFn } = fakeFetch(() => streamResponse(stream));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, eventEntry({ type: "queued", checkId: "c2" }), ended]);
  });

  it.each([
    { id: "U-proto-6a", status: 401 },
    { id: "U-proto-6b", status: 404 },
    { id: "U-proto-6c", status: 429 },
    { id: "U-proto-6d", status: 503 },
  ])(
    "$id a $status answer closes refused with that status, no open, body cancelled",
    async ({ status }) => {
      const { stream, record } = fakeBody([frame(1, wireQueued)], { end: "open" });
      const { fetchFn } = fakeFetch(() => new Response(stream, { status, headers: EVENT_STREAM }));
      const { log, handlers } = recorder();

      openWith(fetchFn, handlers);
      await settle();

      expect(log).toEqual([refusedEntry(status)]);
      expect(record.cancels).toBe(1);
    },
  );

  it("U-proto-6e a refused body whose cancel rejects leaves no unhandled rejection", async () => {
    const { stream, record } = fakeBody([], { end: "open", cancel: "reject" });
    const { fetchFn } = fakeFetch(() => new Response(stream, { status: 404 }));
    const { log, handlers } = recorder();

    const unhandled = await collectUnhandled(() => {
      openWith(fetchFn, handlers);
    });

    expect(log).toEqual([refusedEntry(404)]);
    expect(record.cancels).toBe(1);
    expect(unhandled).toEqual([]);
  });

  it("U-proto-7a a rejected fetch closes network once and aborts", async () => {
    const { fetchFn, requests } = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([network]);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it("U-proto-7b a body that errors after a frame closes network after open and aborts", async () => {
    const { stream } = fakeBody([frame(1, wireQueued)], { end: "error" });
    const { fetchFn, requests } = fakeFetch(() => streamResponse(stream));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, eventEntry(queuedEvent), network]);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it("U-proto-7c a body that ends closes ended after open, drops a partial frame, and does not abort", async () => {
    const { stream } = fakeBody(['data: {"type":"queued","checkId":"c1"}'], { end: "close" });
    const { fetchFn, requests } = fakeFetch(() => streamResponse(stream));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, ended]);
    expect(requests[0]?.signal.aborted).toBe(false);
  });

  it("U-proto-7d a 200 event stream with no body closes ended after open", async () => {
    const { fetchFn } = fakeFetch(() => streamResponse(null));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, ended]);
  });

  it("U-proto-8a close() aborts the request and no handler runs after it", async () => {
    const { fetchFn, requests } = tiedFetch([frame(1, wireQueued)], "open");
    const { log, handlers } = recorder();

    const connection = openWith(fetchFn, handlers);
    await settle();
    connection.close();
    await settle();

    expect(log).toEqual([opened, eventEntry(queuedEvent)]);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it("U-proto-8b a close from inside onEvent stops the rest of the chunk", async () => {
    const chunk = frame(1, wireQueued) + frame(2, { type: "queued", checkId: "c2" });
    const { fetchFn, requests } = tiedFetch([chunk], "open");
    let connection: CheckStreamConnection | undefined;
    const { log, handlers } = recorder({ onEvent: () => connection?.close() });

    connection = openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, eventEntry(queuedEvent)]);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it("U-proto-8c close() before the fetch resolves calls no handler", async () => {
    let resolveResponse: (response: Response) => void = () => undefined;
    const deferred = new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });
    const { fetchFn, requests } = fakeFetch(() => deferred);
    const { log, handlers } = recorder();

    const connection = openWith(fetchFn, handlers);
    connection.close();
    resolveResponse(streamResponse(fakeBody([frame(1, wireQueued)], { end: "close" }).stream));
    await settle();

    expect(log).toEqual([]);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it("U-proto-8d a close from inside onOpen reads nothing", async () => {
    const { fetchFn, requests } = tiedFetch([frame(1, wireQueued)], "close");
    let connection: CheckStreamConnection | undefined;
    const { log, handlers } = recorder({ onOpen: () => connection?.close() });

    connection = openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened]);
    expect(requests[0]?.signal.aborted).toBe(true);
  });

  it("U-proto-9a a redirected sign-in page closes refused 401 and cancels the body", async () => {
    const { stream, record } = fakeBody(["<html></html>"], { end: "open" });
    const page = new Response(stream, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    const { fetchFn } = fakeFetch(() => redirected(page));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([refusedEntry(401)]);
    expect(record.cancels).toBe(1);
  });

  it("U-proto-9b a 200 that is not an event stream closes refused 200 and cancels the body", async () => {
    const { stream, record } = fakeBody(["<html></html>"], { end: "open" });
    const page = new Response(stream, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    const { fetchFn } = fakeFetch(() => page);
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([refusedEntry(200)]);
    expect(record.cancels).toBe(1);
  });

  it("U-proto-10a onEvent throwing aborts, releases the body and closes network once", async () => {
    const chunk = frame(1, wireQueued) + frame(2, { type: "queued", checkId: "c2" });
    const { fetchFn, requests, records } = tiedFetch([chunk], "open");
    const { log, handlers } = recorder({ onEvent: thrower });

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, eventEntry(queuedEvent), network]);
    expect(requests[0]?.signal.aborted).toBe(true);
    expect(records[0]?.isReleased).toBe(true);
  });

  it("U-proto-10b onOpen throwing aborts, releases the body and closes network once", async () => {
    const { fetchFn, requests, records } = tiedFetch([frame(1, wireQueued)], "open");
    const { log, handlers } = recorder({ onOpen: thrower });

    openWith(fetchFn, handlers);
    await settle();

    expect(log).toEqual([opened, network]);
    expect(requests[0]?.signal.aborted).toBe(true);
    expect(records[0]?.isReleased).toBe(true);
  });

  it("U-proto-10c a throwing onClose for the end is not followed by a second close", async () => {
    const { stream } = fakeBody([], { end: "close" });
    const { fetchFn } = fakeFetch(() => streamResponse(stream));
    const { log, handlers } = recorder({ onClose: thrower });

    const unhandled = await collectUnhandled(() => {
      openWith(fetchFn, handlers);
    });

    expect(log).toEqual([opened, ended]);
    expect(unhandled).toEqual([]);
  });

  it("U-proto-10d a throwing onClose for a network close leaves no unhandled rejection", async () => {
    const { fetchFn } = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    const { log, handlers } = recorder({ onClose: thrower });

    const unhandled = await collectUnhandled(() => {
      openWith(fetchFn, handlers);
    });

    expect(log).toEqual([network]);
    expect(unhandled).toEqual([]);
  });

  it("U-proto-11a an attemptId the path builder rejects closes network once, one microtask after the open call", async () => {
    const { fetchFn } = fakeFetch(() => streamResponse(null));
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers, { ...IDS, attemptId: "\uD800" });
    expect(log).toEqual([]);
    await Promise.resolve();
    expect(log).toEqual([network]);
    await settle();

    expect(log).toEqual([network]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("U-proto-11b a fetchFn that throws synchronously closes network once, one microtask after the open call", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => {
      throw new TypeError("sync");
    });
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers);
    expect(log).toEqual([]);
    await Promise.resolve();
    expect(log).toEqual([network]);
    await settle();

    expect(log).toEqual([network]);
  });

  it("U-proto-11c close() right after an open that failed synchronously calls no handler", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => {
      throw new TypeError("sync");
    });
    const { log, handlers } = recorder();

    openWith(fetchFn, handlers).close();
    await Promise.resolve();
    expect(log).toEqual([]);
    await settle();

    expect(log).toEqual([]);
  });
});
