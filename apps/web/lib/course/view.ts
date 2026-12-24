import type { Lesson } from "@academy/lesson-schema/schema";
import { type StepDots, stepDots } from "../lesson-steps/step-dots";
import type { CheckMarksRead } from "../progress/check-marks";
import { countedCheckCount, type LessonOutcome, storedOutcome } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import type { CourseList, ListedCourseRead } from "./courses";
import type { CourseTree, LessonNode, ModuleNode } from "./read";

// View models are built field by field from the parsed tree (ADR-0009 item 3): they never carry checks,
// workspace, file names or directory paths, because everything a page renders can reach the browser.
// The dashboard, my courses and the course page read the learner's stored progress; while that read fails their
// views hold no count, no module dot and no next marker.
// Progress counts only visible lessons with at least one counted check, and only such a lesson can be next
// (ADR-0007 rule 8 as amended by #101, D6): a lesson with nothing to check can never be finished, so it would
// hold the course bar below 100% for ever. The module dialogs still list those lessons.

export type LessonType = Lesson["type"];

export interface CourseIdentity {
  id: string;
  title: string;
}

export interface LessonLink {
  id: string;
  title: string;
}

/**
 * The course line ("Module and course lines"): the bar's count, or one line with no bar. The two content facts
 * (no visible lesson, no counted lesson) show whatever the progress read did; the count needs the read.
 */
export type CourseLineView =
  | { kind: "count"; passed: number; total: number }
  | { kind: "no-counted" }
  | { kind: "no-visible" }
  | { kind: "progress-unavailable" };

/** A module's count over its counted lessons with the caption for the uncounted ones, or the caption alone. */
export type ModuleLineView =
  | { kind: "count"; passed: number; total: number; uncounted: number }
  | { kind: "uncounted"; uncounted: number };

export interface LessonLineView {
  id: string;
  number: string;
  title: string;
  estimatedMinutes: number;
  /** The stored outcome (ADR-0007 rule 8); null while progress cannot be read. */
  status: LessonOutcome | null;
  /** The rule-8 next lesson of the course; false while progress cannot be read. */
  isNext: boolean;
  /** The prerequisite note's links (catalog AC5); empty when no note shows. */
  prerequisites: LessonLink[];
}

export interface CourseModuleView {
  id: string;
  number: string;
  title: string;
  outcomes: string[];
  /** Null while progress cannot be read and for a module with no visible lesson. */
  line: ModuleLineView | null;
  lessons: LessonLineView[];
}

/** One course for the course page. */
export interface CourseProgramView {
  id: string;
  title: string;
  description: string;
  line: CourseLineView;
  modules: CourseModuleView[];
}

/** A lesson of the module dialog; its dots are null for a step the lesson does not have. */
export interface ModuleLessonView extends StepDots {
  id: string;
  title: string;
}

/** One module of "Программа обучения" with its dialog (reference-structure.md A764-4, A764-12). */
export interface ModuleView {
  id: string;
  title: string;
  isProject: boolean;
  /** Null for a module with no counted lesson and while progress cannot be read. */
  dot: "empty" | "half" | "full" | null;
  /** The visible lessons; empty for a module still being prepared. */
  lessons: ModuleLessonView[];
  /** The lesson the dialog's arrow marks: the open one on a lesson step, elsewhere the course's next one. */
  marker: { kind: "current" | "next"; lessonId: string } | null;
}

/** Completed counted lessons of all counted lessons (ADR-0007 rule 8). */
export interface ProgressCount {
  passed: number;
  total: number;
}

