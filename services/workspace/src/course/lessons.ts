import { readdir } from "node:fs/promises";
import { Course, Lesson, Module } from "@academy/lesson-schema/schema";
import { BUG_HUNT_RUN, BUG_HUNT_TIMEOUT_SEC } from "../checks/bug-hunt.js";
import {
  CourseFileError,
  CourseReadError,
  CourseRootReadError,
  LessonNotFoundError,
} from "../errors.js";
import type { BugHuntAnswers } from "./answer-key.js";
import { COURSE_ROOT_NAME, fsFailureReason, readCourseFile } from "./files.js";
import { parseYamlFile } from "./yaml.js";

/** What a lesson's `workspace` block gives the service: the image and the starter path inside the lesson. */
export interface LessonWorkspace {
  image: string;
  starter: string;
}

/**
 * A check the service runs in the lesson's container: the shell text it runs and its time limit. A `kind: command`
 * check gives both; a `kind: bug-hunt` check gets the platform grader's and carries `bugHunt`.
 */
export interface CommandCheck {
  id: string;
  run: string;
  timeoutSec: number;
  bugHunt?: BugHuntAnswers;
}

/**
 * What a `kind: rubric` check gives the service: the rubric file, relative to the lesson directory,
 * and the artifact globs the mentor grades. `passScore` stays web's: the service decides no pass.
 */
export interface RubricCheck {
  id: string;
  rubric: string;
  artifacts: string[];
}

/**
 * What a `kind: hidden-task` check gives the service (#39): the task file and the verify script, both relative to the
 * lesson directory, the time limit of the whole run (agent and verify) and the agent's budget in USD.
 */
export interface HiddenTaskCheck {
  id: string;
  task: string;
  verify: string;
  timeoutSec: number;
  budgetUsd: number;
}

export interface CourseLesson {
  courseId: string;
  lessonId: string;
  /** The lesson directory relative to the course root. */
  lessonDir: string;
  /** `null` for a lesson without a workspace (HTTP 422 `lesson-has-no-workspace`). */
  workspace: LessonWorkspace | null;
  /** The lesson's command and bug-hunt checks in lesson order. */
  commandChecks: CommandCheck[];
  /** The lesson's rubric checks in lesson order, graded by the mentor (#37). A quiz is not the service's. */
  rubricChecks: RubricCheck[];
  /** The lesson's hidden-task checks in lesson order, run as an agent exec and a verify exec (#39). */
  hiddenTaskChecks: HiddenTaskCheck[];
}

/** Every lesson of the course by `(courseId, lessonId)`, so a caller tells "no such lesson" from "no workspace". */
export class CourseLessons {
  readonly #lessons = new Map<string, CourseLesson>();

  constructor(lessons: readonly CourseLesson[]) {
    for (const lesson of lessons)
      this.#lessons.set(lookupKey(lesson.courseId, lesson.lessonId), lesson);
  }

  find(courseId: string, lessonId: string): CourseLesson | undefined {
    return this.#lessons.get(lookupKey(courseId, lessonId));
  }

  /** The lesson, or `LessonNotFoundError`. */
  lesson(courseId: string, lessonId: string): CourseLesson {
    const lesson = this.find(courseId, lessonId);
    if (lesson === undefined) throw new LessonNotFoundError(courseId, lessonId);
    return lesson;
  }

  all(): CourseLesson[] {
    return [...this.#lessons.values()];
  }
}

// NUL cannot occur in a slug, so two different pairs never share a lookup key.
function lookupKey(courseId: string, lessonId: string): string {
  return `${courseId}\0${lessonId}`;
}

const COURSE_FILE = "course.yaml";

interface Schema<T> {
  safeParse(value: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: readonly { path: readonly PropertyKey[]; code: string }[] };
      };
}

async function parseFile<T>(root: string, file: string, schema: Schema<T>): Promise<T> {
  const value = parseYamlFile(await readCourseFile(root, file), file);
  const result = schema.safeParse(value);
  if (!result.success) {
    // Path and code only: a zod message can echo the input (the duplicate check id message does).
    const issue = result.error.issues[0];
    const reason =
      issue === undefined ? "schema" : `schema: ${issue.path.map(String).join(".")} ${issue.code}`;
    throw new CourseFileError(file, reason);
  }
  return result.data;
}

function commandChecksOf(lesson: Lesson): CommandCheck[] {
  const checks: CommandCheck[] = [];
  for (const check of lesson.checks) {
    if (check.kind === "command") {
      checks.push({ id: check.id, run: check.run, timeoutSec: check.timeoutSec });
    } else if (check.kind === "bug-hunt") {
      checks.push({
        id: check.id,
        run: BUG_HUNT_RUN,
        timeoutSec: BUG_HUNT_TIMEOUT_SEC,
        bugHunt: { answers: check.answers, minFound: check.minFound },
      });
    }
  }
  return checks;
}

function rubricChecksOf(lesson: Lesson): RubricCheck[] {
  const checks: RubricCheck[] = [];
  for (const check of lesson.checks) {
    if (check.kind !== "rubric") continue;
    checks.push({ id: check.id, rubric: check.rubric, artifacts: [...check.artifacts] });
  }
  return checks;
}

function hiddenTaskChecksOf(lesson: Lesson): HiddenTaskCheck[] {
  const checks: HiddenTaskCheck[] = [];
  for (const check of lesson.checks) {
    if (check.kind !== "hidden-task") continue;
    checks.push({
      id: check.id,
      task: check.task,
      verify: check.verify,
      timeoutSec: check.timeoutSec,
      budgetUsd: check.budgetUsd,
    });
  }
  return checks;
}

