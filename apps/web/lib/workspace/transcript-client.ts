import "server-only";
import { once } from "node:events";
import { type ClientRequest, request as httpRequest, IncomingMessage } from "node:http";
import { z } from "zod";
import { type WorkspaceKey, workspacePath } from "./client";
import { workspaceServiceConfig } from "./config";
import type { WorkspaceServiceConfig } from "./env";

// Web's call of the transcript capture (ADR-0010 item 15): one POST, one JSON answer, one closed
// outcome. Every failure is an outcome, so the returned promise never rejects. Nothing here logs,
// and no outcome carries an error, its text, a header or the secret: reporting is the caller's.
//
// node:http rather than fetch: the caller outlives the server action that starts it, and Next's
// patched fetch reads that action's work store. `agent: false` gives the call its own socket.

/** Why there is no usable answer. `unconfigured`: no request was sent. */
export type CaptureFault = "unconfigured" | "network" | "timeout" | "invalid-answer";

export type CaptureAnswer =
  | { kind: "answered"; transcriptPath: string | null }
  | { kind: "refused"; httpStatus: number }
  | { kind: "fault"; fault: CaptureFault };

export interface CaptureRequest {
  key: WorkspaceKey;
  attemptId: string;
  since: Date;
}

export interface TranscriptCapturePort {
  /** Never rejects. */
  capture(request: CaptureRequest): Promise<CaptureAnswer>;
}

export interface TranscriptCaptureClientDeps {
  config: () => WorkspaceServiceConfig;
  timeoutMs?: number;
  bodyMaxBytes?: number;
}

// A capture reads up to 1 GiB from the Docker daemon and can wait behind the user's other captures,
// and the route sends no byte before its end, so only a bound on the whole try fits. 120 s is the
// value web uses for the service's other slow calls (ENSURE_TIMEOUT_MS).
export const CAPTURE_TIMEOUT_MS = 120_000;
// The answer is under about 300 bytes; the rest is headroom for an additive field (ADR-0010
// item 2).
export const CAPTURE_BODY_MAX_BYTES = 16_384;

const HTTP_OK = 200;

// The outcome is checked because it decides whether a path must be there; web needs nothing else
// of it. z.object drops fields a later /v1 adds.
const AnswerSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.enum(["captured", "existing"]), transcriptPath: z.string() }),
  z.object({ outcome: z.enum(["no-sessions", "no-container"]), transcriptPath: z.null() }),
]);

// Fatal, so bytes that are not UTF-8 break the contract instead of becoming U+FFFD in a path.
const UTF8 = new TextDecoder("utf-8", { fatal: true });

const fault = (name: CaptureFault): CaptureAnswer => ({ kind: "fault", fault: name });

function parseAnswer(body: Uint8Array): CaptureAnswer {
  try {
    const value: unknown = JSON.parse(UTF8.decode(body));
    const parsed = AnswerSchema.safeParse(value);
    if (!parsed.success) return fault("invalid-answer");
    return { kind: "answered", transcriptPath: parsed.data.transcriptPath };
  } catch {
    // Invalid UTF-8 or JSON; the error text can quote the body, so it is not kept.
    return fault("invalid-answer");
  }
}

/** The whole body, or undefined as soon as it passes `maxBytes`, without waiting for its end. */
async function readBody(
  response: AsyncIterable<unknown>,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  const chunks: Uint8Array[] = [];
  let byteCount = 0;
  for await (const chunk of response) {
    // No encoding is set, so every chunk is a Buffer; this only narrows the iterator's any.
    if (!(chunk instanceof Uint8Array)) return undefined;
    byteCount += chunk.length;
    if (byteCount > maxBytes) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readAnswer(
  req: ClientRequest,
  signal: AbortSignal,
  bodyMaxBytes: number,
): Promise<CaptureAnswer> {
  // The signal again, beside the request's own: after a 101 node emits only `close`, and `once`
  // would then wait for good.
  const [response]: unknown[] = await once(req, "response", { signal });
  // `once` types its result as any[]; this narrowing keeps that out of the code below.
  if (!(response instanceof IncomingMessage)) return fault("network");
  // node:http follows no redirect, so a 3xx is refused here too.
  if (response.statusCode !== HTTP_OK) {
    // A client response always carries its status; the type is shared with the server side.
    return { kind: "refused", httpStatus: response.statusCode ?? 0 };
  }
  const body = await readBody(response, bodyMaxBytes);
  return body === undefined ? fault("invalid-answer") : parseAnswer(body);
}

export function createTranscriptCaptureClient(
  deps: TranscriptCaptureClientDeps,
): TranscriptCapturePort {
  const timeoutMs = deps.timeoutMs ?? CAPTURE_TIMEOUT_MS;
  const bodyMaxBytes = deps.bodyMaxBytes ?? CAPTURE_BODY_MAX_BYTES;

  async function capture({ key, attemptId, since }: CaptureRequest): Promise<CaptureAnswer> {
    // One bound on the whole try, however the bytes arrive: the connect, the wait in the service,
    // the headers and the body. It ends web's wait, not the service's capture.
    const signal = AbortSignal.timeout(timeoutMs);
    let req: ClientRequest | undefined;
    let isSent = false;
    try {
      const config = deps.config();
      if (config.kind === "unconfigured") return fault("unconfigured");
      const query = `since=${encodeURIComponent(since.toISOString())}`;
      const suffix = `/transcripts/${encodeURIComponent(attemptId)}?${query}`;
      const url = new URL(workspacePath(key, suffix), config.baseUrl);
      req = httpRequest(url, {
        method: "POST",
        headers: { authorization: `Bearer ${config.secret}` },
        agent: false,
        signal,
      });
      // A guard: `once` removes its own listener when it settles, and an `error` event with no
      // listener is thrown.
      req.on("error", () => {});
      isSent = true;
      req.end();
      return await readAnswer(req, signal, bodyMaxBytes);
    } catch {
      // The error is not kept, so no outcome can carry its text.
      if (!isSent) return fault("unconfigured");
      return fault(signal.aborted ? "timeout" : "network");
    } finally {
      req?.destroy();
    }
  }

  return { capture };
}

/** The production client; it keeps nothing between calls and reads the configuration per call. */
export const workspaceTranscriptCapturePort: TranscriptCapturePort = createTranscriptCaptureClient({
  config: workspaceServiceConfig,
});
