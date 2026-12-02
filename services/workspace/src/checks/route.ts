import { PassThrough } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CourseLessons } from "../course/lessons.js";
import { CheckNotFoundError, LessonHasNoWorkspaceError, LessonNotFoundError } from "../errors.js";
import { keyOf, WORKSPACE_ROUTE } from "../http/routes.js";
import { type CheckLogContext, failureLogLine } from "./lines.js";
import { type CheckLineSink, CheckRunFailedError, type CheckRunner } from "./runner.js";

// `POST W/checks/:checkId/run` (ADR-0010 item 14). This route must get no caller before slot trust (#273) lands:
// until then a slot is reused after a cleanup that left something behind, and a leftover grader may run beside
// the next check of its slot and forge its result.
//
// Every HTTP error is answered before the response starts, in this order: the key (400), the course and its
// lesson (404, 500), the lesson's workspace (422), the check (404). The course lookup is the route's rather than
// the runner's for that reason; the runner starts at the 200 and reports everything after it as NDJSON lines.

export const CHECK_RUN_ROUTE = `${WORKSPACE_ROUTE}/checks/:checkId/run`;

export interface CheckRouteDeps {
  runner: Pick<CheckRunner, "run">;
  readCourse: (courseId: string) => Promise<CourseLessons | null>;
}

// A missing or malformed id reads as "", which no command check has.
const checkIdParam = z.object({ checkId: z.string() }).catch({ checkId: "" });

export function registerCheckRoute(app: FastifyInstance, deps: CheckRouteDeps): void {
  app.post(CHECK_RUN_ROUTE, async (request, reply) => {
    const key = keyOf(request.params);
    const course = await deps.readCourse(key.courseId);
    if (course === null) throw new LessonNotFoundError(key.courseId, key.lessonId);
    const lesson = course.lesson(key.courseId, key.lessonId);
    if (lesson.workspace === null) throw new LessonHasNoWorkspaceError(key.courseId, key.lessonId);
    const { checkId } = checkIdParam.parse(request.params);
    // An array search with `===`: an object map or `in` would match `constructor` or `__proto__`.
    const check = lesson.commandChecks.find((candidate) => candidate.id === checkId);
    if (check === undefined) throw new CheckNotFoundError();

    const stream = new PassThrough();
    const target = { key, lessonDir: lesson.lessonDir, check };
    // `run()` is built never to reject. If a defect makes it, an unhandled rejection would end the process and
    // every terminal session with it, and a stream with no runner behind it would never end.
    deps.runner.run(target, ndjsonSink(stream), request.log).catch((error: unknown) => {
      const failure =
        error instanceof CheckRunFailedError
          ? { context: error.context, cause: error.cause }
          : { context: unattributed(check.id), cause: error };
      request.log.error(failureLogLine(failure.context, "run", failure.cause));
      stream.destroy();
    });
    return reply.type("application/x-ndjson").send(stream);
  });
}

function unattributed(checkId: string): CheckLogContext {
  return { workspaceId: "unknown", slot: "unknown", checkId };
}

/**
 * One JSON object per line. `JSON.stringify` already escapes LF and CR; U+2028 and U+2029 are legal raw inside a
 * JSON string, so they are escaped too and no ECMAScript line terminator is left inside a line, whichever of them
 * the reader splits on. A caller that goes away after `reply.send` reaches `onClose`, because Fastify destroys a
 * stream payload when the response closes while the stream is still open.
 */
export function ndjsonSink(stream: PassThrough): CheckLineSink {
  const isOpen = (): boolean => !stream.destroyed && !stream.writableEnded;
  return {
    write: (line) => {
      if (!isOpen()) return;
      const text = JSON.stringify(line)
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
      stream.write(`${text}\n`);
    },
    end: () => {
      if (isOpen()) stream.end();
    },
    onClose: (listener) => {
      stream.on("close", listener);
    },
  };
}
