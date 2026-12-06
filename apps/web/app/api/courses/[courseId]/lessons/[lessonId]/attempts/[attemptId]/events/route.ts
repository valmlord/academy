import { getDb } from "@/lib/auth";
import { getCheckRunRegistry, getOpenStreamCounter } from "@/lib/check-run/process-registry";
import { lookupCheckTarget } from "@/lib/check-run/reads";
import {
  CHECK_STREAMS_PER_USER,
  STREAM_KEEPALIVE_MS,
  serveCheckStream,
} from "@/lib/check-run/stream";
import { getCourseById } from "@/lib/course/server";
import { readAttempt } from "@/lib/progress/check-state";
import { getSession } from "@/lib/session";

// The check run stream of one attempt (#164). Wiring only; the logic and its answers are in
// lib/check-run/stream.ts.

export async function GET(
  request: Request,
  context: { params: Promise<{ courseId: string; lessonId: string; attemptId: string }> },
): Promise<Response> {
  const { courseId, lessonId, attemptId } = await context.params;
  const registry = getCheckRunRegistry();
  return serveCheckStream(
    { courseId, lessonId, attemptId, signal: request.signal },
    {
      readSession: () => getSession(),
      lookupTarget: (userId, course, lesson) =>
        lookupCheckTarget(getCourseById, userId, course, lesson),
      // The registry is the live source; results come only from the database (R34-17).
      readAttempt: (target) => readAttempt(getDb(), target, { live: registry }),
      registry,
      counter: getOpenStreamCounter(),
      maxStreamsPerUser: CHECK_STREAMS_PER_USER,
      log: (line) => console.error(line),
      keepaliveMs: STREAM_KEEPALIVE_MS,
    },
  );
}
