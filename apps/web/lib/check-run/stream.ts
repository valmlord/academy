import type { AttemptStatus } from "@academy/db";
import type { AttemptCheckState, AttemptView, ResultView } from "../progress/check-state";
import type { OutcomeTarget } from "../progress/outcome-writer";
import type { ReadSession } from "../workspace/environment";
import { checkFailureFields, type LookupCheckTarget } from "./reads";
import type { CheckRunEvent, CheckRunRegistry } from "./registry";

// One check run streamed to its owner as server-sent events. The stream is a projection of
// readAttempt: registry events only wake it, every per-check field comes from a fresh read, so a
// result is sent only once it is committed and carries what a reconnect would read. Every exit after
// the slot is taken, normal or not, runs one cleanup that frees the slot, the listener, the keepalive
// and the body. A `dropped` entry ends the stream after its next read, without `end`; the browser's
// reconnect then finds the attempt not live here.

// Per user and process; a slot frees when its stream ends, at the latest when its run's entry
// closes or is dropped (the finish, or the run deadline of run-deadline.ts), or when its connection
// is found dead, whichever comes first, so 12 leaves one tab room for 11 streams dropped by network
// changes within one run.
export const CHECK_STREAMS_PER_USER = 12;
// The browser's wait before it reconnects, so the check bar's reconnect cycle has a known length.
export const STREAM_RETRY_MS = 2000;
// A comment frame keeps intermediaries from treating a quiet stream as idle, and gives TCP
// unacknowledged data on a silently dropped connection, so its retransmission timeout runs at all; it
// detects nothing itself. A closed tab is found at once, by the response's close event. The interval
// is chosen, not sourced.
export const STREAM_KEEPALIVE_MS = 15_000;

const KEEPALIVE_FRAME = ":\n\n";
const REFUSED_LINE = "web: check stream refused: open stream bound reached";

type WireResult = Omit<ResultView, "finishedAt"> & { finishedAt: string };

export type StreamEvent =
  | { type: "queued"; checkId: string }
  | { type: "running"; checkId: string; startedAt: string }
  | { type: "result"; checkId: string; result: WireResult }
  | { type: "end"; status: Exclude<AttemptStatus, "running">; finishedAt: string };

/** One frame; JSON keeps a line break of a message inside its one `data:` line. */
export function encodeStreamEvent(seq: number, event: StreamEvent): string {
  return `id: ${seq}\ndata: ${JSON.stringify(event)}\n\n`;
}

export class OpenStreamCounter {
  private readonly open = new Map<string, number>();

  /** The slot's release, idempotent, or null when the user holds `max` slots already. */
  tryAcquire(userId: string, max: number): (() => void) | null {
    const held = this.open.get(userId) ?? 0;
    if (held >= max) return null;
    this.open.set(userId, held + 1);
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      const left = (this.open.get(userId) ?? 1) - 1;
      if (left === 0) this.open.delete(userId);
      else this.open.set(userId, left);
    };
  }
}

export interface CheckStreamRequest {
  courseId: string;
  lessonId: string;
  attemptId: string;
  signal: AbortSignal;
}

export interface CheckStreamDeps {
  readSession: ReadSession;
  lookupTarget: LookupCheckTarget;
  readAttempt(target: OutcomeTarget & { attemptId: string }): Promise<AttemptView | null>;
  registry: Pick<CheckRunRegistry, "subscribe">;
  counter: OpenStreamCounter;
  maxStreamsPerUser: number;
  log(line: string): void;
  keepaliveMs: number;
}

const RANK: Readonly<Record<AttemptCheckState, number>> = { queued: 0, running: 1, done: 2 };

interface AttemptEndView {
  status: Exclude<AttemptStatus, "running">;
  finishedAt: Date;
}

// attempts_finished_check sets finished_at exactly when the status is not running.
function endOf(view: AttemptView): AttemptEndView | null {
  if (view.status === "running" || view.finishedAt === null) return null;
  return { status: view.status, finishedAt: view.finishedAt };
}

