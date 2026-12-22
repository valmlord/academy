import type { Lesson } from "@academy/lesson-schema/schema";
import { countedCheckCount, type LessonOutcome, storedOutcome } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import type { CourseList, ListedCourseRead } from "./courses";
import type { CourseTree, LessonNode, ModuleNode } from "./read";

// View models are built field by field from the parsed tree (ADR-0009 item 3): they never carry checks,
// workspace, file names or directory paths, because everything a page renders can reach the browser.
// The dashboard and the catalog read the learner's stored progress; when that read fails the
// catalog shows no lesson status and no prerequisite note (catalog AC9).
// The dashboard counts only visible lessons with at least one counted check, and only such a lesson can be
// next (ADR-0007 rule 8 as amended by #101, D6): a lesson with nothing to check can never be finished, so
// it would hold the course bar below 100% for ever. The catalog still lists those lessons.

export type LessonType = Lesson["type"];

export interface CourseIdentity {
  id: string;
  title: string;
}

export interface LessonLink {
  id: string;
  title: string;
}

export interface CatalogLessonView {
  id: string;
  number: string;
  title: string;
  type: LessonType;
  estimatedMinutes: number;
  /** The stored outcome (ADR-0007 rule 8); null when progress cannot be read (catalog AC9). */
  status: LessonOutcome | null;
  /**
   * Visible prerequisites in `lesson.yaml` order that are not stored as completed (catalog AC5);
   * empty when progress cannot be read (AC9).
   */
  prerequisites: LessonLink[];
}

export interface CatalogModuleView {
  id: string;
  number: string;
  title: string;
  summary: string;
  outcomes: string[];
  /** Available iff the module has a visible lesson; otherwise it is shown as being prepared. */
  isAvailable: boolean;
  lessons: CatalogLessonView[];
}

export interface CatalogView {
  id: string;
  title: string;
  description: string;
  modules: CatalogModuleView[];
  isProgressUnavailable: boolean;
}

export interface NextLessonView {
  id: string;
  title: string;
  type: LessonType;
  estimatedMinutes: number;
  moduleTitle: string;
  /** Dashboard R5: the lesson has a stored row. */
  isStarted: boolean;
}

export interface DashboardModuleView {
  id: string;
  title: string;
  isAvailable: boolean;
  lessonCount: number;
  /** Completed counted lessons (ADR-0007 rule 8). */
  passedCount: number;
}

export interface DashboardView {
  courseId: string;
  next: NextLessonView | null;
  passedLessons: number;
  totalLessons: number;
  modules: DashboardModuleView[];
}

export interface CourseProgressView {
  passedLessons: number;
  totalLessons: number;
  modules: DashboardModuleView[];
}

/** The Card: a course's next lesson, or the end Card when no course has one. */
export type DashboardCardView =
  | {
      kind: "next";
      courseId: string;
      courseTitle: string;
      lesson: NextLessonView;
      isProgressUnavailable: boolean;
    }
  | { kind: "end"; courseId: string; courseTitle: string; isAllPassed: boolean };

export type CourseBlockView =
  | {
      form: "readable";
      courseId: string;
      courseTitle: string;
      /**
       * Null in the Card course's block, when every counted lesson is finished, and while progress is
       * unavailable.
       */
      nextLesson: NextLessonView | null;
      /** Null while progress is unavailable (ES3): the block shows its heading only. */
      progress: CourseProgressView | null;
    }
  | { form: "empty"; courseId: string; courseTitle: string }
  | {
      form: "error";
      courseId: string;
      /** `CourseReadError.title`, or the course id when the failure carries no title. */
      courseName: string;
    };

export interface DashboardPageView {
  card: DashboardCardView | null;
  /** ES3: the read failed and a Card is shown; with no Card (ES4) the error is not shown. */
  isProgressUnavailable: boolean;
  /** One block per course, in list order. */
  blocks: CourseBlockView[];
}

export interface SourceView {
  title: string;
  url: string;
  checkedAt: string;
}

export interface LessonView {
  courseId: string;
  courseTitle: string;
  id: string;
  title: string;
  type: LessonType;
  estimatedMinutes: number;
  outcomes: string[];
  module: { id: string; title: string };
  prerequisites: LessonLink[];
  sources: SourceView[];
  /** ia.md FU27: the lesson has a counted check (rules.ts rule 8); a boolean, never the checks. */
  hasCountedCheck: boolean;
}

export interface FoundLesson {
  module: ModuleNode;
  node: LessonNode;
}

/** ADR-0009 item 5: a lesson is visible iff it and its module are `ready`. */
export function isLessonVisible(module: ModuleNode, node: LessonNode): boolean {
  return module.module.status === "ready" && node.lesson.status === "ready";
}

