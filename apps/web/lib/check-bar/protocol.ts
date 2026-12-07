import type { AttemptStatus, CheckResultStatus } from "@academy/db";
import type { ResultView } from "../progress/check-state";

// The browser's side of the check stream route: its path, its events validated, and a fetch reader
// of its server-sent events. Imports types only, so the client bundle carries no server code.

/**
 * Throws URIError for an id holding a lone surrogate (encodeURIComponent); the opener reports that
 * as a network close.
 */
export function checkStreamPath(courseId: string, lessonId: string, attemptId: string): string {
  const course = encodeURIComponent(courseId);
  const lesson = encodeURIComponent(lessonId);
  const attempt = encodeURIComponent(attemptId);
  return `/api/courses/${course}/lessons/${lesson}/attempts/${attempt}/events`;
}

// The values of `@academy/db`'s sets, written out because its entry loads drizzle;
// protocol.test.ts keeps them equal.
export const CHECK_RESULT_STATUS_VALUES = [
  "passed",
  "failed",
  "timeout",
  "error",
] as const satisfies readonly CheckResultStatus[];
export const ATTEMPT_END_STATUS_VALUES = [
  "passed",
  "failed",
  "error",
] as const satisfies readonly Exclude<AttemptStatus, "running">[];

export type CheckStreamEvent =
  | { type: "queued"; checkId: string }
  | { type: "running"; checkId: string; startedAt: Date }
  | { type: "result"; checkId: string; result: ResultView }
  | { type: "end"; status: Exclude<AttemptStatus, "running">; finishedAt: Date };

export type StreamClose =
  | { kind: "ended" }
  | { kind: "network" }
  | { kind: "refused"; status: number };

export interface CheckStreamHandlers {
  onOpen(): void;
  onEvent(event: CheckStreamEvent): void;
  onClose(close: StreamClose): void;
}

export interface CheckStreamConnection {
  close(): void;
}

export type OpenCheckStream = (
  attemptId: string,
  handlers: CheckStreamHandlers,
) => CheckStreamConnection;

function isRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkIdOf(record: object): string | null {
  if (!("checkId" in record)) return null;
  if (typeof record.checkId !== "string" || record.checkId === "") return null;
  return record.checkId;
}

function dateOf(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isCostOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function resultOf(value: unknown): ResultView | null {
  if (!isRecord(value)) return null;
  if (!("attemptId" in value) || typeof value.attemptId !== "string") return null;
  if (!("status" in value)) return null;
  const wireStatus = value.status;
  const status = CHECK_RESULT_STATUS_VALUES.find((candidate) => candidate === wireStatus);
  if (status === undefined) return null;
  if (!("isCounted" in value) || typeof value.isCounted !== "boolean") return null;
  if (!("isFormatError" in value) || typeof value.isFormatError !== "boolean") return null;
  if (!("isBudgetExhausted" in value) || typeof value.isBudgetExhausted !== "boolean") return null;
  if (!("details" in value) || !isTextOrNull(value.details)) return null;
  if (!("rawError" in value) || !isTextOrNull(value.rawError)) return null;
  if (!("costUsd" in value) || !isCostOrNull(value.costUsd)) return null;
  if (!("finishedAt" in value)) return null;
  const finishedAt = dateOf(value.finishedAt);
  if (finishedAt === null) return null;
  // Copied field by field, so a field the server adds never reaches the caller unchecked.
  return {
    attemptId: value.attemptId,
    status,
    isCounted: value.isCounted,
    isFormatError: value.isFormatError,
    isBudgetExhausted: value.isBudgetExhausted,
    details: value.details,
    rawError: value.rawError,
    costUsd: value.costUsd,
    finishedAt,
  };
}

export function parseCheckStreamEvent(data: string): CheckStreamEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(value) || !("type" in value)) return null;
  if (value.type === "queued") {
    const checkId = checkIdOf(value);
    return checkId === null ? null : { type: "queued", checkId };
  }
  if (value.type === "running") {
    const checkId = checkIdOf(value);
    const startedAt = "startedAt" in value ? dateOf(value.startedAt) : null;
    if (checkId === null || startedAt === null) return null;
    return { type: "running", checkId, startedAt };
  }
  if (value.type === "result") {
    const checkId = checkIdOf(value);
    const result = "result" in value ? resultOf(value.result) : null;
    if (checkId === null || result === null) return null;
    return { type: "result", checkId, result };
  }
  if (value.type === "end") {
    const wireStatus = "status" in value ? value.status : undefined;
    const status = ATTEMPT_END_STATUS_VALUES.find((candidate) => candidate === wireStatus);
    const finishedAt = "finishedAt" in value ? dateOf(value.finishedAt) : null;
    if (status === undefined || finishedAt === null) return null;
    return { type: "end", status, finishedAt };
  }
  return null;
}