/**
 * What moved forward since the last send, per check in included order; `sent` is updated. A check that
 * reached done unseen as running gets a running first when its start was kept from an event.
 */
function toWireEvents(
  sent: Map<string, number>,
  view: AttemptView,
  keptStartedAt: ReadonlyMap<string, Date>,
): StreamEvent[] {
  const events: StreamEvent[] = [];
  for (const check of view.checks) {
    const sentRank = sent.get(check.checkId) ?? -1;
    if (RANK[check.state] <= sentRank) continue;
    const { checkId, runningStartedAt, result } = check;
    if (check.state === "queued") {
      events.push({ type: "queued", checkId });
    } else if (check.state === "running" && runningStartedAt !== null) {
      events.push({ type: "running", checkId, startedAt: runningStartedAt.toISOString() });
    } else if (check.state === "done" && result !== null) {
      const kept = keptStartedAt.get(checkId);
      if (sentRank < RANK.running && kept !== undefined) {
        events.push({ type: "running", checkId, startedAt: kept.toISOString() });
      }
      const wire = { ...result, finishedAt: result.finishedAt.toISOString() };
      events.push({ type: "result", checkId, result: wire });
    } else {
      continue;
    }
    sent.set(checkId, RANK[check.state]);
  }
  return events;
}

function emptyResponse(status: number): Response {
  return new Response(null, { status });
}

class CheckStreamConnection {
  private closed = false;
  private dirty = false;
  private isLive = false;
  private isDropped = false;
  private pumpRunning = false;
  private seq = 0;
  private readonly sent = new Map<string, number>();
  private readonly keptStartedAt = new Map<string, Date>();
  private readonly encoder = new TextEncoder();
  private unsubscribe: (() => void) | null = null;
  private controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  private keepalive: ReturnType<typeof setInterval> | undefined;
  private target: (OutcomeTarget & { attemptId: string }) | undefined;

  constructor(
    private readonly deps: CheckStreamDeps,
    private readonly signal: AbortSignal,
    private readonly release: () => void,
  ) {}

  subscribe(attemptId: string): void {
    this.unsubscribe = this.deps.registry.subscribe(attemptId, this.listener);
  }

  // Only records, so it cannot throw and a listener-failed line keeps meaning a bug. The pump is
  // scheduled, not run, so no read starts inside the writer's emit.
  private readonly listener = (event: CheckRunEvent): void => {
    if (this.closed) return;
    if (event.type === "running") this.keptStartedAt.set(event.checkId, event.startedAt);
    if (event.type === "dropped") this.isDropped = true;
    this.dirty = true;
    if (this.isLive && !this.pumpRunning) {
      this.pumpRunning = true;
      queueMicrotask(this.startPump);
    }
  };

  // The pump's only error handler, for both of its starters.
  private readonly startPump = (): void => {
    void this.pump().catch(this.onPumpError);
  };

  private readonly onPumpError = (error: unknown): void => {
    this.deps.log(`web: check stream failed ${checkFailureFields(error)}`);
    this.cleanup();
  };

  private async pump(): Promise<void> {
    while (this.dirty && this.target !== undefined) {
      this.dirty = false;
      const view = await this.deps.readAttempt(this.target);
      if (this.closed) return;
      if (view === null) {
        this.cleanup();
        return;
      }
      const end = endOf(view);
      this.send(this.frames(view, end));
      if (end !== null || this.isDropped) {
        this.cleanup();
        return;
      }
    }
    // Cleared here, in the same synchronous step as the loop's last dirty check, never on the returned
    // promise: an end landing between the two would set dirty and schedule nothing, and closeAttempt
    // and dropAttempt drop the entry right after it, so the stream would wait for an event that
    // never comes.
    this.pumpRunning = false;
  }

