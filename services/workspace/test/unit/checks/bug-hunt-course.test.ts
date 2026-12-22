import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readGradingKey } from "../../../src/course/answer-key.js";
import { readEveryCourse } from "../../../src/course/lessons.js";
import { resolveTestPython, runGrader } from "../../support/python-grader.js";

// The repo course's own bug-hunt lessons through the service's converter and the grader: a key the
// converter refuses, a reference answer that does not pass, or a starter that is not an uncounted
// format error turns this file red in CI, where nothing else reads the keys.

const REAL_COURSE = fileURLToPath(new URL("../../../../../course", import.meta.url));
const HEADER = "Ошибка формата (попытка не засчитывается):";
const PASS_LINE = "Пройдено: findings.json сверен с ключом ошибок.";
const EMPTY_ARRAY_LINE = "findings.json: пустой массив; добавьте хотя бы одну находку";

interface BugHuntLesson {
  lessonId: string;
  lessonDir: string;
  starter: string;
  bugHunt: { answers: string; minFound: number };
}

async function bugHuntLessons(): Promise<BugHuntLesson[]> {
  const every = await readEveryCourse(REAL_COURSE);
  if (every.kind === "root-failure") throw every.error;
  const found: BugHuntLesson[] = [];
  for (const listed of every.courses) {
    if (listed.kind === "course-failure") throw listed.error;
    for (const lesson of listed.lessons.all()) {
      for (const check of lesson.commandChecks) {
        if (check.bugHunt === undefined) continue;
        if (lesson.workspace === null) throw new Error(`${lesson.lessonId} has no workspace`);
        found.push({
          lessonId: lesson.lessonId,
          lessonDir: lesson.lessonDir,
          starter: lesson.workspace.starter,
          bugHunt: check.bugHunt,
        });
      }
    }
  }
  return found;
}

const lessons = await bugHuntLessons();
// At load, not in beforeAll: vitest reports every test of a file whose beforeAll throws as skipped, and the
// file must fail without a skipped test when no interpreter qualifies.
const python = resolveTestPython();

describe("the repo course's bug-hunt lessons", () => {
  it("include the 00/04 context-planning lesson", () => {
    expect(lessons.map((lesson) => lesson.lessonId)).toContain("intro-context-planning");
  });

  it.each(lessons)(
    "$lessonId: the key converts, the reference passes and the starter is a format error",
    async ({ lessonDir, starter, bugHunt }) => {
      const key = await readGradingKey(REAL_COURSE, lessonDir, bugHunt);
      const reference = await readFile(
        join(REAL_COURSE, lessonDir, "checks/reference/findings.json"),
      );
      const starterFindings = await readFile(
        join(REAL_COURSE, lessonDir, starter, "findings.json"),
      );

      const passed = await runGrader(python, { key, findings: reference });
      const refused = await runGrader(python, { key, findings: starterFindings });

      expect(passed).toEqual({ status: 0, stdout: `${PASS_LINE}\n`, stderr: "" });
      expect(refused).toEqual({
        status: 3,
        stdout: `${HEADER}\n${EMPTY_ARRAY_LINE}\n`,
        stderr: "",
      });
    },
  );
});