/**
 * The lessons of every listed module of the listed course `name`, which starts every path and is each lesson's
 * course id.
 */
async function readLessons(
  root: string,
  name: string,
  modules: readonly string[],
): Promise<CourseLessons> {
  const lessons: CourseLesson[] = [];
  const lessonIds = new Set<string>();
  for (const moduleName of modules) {
    const moduleDir = `${name}/${moduleName}`;
    const module = await parseFile(root, `${moduleDir}/module.yaml`, Module);
    for (const lessonName of module.lessons) {
      const lessonDir = `${moduleDir}/${lessonName}`;
      const file = `${lessonDir}/lesson.yaml`;
      const lesson = await parseFile(root, file, Lesson);
      if (lessonIds.has(lesson.id))
        throw new CourseFileError(file, `duplicate lesson id ${lesson.id}`);
      lessonIds.add(lesson.id);
      const workspace = lesson.workspace ?? null;
      lessons.push({
        courseId: name,
        lessonId: lesson.id,
        lessonDir,
        workspace:
          workspace === null ? null : { image: workspace.image, starter: workspace.starter },
        commandChecks: commandChecksOf(lesson),
        rubricChecks: rubricChecksOf(lesson),
        hiddenTaskChecks: hiddenTaskChecksOf(lesson),
      });
    }
  }
  return new CourseLessons(lessons);
}

/** A root that lists no real directory. */
const NO_COURSE = "no course";
/** `course.yaml`'s `id` differs from its directory's name, which is the course id. */
const ID_IS_NOT_THE_DIRECTORY_NAME = "id is not the directory name";
/** A listed directory whose name no workspace key can carry, so no file of it is opened. */
const DIRECTORY_NAME_IS_NOT_A_COURSE_ID = "directory name is not a course id";

/** One listed course: its lessons, or why it cannot be read. */
export type ListedCourse =
  | { kind: "course"; courseId: string; lessons: CourseLessons }
  | { kind: "course-failure"; courseId: string; error: CourseReadError };

/** Every course of the root, or the root's failure. */
export type EveryCourse =
  | { kind: "courses"; courses: ListedCourse[] }
  | { kind: "root-failure"; error: CourseRootReadError };

function isCourseIdForm(value: string): boolean {
  return Course.shape.id.safeParse(value).success;
}

function courseFailure(courseId: string, file: string, reason: string): ListedCourse {
  return { kind: "course-failure", courseId, error: new CourseReadError(courseId, file, reason) };
}

/**
 * The names of the real directories directly under the root, in plain string order (ADR-0009 item 6): a file or
 * a symlink at the root is no course. Throws `CourseRootReadError` when the root cannot be listed or lists none.
 */
async function listRoot(root: string): Promise<string[]> {
  let entries: { name: string; isDirectory(): boolean }[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    const reason = fsFailureReason(error);
    if (reason === undefined) throw error;
    throw new CourseRootReadError(COURSE_ROOT_NAME, reason);
  }
  const names = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (names.length === 0) throw new CourseRootReadError(COURSE_ROOT_NAME, NO_COURSE);
  return names;
}

/**
 * `name` must be an element of the root's listing, never a caller's id: every path of a course is built from
 * it. The course is read all or nothing: `course.yaml`, every listed `module.yaml`, every listed `lesson.yaml`,
 * and any failure among them fails the whole course, matching the web, which puts the whole course into its
 * error state; a reader that skipped a bad lesson would let reconcile treat that lesson's workspaces as orphans.
 */
async function readListedCourse(root: string, name: string): Promise<ListedCourse> {
  if (!isCourseIdForm(name)) {
    return courseFailure(name, COURSE_ROOT_NAME, DIRECTORY_NAME_IS_NOT_A_COURSE_ID);
  }
  try {
    const file = `${name}/${COURSE_FILE}`;
    const course = await parseFile(root, file, Course);
    // Before any module.yaml is opened, so a course claiming another course's id reads no more of itself.
    if (course.id !== name) return courseFailure(name, file, ID_IS_NOT_THE_DIRECTORY_NAME);
    return {
      kind: "course",
      courseId: name,
      lessons: await readLessons(root, name, course.modules),
    };
  } catch (error) {
    if (error instanceof CourseFileError) return courseFailure(name, error.file, error.reason);
    throw error;
  }
}

/**
 * The course a key names, or `null` when the root does not list it. An id not in the course id form opens
 * nothing, not even the listing. Throws `CourseRootReadError` for the root and `CourseReadError` for this
 * course, and opens no file of another course.
 */
export async function readCourseById(
  root: string,
  courseId: string,
): Promise<CourseLessons | null> {
  if (!isCourseIdForm(courseId)) return null;
  const name = (await listRoot(root)).find((listed) => listed === courseId);
  if (name === undefined) return null;
  const listed = await readListedCourse(root, name);
  if (listed.kind === "course-failure") throw listed.error;
  return listed.lessons;
}

/** Every course of the root in name order from one listing, each failure kept beside the readable courses. */
export async function readEveryCourse(root: string): Promise<EveryCourse> {
  let names: string[];
  try {
    names = await listRoot(root);
  } catch (error) {
    if (error instanceof CourseRootReadError) return { kind: "root-failure", error };
    throw error;
  }
  const courses: ListedCourse[] = [];
  for (const name of names) courses.push(await readListedCourse(root, name));
  return { kind: "courses", courses };
}
