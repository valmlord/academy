// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BROKEN_COURSE_ID,
  type CourseFixture,
  createCourseFixture,
  FIXTURE_COURSE_ID,
  fixtureSource,
  makeBrokenCourseReadable,
} from "@/test/course-fixture";
import { type EveryCourse, readEveryCourse } from "../course/courses";
import { CourseRootReadError } from "../course/errors";
import type { RemoveAnswer, RemoveTranscriptsAnswer, WorkspaceKey } from "../workspace/client";
import { type AccountFiles, createAccountFiles } from "./files";

const USER_ID = "user_1";

let fixture: CourseFixture;

beforeEach(() => {
  fixture = createCourseFixture();
});

afterEach(() => {
  fixture.remove();
});

interface Harness {
  files: AccountFiles;
  calls: string[];
  lines: string[];
}

function harness(options: {
  readCourses?: () => Promise<EveryCourse>;
  remove?: (key: WorkspaceKey) => RemoveAnswer;
  removeTranscripts?: () => RemoveTranscriptsAnswer;
}): Harness {
  const calls: string[] = [];
  const lines: string[] = [];
  const files = createAccountFiles({
    readCourses: options.readCourses ?? (() => readEveryCourse(fixtureSource(fixture.root))),
    workspace: {
      remove: async (key) => {
        calls.push(`remove ${key.userId} ${key.courseId} ${key.lessonId}`);
        return options.remove?.(key) ?? { kind: "removed" };
      },
      removeTranscripts: async (userId) => {
        calls.push(`removeTranscripts ${userId}`);
        return options.removeTranscripts?.() ?? { kind: "removed" };
      },
    },
    log: (line) => lines.push(line),
  });
  return { files, calls, lines };
}

const EVERY_KEY_THEN_TRANSCRIPTS = [
  `remove ${USER_ID} ${BROKEN_COURSE_ID} broken-lesson`,
  `remove ${USER_ID} ${FIXTURE_COURSE_ID} first-lesson`,
  `remove ${USER_ID} ${FIXTURE_COURSE_ID} second-lesson`,
  `remove ${USER_ID} ${FIXTURE_COURSE_ID} draft-lesson`,
  `remove ${USER_ID} ${FIXTURE_COURSE_ID} hidden-lesson`,
  `removeTranscripts ${USER_ID}`,
];

describe("removeBeforeDelete", () => {
  it("removes every lesson key of every course, drafts included, then the transcripts", async () => {
    makeBrokenCourseReadable(fixture);
    const { files, calls, lines } = harness({});

    const removed = await files.removeBeforeDelete(USER_ID);

    expect(removed).toBe(true);
    expect(calls).toEqual(EVERY_KEY_THEN_TRANSCRIPTS);
    expect(lines).toEqual([]);
  });

  it("stops at a busy workspace and sends neither the later keys nor the transcripts", async () => {
    makeBrokenCourseReadable(fixture);
    const { files, calls, lines } = harness({
      remove: (key) => (key.lessonId === "first-lesson" ? { kind: "busy" } : { kind: "removed" }),
    });

    const removed = await files.removeBeforeDelete(USER_ID);

    expect(removed).toBe(false);
    expect(calls).toEqual(EVERY_KEY_THEN_TRANSCRIPTS.slice(0, 2));
    expect(lines).toEqual(["web: account delete refused: workspace busy"]);
  });

  it("refuses without a request when one course cannot be read", async () => {
    const { files, calls, lines } = harness({});

    const removed = await files.removeBeforeDelete(USER_ID);

    expect(removed).toBe(false);
    expect(calls).toEqual([]);
    expect(lines).toEqual(["web: account delete refused: course content unreadable"]);
  });

  it("refuses without a request when the course root cannot be read", async () => {
    const { files, calls, lines } = harness({
      readCourses: async () => ({
        kind: "root-failure",
        error: new CourseRootReadError("courses", "missing"),
      }),
    });

    const removed = await files.removeBeforeDelete(USER_ID);

    expect(removed).toBe(false);
    expect(calls).toEqual([]);
    expect(lines).toEqual(["web: account delete refused: course content unreadable"]);
  });

  it("refuses when the transcripts are not removed", async () => {
    makeBrokenCourseReadable(fixture);
    const { files, calls, lines } = harness({ removeTranscripts: () => ({ kind: "docker-down" }) });

    const removed = await files.removeBeforeDelete(USER_ID);

    expect(removed).toBe(false);
    expect(calls).toEqual(EVERY_KEY_THEN_TRANSCRIPTS);
    expect(lines).toEqual(["web: account delete refused: transcripts docker-down"]);
  });
});

describe("removeTranscriptsAfterDelete", () => {
  it("removes the transcripts once and logs nothing on success", async () => {
    const { files, calls, lines } = harness({});

    await files.removeTranscriptsAfterDelete(USER_ID);

    expect(calls).toEqual([`removeTranscripts ${USER_ID}`]);
    expect(lines).toEqual([]);
  });

  it("logs a failed removal and resolves", async () => {
    const { files, lines } = harness({ removeTranscripts: () => ({ kind: "failed" }) });

    await expect(files.removeTranscriptsAfterDelete(USER_ID)).resolves.toBeUndefined();

    expect(lines).toEqual(["web: transcripts left after account delete: failed"]);
  });

  it("resolves when the client throws", async () => {
    const { files, lines } = harness({
      removeTranscripts: () => {
        throw new Error("broken client");
      },
    });

    await expect(files.removeTranscriptsAfterDelete(USER_ID)).resolves.toBeUndefined();

    expect(lines).toEqual(["web: transcripts left after account delete: failed"]);
  });
});