function visibleLessons(module: ModuleNode): LessonNode[] {
  return module.lessons.filter((node) => isLessonVisible(module, node));
}

function visibleLessonTitles(tree: CourseTree): Map<string, string> {
  const titles = new Map<string, string>();
  for (const module of tree.modules) {
    for (const node of visibleLessons(module)) titles.set(node.lesson.id, node.lesson.title);
  }
  return titles;
}

/** A prerequisite id that names no visible lesson is not shown (catalog AC5). */
function prerequisiteLinks(lesson: Lesson, titles: Map<string, string>): LessonLink[] {
  const links: LessonLink[] = [];
  for (const id of lesson.prerequisites) {
    const title = titles.get(id);
    if (title !== undefined) links.push({ id, title });
  }
  return links;
}

export function courseIdentity(tree: CourseTree): CourseIdentity {
  return { id: tree.id, title: tree.title };
}

export function toCatalogView(tree: CourseTree, progress: ProgressRead): CatalogView {
  const titles = visibleLessonTitles(tree);
  const statuses =
    progress.kind === "read" ? (progress.progress.get(tree.id) ?? NO_LESSON_STATUSES) : null;
  const outcomeOf = (read: LessonStatuses, id: string): LessonOutcome =>
    storedOutcome(read.get(id) ?? null);
  return {
    id: tree.id,
    title: tree.title,
    description: tree.description,
    isProgressUnavailable: statuses === null,
    modules: tree.modules.map((module) => {
      const lessons = visibleLessons(module).map(
        (node): CatalogLessonView => ({
          id: node.lesson.id,
          number: node.number,
          title: node.lesson.title,
          type: node.lesson.type,
          estimatedMinutes: node.lesson.estimatedMinutes,
          status: statuses === null ? null : outcomeOf(statuses, node.lesson.id),
          prerequisites:
            statuses === null
              ? []
              : prerequisiteLinks(node.lesson, titles).filter(
                  (link) => outcomeOf(statuses, link.id) !== "passed",
                ),
        }),
      );
      return {
        id: module.module.id,
        number: module.number,
        title: module.module.title,
        summary: module.module.summary,
        outcomes: [...module.module.outcomes],
        isAvailable: lessons.length > 0,
        lessons,
      };
    }),
  };
}

export const NO_LESSON_STATUSES: LessonStatuses = new Map();
/** A read that found no row: the first run. */
export const FIRST_RUN_PROGRESS: ProgressRead = { kind: "read", progress: new Map() };

// Dashboard AC1: a lesson whose stored outcome is passed or not passed is finished, and never the next one.
function isLessonFinished(statuses: LessonStatuses, lessonId: string): boolean {
  const outcome = storedOutcome(statuses.get(lessonId) ?? null);
  return outcome === "passed" || outcome === "not-passed";
}

/**
 * The next lesson is the first counted lesson in course order that is not finished, started iff it has a row.
 * Only counted lessons are looked up, so a row of a lesson that is not counted now counts nowhere (rule 8).
 */
export function toDashboardView(
  tree: CourseTree,
  statuses: LessonStatuses,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): DashboardView {
  let next: NextLessonView | null = null;
  let passedLessons = 0;
  let totalLessons = 0;
  const modules = tree.modules.map((module): DashboardModuleView => {
    const lessons = visibleLessons(module).filter(
      (node) => countedCheckCount(node.lesson, shippedKinds) >= 1,
    );
    const unfinished = lessons.find((node) => !isLessonFinished(statuses, node.lesson.id));
    if (next === null && unfinished !== undefined) {
      next = {
        id: unfinished.lesson.id,
        title: unfinished.lesson.title,
        type: unfinished.lesson.type,
        estimatedMinutes: unfinished.lesson.estimatedMinutes,
        moduleTitle: module.module.title,
        isStarted: statuses.has(unfinished.lesson.id),
      };
    }
    const passedCount = lessons.filter(
      (node) => statuses.get(node.lesson.id) === "completed",
    ).length;
    passedLessons += passedCount;
    totalLessons += lessons.length;
    return {
      id: module.module.id,
      title: module.module.title,
      // A module with 0 counted lessons has no status and no percentage (ADR-0007 "Dashboard"), so it is
      // shown like one being prepared rather than as "0 of 0".
      isAvailable: lessons.length > 0,
      lessonCount: lessons.length,
      passedCount,
    };
  });
  return { courseId: tree.id, next, passedLessons, totalLessons, modules };
}

type ReadableCourse = { tree: CourseTree; view: DashboardView };

