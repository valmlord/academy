import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { InvalidTranscriptRequestError } from "../errors.js";
import { keyOf, userIdOf, WORKSPACE_ROUTE } from "../http/routes.js";
import { type CaptureRequest, TranscriptCapture } from "./capture.js";
import { readTranscript } from "./read.js";
import type { TranscriptSource } from "./source.js";
import type { TranscriptStore } from "./store.js";

// The transcript routes of ADR-0010 item 15. Fastify logs a request's URL at info. The delete's and the
// capture's hold the user id (and for a capture the attempt id and `since`); the read's holds a store
// path, so the read route logs at warn. The routes' own lines never name a store path.

export const TRANSCRIPTS_ROUTE = "/v1/users/:userId/transcripts";
export const READ_ROUTE = `${TRANSCRIPTS_ROUTE}/*`;
export const CAPTURE_ROUTE = `${WORKSPACE_ROUTE}/transcripts/:attemptId`;

export interface TranscriptRouteDeps {
  store: TranscriptStore;
  source: TranscriptSource;
  /** The key the capture redacts (ADR-0013 item 5); required, so wiring cannot drop it by omission. */
  agentApiKey: string | null;
  /** The service instance; it names the workspace in the capture's log lines. */
  instance: string;
}

const NO_CONTENT = 204;

// The capture joins the attempt id into a store path as given, so this rule is what keeps that path
// inside the store root. An attempt's id is its lowercase UUID (ADR-0013 item 2).
const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const attemptParams = z.object({ attemptId: z.string().regex(ATTEMPT_ID) });
// A repeated `since` arrives as an array, which is no string.
const sinceQuery = z.object({ since: z.string() });
// UTC, at most milliseconds. Date rolls Feb 30 and T24:00 over to a valid instant, so the pattern
// alone does not make a real date and time: sinceOf also compares the round trip.
const SINCE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
// `YYYY-MM-DDTHH:MM:SS.sss`: a toISOString result without its `Z`.
const ISO_LENGTH_WITHOUT_ZONE = 23;

// A missing or malformed path reads as "", which the reader refuses like any other path of no known shape.
const readParam = z.object({ "*": z.string() }).catch({ "*": "" });

function attemptIdOf(params: unknown): string {
  const parsed = attemptParams.safeParse(params);
  if (!parsed.success) throw new InvalidTranscriptRequestError("attemptId");
  return parsed.data.attemptId;
}

/** `since` as toISOString writes it: the fraction padded to three digits, `.000` when absent. */
function withMilliseconds(since: string): string {
  const withoutZone = since.slice(0, -1);
  const withPoint = withoutZone.includes(".") ? withoutZone : `${withoutZone}.`;
  return `${withPoint.padEnd(ISO_LENGTH_WITHOUT_ZONE, "0")}Z`;
}

function sinceOf(query: unknown): Date {
  const parsed = sinceQuery.safeParse(query);
  if (!parsed.success || !SINCE_PATTERN.test(parsed.data.since)) {
    throw new InvalidTranscriptRequestError("since");
  }
  const { since } = parsed.data;
  const instant = new Date(since);
  // toISOString throws on an invalid Date, so validity is checked first.
  if (Number.isNaN(instant.getTime()) || instant.toISOString() !== withMilliseconds(since)) {
    throw new InvalidTranscriptRequestError("since");
  }
  return instant;
}

/** The first broken parameter, in the order key, `attemptId`, `since`, throws its 400. */
function captureRequestOf(params: unknown, query: unknown): CaptureRequest {
  const key = keyOf(params);
  const attemptId = attemptIdOf(params);
  const since = sinceOf(query);
  return { key, attemptId, since };
}

export function registerTranscriptRoutes(app: FastifyInstance, deps: TranscriptRouteDeps): void {
  const { store } = deps;
  // Over the delete's store: the user lock belongs to the store instance, so a capture and a delete
  // of one user run one after the other.
  const capture = new TranscriptCapture({
    store,
    source: deps.source,
    agentApiKey: deps.agentApiKey,
    instance: deps.instance,
  });
  app.delete(TRANSCRIPTS_ROUTE, async (request, reply) => {
    const userId = userIdOf(request.params);
    const outcome = await store.deleteUser(userId);
    request.log.info(`transcript delete: user directory ${outcome}`);
    return reply.code(NO_CONTENT).send();
  });
  // Every 400 is thrown before the capture's first store call: its user lock and root check.
  app.post(CAPTURE_ROUTE, async (request) => {
    const captureRequest = captureRequestOf(request.params, request.query);
    return capture.capture(captureRequest, request.log);
  });
  app.get(
    READ_ROUTE,
    {
      // Fastify's HEAD route runs the GET handler and reads its payload to the end (head-route.js resumes
      // it), so a HEAD would read a whole transcript for nothing; without the route HEAD answers 404
      // (ADR-0010 item 1).
      exposeHeadRoute: false,
      // The URL holds a store path and a session file name; Fastify logs a request's URL at info. This
      // covers the requests that reach this route, not another method (HEAD included) or a URL the router
      // refuses (ADR-0013 item 8).
      logLevel: "warn",
    },
    async (request, reply) => {
      const userId = userIdOf(request.params);
      const { "*": rest } = readParam.parse(request.params);
      const read = await readTranscript(store.root, userId, rest);
      if (read.kind === "list") return { files: read.files };
      return reply.type("application/x-ndjson").send(read.body);
    },
  );
}
