import { PassThrough } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CourseLesson, CourseLessons } from "../course/lessons.js";
import { CheckNotFoundError, LessonHasNoWorkspaceError, LessonNotFoundError } from "../errors.js";
import { keyOf, WORKSPACE_ROUTE } from "../http/routes.js";
import type { WorkspaceKey } from "../identity.js";
import { AgentKeyRedactor } from "../transcripts/redact.js";
import { hiddenTaskTarget } from "./hidden-task.js";
import { type CheckLine, type CheckLogContext, failureLogLine } from "./lines.js";
import { type MentorSettings, mentorRun } from "./mentor.js";
import {
  type CheckLineSink,
  CheckRunFailedError,
  type CheckRunner,
  type CheckRunTarget,
} from "./runner.js";

// `POST W/checks/:checkId/run` (ADR-0010 item 14).
//
// Every HTTP error is answered before the response starts, in this order: the key (400), the course and its
// lesson (404, 500), the lesson's workspace (422), the check (404). The course lookup is the route's rather than
// the runner's for that reason; the runner starts at the 200 and reports everything after it as NDJSON lines.

export const CHECK_RUN_ROUTE = `${WORKSPACE_ROUTE}/checks/:checkId/run`;

export interface CheckRouteDeps {
  runner: Pick<CheckRunner, "run">;
  readCourse: (courseId: string) => Promise<CourseLessons | null>;
  /**
   * The agent key a mentor run's exec and a hidden-task run's agent exec get, redacted from their end line here;
   * `null` for none.
   */
  agentApiKey: string | null;
  /** The model and budget of every mentor run, and the model of every hidden-task agent; never a `cli`. */
  mentor: Pick<MentorSettings, "model" | "budgetUsd">;
}

// A missing or malformed id reads as "", which no check of any kind has.
const checkIdParam = z.object({ checkId: z.string() }).catch({ checkId: "" });

export function registerCheckRoute(app: FastifyInstance, deps: CheckRouteDeps): void {
  app.post(CHECK_RUN_ROUTE, async (request, reply) => {
    const key = keyOf(request.params);
    const course = await deps.readCourse(key.courseId);
    if (course === null) throw new LessonNotFoundError(key.courseId, key.lessonId);
    const lesson = course.lesson(key.courseId, key.lessonId);
    if (lesson.workspace === null) throw new LessonHasNoWorkspaceError(key.courseId, key.lessonId);
    const { checkId } = checkIdParam.parse(request.params);
    const target = targetOf(deps, key, lesson, checkId);
    if (target === null) throw new CheckNotFoundError();

    const stream = new PassThrough();
    // Every run whose exec gets the key has its end line redacted before the line leaves the service.
    const sink = target.withAgentKey
      ? redactingSink(ndjsonSink(stream), deps.agentApiKey)
      : ndjsonSink(stream);
    // `run()` is built never to reject. If a defect makes it, an unhandled rejection would end the process and
    // every terminal session with it, and a stream with no runner behind it would never end.
    deps.runner.run(target, sink, request.log).catch((error: unknown) => {
      const failure =
        error instanceof CheckRunFailedError
          ? { context: error.context, cause: error.cause }
          : { context: unattributed(target.check.id), cause: error };
      request.log.error(failureLogLine(failure.context, "run", failure.cause));
      stream.destroy();
    });
    return reply.type("application/x-ndjson").send(stream);
  });
}

/**
 * The runner target of the lesson's command check of that id, else of its rubric check, else of its hidden-task
 * check, else `null`. A rubric check runs the mentor: the run line `mentorRun` builds, the agent key on its exec and
 * only the rubric file in its checks tar. A hidden-task check runs the agent exec `hiddenTaskTarget` builds, with the
 * key and only the task file, then verify without either.
 */
function targetOf(
  deps: CheckRouteDeps,
  key: WorkspaceKey,
  lesson: CourseLesson,
  checkId: string,
): CheckRunTarget | null {
  const base = { key, lessonDir: lesson.lessonDir };
  // An array search with `===`: an object map or `in` would match `constructor` or `__proto__`.
  const command = lesson.commandChecks.find((candidate) => candidate.id === checkId);
  if (command !== undefined) {
    return { ...base, check: command, withAgentKey: false, checksOnly: null, followUp: null };
  }
  const rubric = lesson.rubricChecks.find((candidate) => candidate.id === checkId);
  if (rubric !== undefined) {
    return {
      ...base,
      check: mentorRun(rubric, deps.mentor),
      withAgentKey: true,
      checksOnly: rubric.rubric,
      followUp: null,
    };
  }
  const hidden = lesson.hiddenTaskChecks.find((candidate) => candidate.id === checkId);
  if (hidden === undefined) return null;
  return hiddenTaskTarget(lesson.lessonDir, key, hidden, {
    model: deps.mentor.model,
    agentApiKey: deps.agentApiKey,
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

/**
 * Passes every line to `inner`, an `end` line of `end: "exit"` with the agent key replaced in its `stdout`, the
 * line's only free text. A prompt-injected artifact can make the mentor read the key from its own environment and
 * echo it into the feedback, which web would store. The raw key and its JSON-string form are both replaced
 * (ADR-0013 item 5's rule), since the CLI prints the feedback inside a JSON document. A hidden-task run's line holds
 * the object `hiddenTaskTarget` built, whose verify stdout had the key replaced before it was escaped; this pass
 * replaces whatever form is left in the line.
 */
export function redactingSink(inner: CheckLineSink, agentApiKey: string | null): CheckLineSink {
  return {
    write: (line) => inner.write(redactedLine(line, agentApiKey)),
    end: () => inner.end(),
    onClose: (listener) => inner.onClose(listener),
  };
}

function redactedLine(line: CheckLine, agentApiKey: string | null): CheckLine {
  if (line.t !== "end" || line.end !== "exit") return line;
  // One redactor per line: each end line is a whole text, with no chunk boundary to carry a key across.
  const redactor = new AgentKeyRedactor(agentApiKey);
  const head = redactor.push(Buffer.from(line.stdout, "utf8"));
  const stdout = Buffer.concat([head, redactor.end()]).toString("utf8");
  return { ...line, stdout };
}