function endCardOf(readable: readonly ReadableCourse[]): DashboardCardView | null {
  const [first] = readable;
  if (first === undefined) return null;
  const { tree, view } = first;
  return {
    kind: "end",
    courseId: tree.id,
    courseTitle: tree.title,
    isAllPassed: view.passedLessons === view.totalLessons,
  };
}

/**
 * The Card course is the first course in list order with a next lesson (A218-2 without an activity read). With
 * none and progress read, the end Card names the first course that counts a lesson; with none at all, no Card.
 * A block is readable iff its course counts a lesson, so no bar is drawn over 0 lessons (D12) and a course whose
 * lessons are all finished keeps its course line and rows. The Card course's block has no next-lesson link,
 * because the Card holds it. A failing read is an error block in its list place and is never the Card course.
 * When progress cannot be read (ES3) every lesson counts as not started, so the Card shows the first counted
 * lesson of the first readable course, the blocks show their headings only, and the progress error is shown
 * only beside a Card (ES4 without one).
 */
export function toDashboardPage(
  reads: readonly ListedCourseRead[],
  progress: ProgressRead,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): DashboardPageView {
  const isProgressRead = progress.kind === "read";
  let card: DashboardCardView | null = null;
  const readable: ReadableCourse[] = [];
  const blocks: CourseBlockView[] = [];
  for (const read of reads) {
    if (read.kind === "course-failure") {
      const { error } = read;
      blocks.push({
        form: "error",
        courseId: error.courseId,
        courseName: error.title ?? error.courseId,
      });
      continue;
    }
    const { tree } = read;
    const statuses = isProgressRead
      ? (progress.progress.get(tree.id) ?? NO_LESSON_STATUSES)
      : NO_LESSON_STATUSES;
    const view = toDashboardView(tree, statuses, shippedKinds);
    if (view.totalLessons === 0) {
      blocks.push({ form: "empty", courseId: tree.id, courseTitle: tree.title });
      continue;
    }
    readable.push({ tree, view });
    const { next } = view;
    const isCardCourse = card === null && next !== null;
    if (isCardCourse) {
      card = {
        kind: "next",
        courseId: tree.id,
        courseTitle: tree.title,
        lesson: next,
        isProgressUnavailable: !isProgressRead,
      };
    }
    blocks.push({
      form: "readable",
      courseId: tree.id,
      courseTitle: tree.title,
      nextLesson: isCardCourse || !isProgressRead ? null : next,
      progress: isProgressRead
        ? {
            passedLessons: view.passedLessons,
            totalLessons: view.totalLessons,
            modules: view.modules,
          }
        : null,
    });
  }
  if (card === null && isProgressRead) card = endCardOf(readable);
  return { card, isProgressUnavailable: !isProgressRead && card !== null, blocks };
}

/** A visible lesson by id; an invisible one does not exist for the learner (ADR-0009 item 5). */
export function findLesson(tree: CourseTree, lessonId: string): FoundLesson | undefined {
  for (const module of tree.modules) {
    const node = visibleLessons(module).find((candidate) => candidate.lesson.id === lessonId);
    if (node !== undefined) return { module, node };
  }
  return undefined;
}

const LINKABLE_PROTOCOLS = new Set(["http:", "https:"]);

function isLinkableUrl(url: string): boolean {
  try {
    return LINKABLE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    // An unparsable URL cannot be a link; the source is left out like a javascript: one.
    return false;
  }
}

export function toLessonView(tree: CourseTree, { module, node }: FoundLesson): LessonView {
  const { lesson } = node;
  return {
    courseId: tree.id,
    courseTitle: tree.title,
    id: lesson.id,
    title: lesson.title,
    type: lesson.type,
    estimatedMinutes: lesson.estimatedMinutes,
    outcomes: [...lesson.outcomes],
    module: { id: module.module.id, title: module.module.title },
    prerequisites: prerequisiteLinks(lesson, visibleLessonTitles(tree)),
    sources: lesson.sources
      .filter((source) => isLinkableUrl(source.url))
      .map((source) => ({ title: source.title, url: source.url, checkedAt: source.checkedAt })),
    hasCountedCheck: countedCheckCount(lesson) >= 1,
  };
}

/** One course link of the frame's sidebar and its Sheet. */
export interface FrameCourse {
  id: string;
  name: string;
}

/**
 * The frame's course links in list order (A525-8); `null` when the root cannot be read, so the frame shows its two
 * fixed links only (F30 error states). A course whose `course.yaml` fails is named by its id (ia.md ES10).
 */
export function toFrameCourses(list: CourseList): FrameCourse[] | null {
  if (list.kind === "root-failure") return null;
  return list.courses.map((course) => ({ id: course.id, name: course.title ?? course.id }));
}