export interface NextLessonView {
  id: string;
  title: string;
  moduleTitle: string;
  firstOutcome: string;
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

/**
 * Card 1: a course's next lesson, or the end Card when no course has one. `count` is null while progress cannot be
 * read.
 */
export type DashboardCardView =
  | { kind: "next"; courseId: string; lesson: NextLessonView; count: ProgressCount | null }
  | {
      kind: "end";
      courseId: string;
      courseTitle: string;
      isAllPassed: boolean;
      count: ProgressCount;
    };

/** Card 2: the project module of Card 1's course, and the lesson it opens. */
export interface DashboardProjectView {
  courseId: string;
  lessonId: string;
  title: string;
  /** Null while progress cannot be read and for a project with no counted lesson. */
  state: (ProgressCount & { dot: NonNullable<ModuleView["dot"]> }) | null;
}

/** One course of "Программа обучения"; a course that cannot be read keeps its place with its name. */
export type ProgramGroupView =
  | { courseId: string; title: string; modules: ModuleView[] }
  | { courseId: string; title: string; isUnreadable: true };

/** The dashboard: its cards and every listed course's modules, or why there are none. */
export type DashboardHomeView =
  | { kind: "course-error" }
  | { kind: "no-lessons" }
  | {
      kind: "course";
      card: DashboardCardView | null;
      project: DashboardProjectView | null;
      groups: ProgramGroupView[];
    };

/** A row of my courses (Q2): a readable course with its line, or a course that failed, named as the frame names it. */
export type MyCourseRow =
  | { kind: "course"; id: string; title: string; line: CourseLineView }
  | { kind: "error"; id: string; name: string };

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

/** Every visible lesson in course order. For server code only: the nodes hold the checks. */
export function visibleLessonsOf(tree: CourseTree): FoundLesson[] {
  return tree.modules.flatMap((module) =>
    visibleLessons(module).map((node): FoundLesson => ({ module, node })),
  );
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

export const NO_LESSON_STATUSES: LessonStatuses = new Map();
/** A read that found no row: the first run. */
export const FIRST_RUN_PROGRESS: ProgressRead = { kind: "read", progress: new Map() };

// Dashboard AC1: a lesson whose stored outcome is passed or not passed is finished, and never the next one.
function isLessonFinished(statuses: LessonStatuses, lessonId: string): boolean {
  const outcome = storedOutcome(statuses.get(lessonId) ?? null);
  return outcome === "passed" || outcome === "not-passed";
}

/**
 * The next lesson is the first counted lesson in course order that is not finished.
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
    const lessons = visibleLessons(module).filter((node) => isCounted(node, shippedKinds));
    const unfinished = lessons.find((node) => !isLessonFinished(statuses, node.lesson.id));
    if (next === null && unfinished !== undefined) {
      next = {
        id: unfinished.lesson.id,
        title: unfinished.lesson.title,
        moduleTitle: module.module.title,
        firstOutcome: firstOutcomeOf(unfinished.lesson),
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

function countOf(view: DashboardView): ProgressCount {
  return { passed: view.passedLessons, total: view.totalLessons };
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
    count: countOf(view),
  };
}

/** The lesson schema requires one outcome (`Lesson.outcomes` is `.min(1)`); a tree without one is a contract break. */
export class LessonWithoutOutcomeError extends Error {
  readonly lessonId: string;

  constructor(lessonId: string) {
    super(`lesson ${lessonId} has no outcome, though the lesson schema requires one`);
    this.name = "LessonWithoutOutcomeError";
    this.lessonId = lessonId;
  }
}

function firstOutcomeOf(lesson: Lesson): string {
  const [first] = lesson.outcomes;
  if (first === undefined) throw new LessonWithoutOutcomeError(lesson.id);
  return first;
}

function statusesOf(tree: CourseTree, progress: ProgressRead): LessonStatuses | null {
  return progress.kind === "read" ? (progress.progress.get(tree.id) ?? NO_LESSON_STATUSES) : null;
}

function isCounted(node: LessonNode, shippedKinds: ReadonlySet<CheckKind>): boolean {
  return countedCheckCount(node.lesson, shippedKinds) >= 1;
}

function hasVisibleLesson(tree: CourseTree): boolean {
  return tree.modules.some((module) => visibleLessons(module).length > 0);
}

// "Module and course lines": the content facts first, so a course with nothing to count reads the same whether the
// progress read worked or not; the count only over a read.
function toCourseLine(
  tree: CourseTree,
  statuses: LessonStatuses | null,
  shippedKinds: ReadonlySet<CheckKind>,
): CourseLineView {
  if (!hasVisibleLesson(tree)) return { kind: "no-visible" };
  const view = toDashboardView(tree, statuses ?? NO_LESSON_STATUSES, shippedKinds);
  if (view.totalLessons === 0) return { kind: "no-counted" };
  if (statuses === null) return { kind: "progress-unavailable" };
  return { kind: "count", passed: view.passedLessons, total: view.totalLessons };
}

// #351 items 1 and 4: the count is over counted lessons only, as the course line's (a stored completion of an
// uncounted lesson counts nowhere), and the caption names the visible lessons with no counted check.
function toModuleLine(
  module: ModuleNode,
  statuses: LessonStatuses,
  shippedKinds: ReadonlySet<CheckKind>,
): ModuleLineView | null {
  const visible = visibleLessons(module);
  if (visible.length === 0) return null;
  const counted = visible.filter((node) => isCounted(node, shippedKinds));
  const uncounted = visible.length - counted.length;
  if (counted.length === 0) return { kind: "uncounted", uncounted };
  const passed = counted.filter((node) => statuses.get(node.lesson.id) === "completed").length;
  return { kind: "count", passed, total: counted.length, uncounted };
}

/**
 * Catalog AC5 (F6.1 "From #525", Q4): the note lists every visible prerequisite not passed, and shows when the lesson
 * is the next one, or when a missing prerequisite is not the lesson directly above. "Above" is the previous visible
 * lesson in course order across module boundaries, so the first lesson of a module after the last one of the module
 * before it needs no note for it.
 */
function noteLinks(
  lesson: Lesson,
  isNext: boolean,
  aboveId: string | undefined,
  titles: Map<string, string>,
  statuses: LessonStatuses,
): LessonLink[] {
  const missing = prerequisiteLinks(lesson, titles).filter(
    (link) => storedOutcome(statuses.get(link.id) ?? null) !== "passed",
  );
  if (missing.length === 0) return [];
  return isNext || missing.some((link) => link.id !== aboveId) ? missing : [];
}

/** The course's project: the first module where more than half of the visible lessons are of type `project` (A764-11). */
export function projectModuleOf(tree: CourseTree): ModuleNode | undefined {
  return tree.modules.find((module) => {
    const lessons = visibleLessons(module);
    return lessons.filter((node) => node.lesson.type === "project").length * 2 > lessons.length;
  });
}

function moduleDotOf(
  module: ModuleNode,
  statuses: LessonStatuses,
  shippedKinds: ReadonlySet<CheckKind>,
): ModuleView["dot"] {
  const counted = visibleLessons(module).filter((node) => isCounted(node, shippedKinds));
  if (counted.length === 0) return null;
  if (counted.every((node) => statuses.get(node.lesson.id) === "completed")) return "full";
  return counted.some((node) => statuses.has(node.lesson.id)) ? "half" : "empty";
}

/**
 * The modules of one course for the program block and its dialogs. `closedExamDirs` is closedExams' answer. While
 * progress cannot be read there is no module dot and no marker, and the marks are left out too.
 */
export function toModuleViews(
  tree: CourseTree,
  progress: ProgressRead,
  marks: CheckMarksRead,
  closedExamDirs: ReadonlySet<string>,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): ModuleView[] {
  const statuses = statusesOf(tree, progress);
  const courseMarks =
    statuses !== null && marks.kind === "read" ? marks.marks.get(tree.id) : undefined;
  const nextId =
    statuses === null ? undefined : toDashboardView(tree, statuses, shippedKinds).next?.id;
  const projectModule = projectModuleOf(tree);
  return tree.modules.map((module): ModuleView => {
    const lessons = visibleLessons(module).map(
      ({ dir, lesson }): ModuleLessonView => ({
        id: lesson.id,
        title: lesson.title,
        ...stepDots(
          lesson,
          courseMarks?.get(lesson.id) ?? [],
          closedExamDirs.has(dir),
          shippedKinds,
        ),
      }),
    );
    return {
      id: module.module.id,
      title: module.module.title,
      isProject: module === projectModule,
      dot: statuses === null ? null : moduleDotOf(module, statuses, shippedKinds),
      lessons,
      marker:
        nextId !== undefined && lessons.some((lesson) => lesson.id === nextId)
          ? { kind: "next", lessonId: nextId }
          : null,
    };
  });
}

export function toCourseProgram(
  tree: CourseTree,
  progress: ProgressRead,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): CourseProgramView {
  const statuses = statusesOf(tree, progress);
  const titles = visibleLessonTitles(tree);
  const nextId =
    statuses === null ? undefined : toDashboardView(tree, statuses, shippedKinds).next?.id;
  let aboveId: string | undefined;
  const modules = tree.modules.map((module): CourseModuleView => {
    const lessons = visibleLessons(module).map((node): LessonLineView => {
      const { lesson } = node;
      const isNext = lesson.id === nextId;
      const line: LessonLineView = {
        id: lesson.id,
        number: node.number,
        title: lesson.title,
        estimatedMinutes: lesson.estimatedMinutes,
        status: statuses === null ? null : storedOutcome(statuses.get(lesson.id) ?? null),
        isNext,
        prerequisites:
          statuses === null ? [] : noteLinks(lesson, isNext, aboveId, titles, statuses),
      };
      aboveId = lesson.id;
      return line;
    });
    return {
      id: module.module.id,
      number: module.number,
      title: module.module.title,
      outcomes: [...module.module.outcomes],
      line: statuses === null ? null : toModuleLine(module, statuses, shippedKinds),
      lessons,
    };
  });
  return {
    id: tree.id,
    title: tree.title,
    description: tree.description,
    line: toCourseLine(tree, statuses, shippedKinds),
    modules,
  };
}

/**
 * `closedExamDirs` is closedExams' answer over the readable courses. A course that cannot be read keeps its group and is
 * skipped by the cards; only when every listed course fails is the page the course error.
 */
export function toDashboardHome(
  reads: readonly ListedCourseRead[],
  progress: ProgressRead,
  marks: CheckMarksRead,
  closedExamDirs: ReadonlySet<string>,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): DashboardHomeView {
  const trees = reads.flatMap((read) => (read.kind === "course" ? [read.tree] : []));
  if (reads.length > 0 && trees.length === 0) return { kind: "course-error" };
  if (!trees.some(hasVisibleLesson)) return { kind: "no-lessons" };
  const card = cardOf(trees, progress, shippedKinds);
  const cardTree = trees.find((tree) => tree.id === card?.courseId);
  return {
    kind: "course",
    card,
    project:
      cardTree === undefined
        ? null
        : projectOf(cardTree, statusesOf(cardTree, progress), shippedKinds),
    groups: reads.map((read): ProgramGroupView => {
      if (read.kind === "course-failure") {
        const { error } = read;
        return {
          courseId: error.courseId,
          title: error.title ?? error.courseId,
          isUnreadable: true,
        };
      }
      const { tree } = read;
      return {
        courseId: tree.id,
        title: tree.title,
        modules: toModuleViews(tree, progress, marks, closedExamDirs, shippedKinds),
      };
    }),
  };
}

/**
 * Card 1's course is the first readable one in list order with a next lesson. With none, the end Card names the first
 * course that counts a lesson. While progress cannot be read every lesson counts as not started, so the Card shows
 * the first counted lesson of the first course that has one.
 */
function cardOf(
  trees: readonly CourseTree[],
  progress: ProgressRead,
  shippedKinds: ReadonlySet<CheckKind>,
): DashboardCardView | null {
  const counting: ReadableCourse[] = [];
  for (const tree of trees) {
    const statuses = statusesOf(tree, progress);
    const view = toDashboardView(tree, statuses ?? NO_LESSON_STATUSES, shippedKinds);
    if (view.totalLessons === 0) continue;
    if (view.next !== null) {
      return {
        kind: "next",
        courseId: tree.id,
        lesson: view.next,
        count: statuses === null ? null : countOf(view),
      };
    }
    counting.push({ tree, view });
  }
  return endCardOf(counting);
}

/**
 * The card opens the first counted lesson that is not finished: a lesson with nothing to check never finishes, so it
 * would hold the link for ever. With no such lesson the card opens the module's first visible one.
 */
function projectOf(
  tree: CourseTree,
  statuses: LessonStatuses | null,
  shippedKinds: ReadonlySet<CheckKind>,
): DashboardProjectView | null {
  const module = projectModuleOf(tree);
  if (module === undefined) return null;
  const lessons = visibleLessons(module);
  const countedLessons = lessons.filter((node) => isCounted(node, shippedKinds));
  const target =
    countedLessons.find(
      (node) => !isLessonFinished(statuses ?? NO_LESSON_STATUSES, node.lesson.id),
    ) ?? lessons[0];
  if (target === undefined) return null;
  const dot = statuses === null ? null : moduleDotOf(module, statuses, shippedKinds);
  return {
    courseId: tree.id,
    lessonId: target.lesson.id,
    title: module.module.title,
    state:
      statuses === null || dot === null
        ? null
        : {
            dot,
            passed: countedLessons.filter((node) => statuses.get(node.lesson.id) === "completed")
              .length,
            total: countedLessons.length,
          },
  };
}

/** Q2: one row per listed course in root order; a course that cannot be read is named by its title or its id. */
export function toMyCourseRows(
  reads: readonly ListedCourseRead[],
  progress: ProgressRead,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): MyCourseRow[] {
  return reads.map((read): MyCourseRow => {
    if (read.kind === "course-failure") {
      const { error } = read;
      return { kind: "error", id: error.courseId, name: error.title ?? error.courseId };
    }
    const { tree } = read;
    return {
      kind: "course",
      id: tree.id,
      title: tree.title,
      line: toCourseLine(tree, statusesOf(tree, progress), shippedKinds),
    };
  });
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

/** One course link of the header's courses menu and its Sheet. */
export interface FrameCourse {
  id: string;
  name: string;
}

/**
 * The frame's course links in list order (A525-8); `null` when the root cannot be read, so the header's menu and its
 * Sheet show no course (F30 error states). A course whose `course.yaml` fails is named by its id (ia.md ES10).
 */
export function toFrameCourses(list: CourseList): FrameCourse[] | null {
  if (list.kind === "root-failure") return null;
  return list.courses.map((course) => ({ id: course.id, name: course.title ?? course.id }));
}