  private frames(view: AttemptView, end: AttemptEndView | null): string {
    const events = toWireEvents(this.sent, view, this.keptStartedAt);
    if (end !== null) {
      const finishedAt = end.finishedAt.toISOString();
      events.push({ type: "end", status: end.status, finishedAt });
    }
    return events.map((event) => encodeStreamEvent(++this.seq, event)).join("");
  }

  private send(text: string): void {
    if (text === "" || this.controller === undefined) return;
    try {
      this.controller.enqueue(this.encoder.encode(text));
    } catch {
      // enqueue throws only once the stream closed or was cancelled, and both ran cleanup already.
      this.cleanup();
    }
  }

  private readonly keepaliveTick = (): void => {
    this.send(KEEPALIVE_FRAME);
  };

  readonly cleanup = (): void => {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe?.();
    clearInterval(this.keepalive);
    this.signal.removeEventListener("abort", this.cleanup);
    this.release();
    if (this.controller === undefined) return;
    try {
      this.controller.close();
    } catch {
      // A stream the client cancelled refuses to close, and there is nothing left to end.
    }
  };

  respond(target: OutcomeTarget & { attemptId: string }, view: AttemptView): Response {
    this.target = target;
    const end = endOf(view);
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.controller = controller;
        // Enqueued at once, because Next sends the headers only with the first chunk.
        const first = `retry: ${STREAM_RETRY_MS}\n\n${this.frames(view, end)}`;
        controller.enqueue(this.encoder.encode(first));
        // Finished at open, with its end sent; or running but not live in this process, where no event
        // will wake it and the browser reconnects after the retry.
        if (end !== null || this.unsubscribe === null) {
          this.cleanup();
          return;
        }
        this.keepalive = setInterval(this.keepaliveTick, this.deps.keepaliveMs);
        this.signal.addEventListener("abort", this.cleanup);
        this.isLive = true;
        if (this.dirty) {
          this.pumpRunning = true;
          this.startPump();
        }
      },
      cancel: () => {
        this.cleanup();
      },
    });
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  }
}

/**
 * The stream of one attempt for its owner: 401 without a session, 429 over the user's bound, 404 alike
 * for an unknown, foreign or other-lesson attempt and an unknown lesson, 503 when a read fails.
 */
export async function serveCheckStream(
  request: CheckStreamRequest,
  deps: CheckStreamDeps,
): Promise<Response> {
  let session: Awaited<ReturnType<ReadSession>>;
  try {
    session = await deps.readSession();
  } catch (error: unknown) {
    deps.log(`web: check stream failed ${checkFailureFields(error)}`);
    return emptyResponse(503);
  }
  if (session === null) return emptyResponse(401);
  const release = deps.counter.tryAcquire(session.user.id, deps.maxStreamsPerUser);
  if (release === null) {
    deps.log(REFUSED_LINE);
    return emptyResponse(429);
  }
  const connection = new CheckStreamConnection(deps, request.signal, release);
  try {
    const target = await deps.lookupTarget(session.user.id, request.courseId, request.lessonId);
    if (target === null) {
      connection.cleanup();
      return emptyResponse(404);
    }
    // Before the read, so no change between the read's snapshot and the subscription is missed. The
    // id may be anyone's: nothing from the registry reaches the answer before the read returned
    // non-null for the session user.
    connection.subscribe(request.attemptId);
    const readTarget = { ...target, attemptId: request.attemptId };
    const view = await deps.readAttempt(readTarget);
    // An abort before the response exists has no listener yet, and none can fall between this check
    // and respond, which adds it.
    if (view === null || request.signal.aborted) {
      connection.cleanup();
      return emptyResponse(404);
    }
    return connection.respond(readTarget, view);
  } catch (error: unknown) {
    deps.log(`web: check stream failed ${checkFailureFields(error)}`);
    connection.cleanup();
    return emptyResponse(503);
  }
}