const EVENT_STREAM_TYPE = "text/event-stream";
const STREAM_STATUS = 200;
// proxy.ts redirects a request without a session cookie to /sign-in, and fetch follows it to the
// sign-in page; that is the same lost session as the route's own 401.
const SESSION_LOST_STATUS = 401;
const FRAME_END = "\n\n";
const DATA_FIELD = "data:";

function frameData(frame: string): string | null {
  const payloads: string[] = [];
  for (const line of frame.split("\n")) {
    if (!line.startsWith(DATA_FIELD)) continue;
    const payload = line.slice(DATA_FIELD.length);
    payloads.push(payload.startsWith(" ") ? payload.slice(1) : payload);
  }
  return payloads.length === 0 ? null : payloads.join("\n");
}

function refusalOf(response: Response): StreamClose | null {
  if (response.redirected) return { kind: "refused", status: SESSION_LOST_STATUS };
  if (response.status !== STREAM_STATUS) return { kind: "refused", status: response.status };
  const contentType = response.headers.get("content-type");
  if (contentType === null || !contentType.startsWith(EVENT_STREAM_TYPE)) {
    return { kind: "refused", status: response.status };
  }
  return null;
}

// cancel() rejects on a body that already failed or was aborted; the body is released either way.
function cancelQuietly(body: ReadableStream<Uint8Array> | null): void {
  void body?.cancel().catch(() => undefined);
}

export function fetchCheckStreamOpener(
  fetchFn: typeof fetch,
  courseId: string,
  lessonId: string,
): OpenCheckStream {
  return (attemptId, handlers) => {
    const controller = new AbortController();
    let isFinished = false;

    function finish(close: StreamClose): void {
      if (isFinished) return;
      isFinished = true;
      handlers.onClose(close);
    }

    function deliverFrames(buffer: string): string {
      let rest = buffer;
      let end = rest.indexOf(FRAME_END);
      while (end !== -1 && !isFinished) {
        const data = frameData(rest.slice(0, end));
        rest = rest.slice(end + FRAME_END.length);
        const event = data === null ? null : parseCheckStreamEvent(data);
        if (event !== null) handlers.onEvent(event);
        end = rest.indexOf(FRAME_END);
      }
      return rest;
    }

    async function readFrames(body: ReadableStream<Uint8Array>): Promise<void> {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      // No cap: complete frames are cut out at once, so the buffer holds one partial frame and one
      // chunk, and the server bounds each frame.
      let buffer = "";
      while (!isFinished) {
        const { done, value } = await reader.read();
        if (done) {
          // A frame without its blank line at the body's end is incomplete and dropped.
          finish({ kind: "ended" });
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        buffer = deliverFrames(buffer);
      }
    }

    async function follow(pending: Promise<Response>): Promise<void> {
      try {
        const response = await pending;
        if (isFinished) return;
        const refusal = refusalOf(response);
        if (refusal !== null) {
          cancelQuietly(response.body);
          finish(refusal);
          return;
        }
        handlers.onOpen();
        if (response.body === null) {
          finish({ kind: "ended" });
          return;
        }
        await readFrames(response.body);
      } catch {
        // Every exit but the body's end, a refusal and close() lands here, a throwing handler
        // included: the abort releases the body, and the stream reports network once.
        controller.abort();
        finish({ kind: "network" });
      }
    }

    // The executor calls fetch now and turns a synchronous throw of the path or of fetchFn into a
    // rejection, so the open call never throws and no handler runs before it returns.
    const pending = new Promise<Response>((resolve) => {
      const path = checkStreamPath(courseId, lessonId, attemptId);
      const init: RequestInit = {
        signal: controller.signal,
        cache: "no-store",
        headers: { Accept: EVENT_STREAM_TYPE },
      };
      // Called as a plain function: a browser's fetch called as another object's method rejects
      // (Chromium: Illegal invocation).
      resolve(fetchFn(path, init));
    });
    // Only a throwing onClose reaches this; the request is already aborted and its one close
    // reported.
    void follow(pending).catch(() => undefined);
    return {
      close: (): void => {
        isFinished = true;
        controller.abort();
      },
    };
  };
}
