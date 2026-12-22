import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { CheckLine } from "../../../src/checks/lines.js";
import { mentorRun } from "../../../src/checks/mentor.js";
import { registerCheckRoute } from "../../../src/checks/route.js";
import type { CheckRunner, CheckRunTarget } from "../../../src/checks/runner.js";
import {
  CourseLessons,
  type HiddenTaskCheck,
  type RubricCheck,
} from "../../../src/course/lessons.js";
import { REDACTION_MARKER } from "../../../src/transcripts/redact.js";
import { AUTHORIZED, type TestApp, testApp } from "../../support/http.js";

// U-route and U-redact (#37): how the check route turns a check id into a runner target, and the mentor run's end
// line redaction, asserted on the bytes of the response.

const KEY = { userId: "user-1", courseId: "course-a", lessonId: "with-workspace" };
const W = `/v1/users/${KEY.userId}/courses/${KEY.courseId}/lessons/${KEY.lessonId}/workspace`;
const LESSON_DIR = "course-a/01-basics/01-with-workspace";
const MENTOR = { model: "claude-sonnet-5-5", budgetUsd: "1.00" };
const RUBRIC: RubricCheck = {
  id: "plan-rubric",
  rubric: "checks/rubric-plan.md",
  artifacts: ["plan.md"],
};
const HIDDEN: HiddenTaskCheck = {
  id: "hidden-change",
  task: "checks/hidden-change/task.md",
  verify: "checks/verify_hidden.py",
  timeoutSec: 3600,
  budgetUsd: 8,
};
/** A valid fake key (16+ printable characters) holding `"` and `\`, so its JSON string form differs from it. */
const FAKE_KEY = 't37-fake"key\\with-quote';
const ESCAPED_KEY = JSON.stringify(FAKE_KEY).slice(1, -1);

const MENTOR_COURSE = new CourseLessons([
  {
    courseId: KEY.courseId,
    lessonId: KEY.lessonId,
    lessonDir: LESSON_DIR,
    workspace: { image: "academy-workspace:dev", starter: "starter" },
    commandChecks: [{ id: "verify", run: "sh verify.sh", timeoutSec: 30 }],
    rubricChecks: [RUBRIC],
    hiddenTaskChecks: [HIDDEN],
  },
]);

const exitLineSchema = z.object({
  t: z.literal("end"),
  end: z.literal("exit"),
  exitCode: z.number(),
  stdout: z.string(),
  truncated: z.boolean(),
});

/** A runner that records each target and answers with the given lines, then ends. */
function stubRunner(lines: readonly CheckLine[]): {
  runner: Pick<CheckRunner, "run">;
  targets: CheckRunTarget[];
} {
  const targets: CheckRunTarget[] = [];
  return {
    targets,
    runner: {
      run: async (target, sink) => {
        targets.push(target);
        for (const line of lines) sink.write(line);
        sink.end();
      },
    },
  };
}

const opened: Array<FastifyInstance | TestApp["app"]> = [];

afterEach(async () => {
  for (const app of opened.splice(0)) await app.close();
});

function routeApp(lines: readonly CheckLine[]): {
  app: TestApp["app"];
  targets: CheckRunTarget[];
} {
  const stub = stubRunner(lines);
  const { app } = testApp({ runner: stub.runner, readCourse: async () => MENTOR_COURSE });
  opened.push(app);
  return { app, targets: stub.targets };
}

describe("the check route's lookup (U-route)", () => {
  it("streams a rubric id as a mentor run with the key and only the rubric file", async () => {
    const { app, targets } = routeApp([]);

    const response = await app.inject({
      method: "POST",
      url: `${W}/checks/plan-rubric/run`,
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(200);
    expect(targets).toEqual([
      {
        key: KEY,
        lessonDir: LESSON_DIR,
        check: mentorRun(RUBRIC, MENTOR),
        withAgentKey: true,
        checksOnly: "checks/rubric-plan.md",
        followUp: null,
      },
    ]);
  });

  it("streams a command id with no key and the whole checks directory", async () => {
    const { app, targets } = routeApp([]);

    const response = await app.inject({
      method: "POST",
      url: `${W}/checks/verify/run`,
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(200);
    expect(targets).toEqual([
      {
        key: KEY,
        lessonDir: LESSON_DIR,
        check: { id: "verify", run: "sh verify.sh", timeoutSec: 30 },
        withAgentKey: false,
        checksOnly: null,
        followUp: null,
      },
    ]);
  });

  it("U-route-ht: streams a hidden-task id as an agent exec with the key and only the task file, then verify without it", async () => {
    const { app, targets } = routeApp([]);

    const response = await app.inject({
      method: "POST",
      url: `${W}/checks/${HIDDEN.id}/run`,
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(200);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      key: KEY,
      lessonDir: LESSON_DIR,
      check: { id: HIDDEN.id, timeoutSec: HIDDEN.timeoutSec },
      withAgentKey: true,
      checksOnly: HIDDEN.task,
      followUp: { secondChecksExcept: HIDDEN.task },
    });
  });

  it("answers 404 for an id that is no command, rubric or hidden-task check, and runs nothing", async () => {
    const { app, targets } = routeApp([]);

    const response = await app.inject({
      method: "POST",
      url: `${W}/checks/no-such-check/run`,
      headers: AUTHORIZED,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "check-not-found", message: "check not found" },
    });
    expect(targets).toEqual([]);
  });
});

describe("the mentor run's end line (U-redact)", () => {
  it("leaves no form of the key in the response, the stdout holding the marker for each", async () => {
    const stdout = `{"feedback":"raw ${FAKE_KEY} escaped ${ESCAPED_KEY} end"}`;
    const stub = stubRunner([
      { t: "keepalive" },
      { t: "started" },
      { t: "end", end: "exit", exitCode: 0, stdout, truncated: false },
    ]);
    const app = Fastify();
    opened.push(app);
    registerCheckRoute(app, {
      runner: stub.runner,
      readCourse: async () => MENTOR_COURSE,
      agentApiKey: FAKE_KEY,
      mentor: MENTOR,
    });

    const response = await app.inject({
      method: "POST",
      url: `${W}/checks/${RUBRIC.id}/run`,
    });
    const lines = response.body.split("\n").filter((line) => line !== "");
    const end = exitLineSchema.parse(JSON.parse(lines.at(-1) ?? ""));

    expect(response.statusCode).toBe(200);
    for (const form of [FAKE_KEY, ESCAPED_KEY, JSON.stringify(ESCAPED_KEY).slice(1, -1)]) {
      expect(response.body).not.toContain(form);
    }
    expect(end.stdout.split(REDACTION_MARKER)).toHaveLength(3);
    expect(end.stdout).toBe(
      `{"feedback":"raw ${REDACTION_MARKER} escaped ${REDACTION_MARKER} end"}`,
    );
    expect(lines.slice(0, 2).map((line) => JSON.parse(line))).toEqual([
      { t: "keepalive" },
      { t: "started" },
    ]);
  });
});
