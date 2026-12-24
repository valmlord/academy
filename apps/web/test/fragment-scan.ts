import { htmlEscapeJsonString } from "next/dist/shared/lib/htmlescape";
import { Fragment, isValidElement } from "react";
import { moduleHeadingId } from "@/components/catalog/fragment-focus";
import { Sources } from "@/components/lesson/sources";
import { CopyButton } from "@/components/markdown/copy-button";
import { sectionsOf } from "@/components/markdown/headings";
import { LessonMarkdown } from "@/components/markdown/lesson-markdown";
import { ScrollableCode } from "@/components/markdown/scrollable-code";
import { durationLabel, nextLessonTitle, stepTitle } from "@/lib/copy";
import type { ListedCourseRead } from "@/lib/course/courses";
import { courseElementId } from "@/lib/course/element-id";
import { nodeCourseFs } from "@/lib/course/node-fs";
import type { CourseTree } from "@/lib/course/read";
import { readLessonText } from "@/lib/course/text";
import {
  type DashboardCardView,
  type DashboardHomeView,
  type DashboardProjectView,
  FIRST_RUN_PROGRESS,
  findLesson,
  type LessonView,
  type ModuleView,
  type MyCourseRow,
  toCourseProgram,
  toDashboardHome,
  toLessonView,
  toModuleViews,
  toMyCourseRows,
} from "@/lib/course/view";
import { toStepRailView } from "@/lib/lesson-steps/rail-view";
import { hasStep, lessonSteps, type StepSet } from "@/lib/lesson-steps/steps";
import type { CheckMarksRead } from "@/lib/progress/check-marks";
import { catalogPath, lessonPath, lessonStepPath, moduleAnchorPath } from "@/lib/routes";
import type { FragmentScanner } from "../e2e/leak-fragments";

// The strings the lesson, catalog, dashboard and my courses pages serve from learner text, produced by the pages' own
// code, so that a unit test can scan them for grader fragments in every form a served body holds them. A
// flight payload holds each string as its own JSON value, so each string is encoded and scanned on its own:
// escaping a whole file would join a fence line's newline onto the code's first line, a run no page serves.

export type ServedForm = "raw" | "json" | "html-inline-flight";

/**
 * raw: SSR HTML text and RSC `T` rows (long strings are written unescaped; HTML entities are bounded by `&`
 * and `;`, which no fragment holds). json: an RSC row. html-inline-flight: the document's
 * `self.__next_f.push` scripts, escaped by Next's own function. A short string is JSON-escaped twice there,
 * but the second pass only puts a backslash before a backslash or quote and quotes at the ends, none of them
 * a run character next to a run character, so the runs and one inline form cover both nestings.
 */
export const SERVED_FORMS: readonly ServedForm[] = ["raw", "json", "html-inline-flight"];

function encoded(text: string, form: ServedForm): string {
  switch (form) {
    case "raw":
      return text;
    case "json":
      return JSON.stringify(text);
    case "html-inline-flight":
      return htmlEscapeJsonString(JSON.stringify(text));
  }
}

/** The walk met a value React Flight writes in a way the walk does not model. */
export class UnsupportedServedNodeError extends Error {
  constructor(value: string) {
    super(
      `servedStrings cannot tell what React Flight writes for ${value}; the walk must learn this value`,
    );
    this.name = "UnsupportedServedNodeError";
  }
}

/** "use client" components: React serializes their props instead of calling them. */
const CLIENT_COMPONENTS: ReadonlySet<unknown> = new Set<unknown>([CopyButton, ScrollableCode]);

// Flight writes what these methods return or yield instead of the object's own fields.
const SERIALIZING_METHODS: readonly PropertyKey[] = [
  "toJSON",
  "then",
  Symbol.iterator,
  Symbol.asyncIterator,
];

function describeElementType(type: unknown): string {
  if (typeof type === "function") return `element type function ${type.name || "(anonymous)"}`;
  if (typeof type === "symbol") return `element type ${type.description ?? "symbol"}`;
  if (typeof type === "object" && type !== null && "$$typeof" in type) {
    const tag: unknown = type.$$typeof;
    if (typeof tag === "symbol") return `element type ${tag.description ?? "symbol"}`;
  }
  return `element type of typeof ${typeof type}`;
}

function describeObject(value: object): string {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === null) return "an object with a null prototype";
  const name: unknown = Reflect.get(value, "constructor");
  return typeof name === "function" && name.name !== ""
    ? `an object of ${name.name}`
    : "an object with an unnamed constructor";
}

function plainEntryStrings(value: object): string[] {
  return Object.entries(value).flatMap(([key, entry]) => [key, ...servedStrings(entry)]);
}

function elementStrings(element: { type: unknown; props: unknown; key: string | null }): string[] {
  const keyStrings = element.key === null ? [] : [element.key];
  const { type, props } = element;
  if (typeof props !== "object" || props === null) {
    throw new UnsupportedServedNodeError(`${describeElementType(type)} without a props object`);
  }
  if (typeof type === "string") return [...keyStrings, type, ...plainEntryStrings(props)];
  if (type === Fragment || CLIENT_COMPONENTS.has(type)) {
    return [...keyStrings, ...plainEntryStrings(props)];
  }
  if (typeof type === "function") {
    // A server component: Flight writes what it renders, not its props.
    const rendered: unknown = Reflect.apply(type, undefined, [props]);
    return [...keyStrings, ...servedStrings(rendered)];
  }
  throw new UnsupportedServedNodeError(describeElementType(type));
}

function objectStrings(value: object): string[] {
  for (const method of SERIALIZING_METHODS) {
    if (typeof Reflect.get(value, method) === "function") {
      throw new UnsupportedServedNodeError(
        `${describeObject(value)} with a ${String(method)} method`,
      );
    }
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new UnsupportedServedNodeError(describeObject(value));
  }
  return plainEntryStrings(value);
}

/**
 * Every string React Flight writes for `value` as page data: strings, numbers, element keys, host types and
 * property names. A value it writes some other way (a non-plain object, a method-written object, a function,
 * a symbol, a bigint, an unknown element type) throws, so a value the walk does not know is never a clean scan.
 */
export function servedStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "number") return [String(value)];
  if (typeof value === "boolean" || value === null || value === undefined) return [];
  if (typeof value !== "object") {
    const name = typeof value === "function" ? ` ${value.name || "(anonymous)"}` : "";
    throw new UnsupportedServedNodeError(`a ${typeof value}${name}`);
  }
  if (Array.isArray(value)) return value.flatMap(servedStrings);
  if (isValidElement(value)) return elementStrings(value);
  return objectStrings(value);
}

export interface LearnerText {
  courseId: string;
  lessonId: string | null;
  /** The course-root-relative Markdown file, or the view or page the strings come from. */
  source: string;
  strings: string[];
}

/** The catalog lists a lesson that findLesson does not find; the two must pick the same lessons. */
class CatalogLessonNotFoundError extends Error {
  constructor(courseId: string, lessonId: string) {
    super(`course ${courseId}: catalog lesson ${lessonId} is not a visible lesson`);
    this.name = "CatalogLessonNotFoundError";
  }
}

// The wiring below copies only which helper or component a page applies to which field. Its inventory was built with
// `rg '\$\{'` and the copy.ts helpers over app/ and components/ (non-test files); a string a page newly
// composes from learner text is missed here until it is added. e2e (leak.spec.ts) scans the HTML, JavaScript,
// JSON, plain text, RSC and server action bodies the pages receive (its TEXT_TYPE and route). Since #205 it
// visits the practice step without JavaScript, so the bodies a JS-on learner receives there after load are not
// scanned: server action answers such as the environment peek and start, terminal open, agent-key status, idle
// read and check-state reads. The check-run event stream, terminal socket frames and CSS are not scanned on any
// page (before #205 too).

const NO_MARKS: CheckMarksRead = { kind: "failed" };

// The module dialogs' links, which the browser builds from the module views.
function dialogLinks(courseId: string, modules: readonly ModuleView[]): string[] {
  return modules.flatMap((module) =>
    module.lessons.flatMap((lesson) => [
      lessonPath(courseId, lesson.id),
      ...(lesson.quiz === null ? [] : [lessonStepPath(courseId, lesson.id, "quiz")]),
      ...(lesson.practice === null ? [] : [lessonStepPath(courseId, lesson.id, "practice")]),
    ]),
  );
}

function catalogPageStrings(courseId: string, modules: readonly ModuleView[]): string[] {
  return [
    courseElementId(courseId, "line"),
    ...modules.map((module) => moduleHeadingId(module.id)),
    ...dialogLinks(courseId, modules),
  ];
}

// The rail rows of the lesson's module, each a title and its bare URL. Marks and statuses are fixed
// copy, so first-run progress and no check state give the same learner strings as any other read.
function railStrings(tree: CourseTree, lessonId: string): string[] {
  const rail = toStepRailView({
    tree,
    lessonId,
    step: "theory",
    progress: FIRST_RUN_PROGRESS,
    checkState: null,
  });
  return rail.lessons.flatMap((row) => [`${row.number}. ${row.title}`, row.href]);
}

function lessonPageStrings(tree: CourseTree, lesson: LessonView, steps: StepSet): string[] {
  return [
    catalogPath(lesson.courseId),
    moduleAnchorPath(lesson.courseId, lesson.module.id),
    durationLabel(lesson.estimatedMinutes),
    // The theory step's h1 and `<title>`, its URL and the lesson crumb's bare URL.
    stepTitle("theory", lesson.title),
    lessonStepPath(lesson.courseId, lesson.id, "theory"),
    lessonPath(lesson.courseId, lesson.id),
    // The quiz step's h1, `<title>` and URL.
    ...(hasStep(steps, "quiz")
      ? [stepTitle("quiz", lesson.title), lessonStepPath(lesson.courseId, lesson.id, "quiz")]
      : []),
    // The practice step's h1, `<title>` and URL.
    ...(hasStep(steps, "practice")
      ? [
          stepTitle("practice", lesson.title),
          lessonStepPath(lesson.courseId, lesson.id, "practice"),
        ]
      : []),
    ...railStrings(tree, lesson.id),
    ...lesson.prerequisites.map((prerequisite) => lessonPath(lesson.courseId, prerequisite.id)),
    ...servedStrings(Sources({ sources: lesson.sources })),
  ];
}

async function lessonTexts(
  tree: CourseTree,
  root: string,
  lessonId: string,
): Promise<LearnerText[]> {
  const found = findLesson(tree, lessonId);
  if (found === undefined) throw new CatalogLessonNotFoundError(tree.id, lessonId);
  const lesson = toLessonView(tree, found);
  const { dir } = found.node;
  const theory = await readLessonText(nodeCourseFs, root, dir, "theory");
  const task = await readLessonText(nodeCourseFs, root, dir, "task");
  const at = { courseId: tree.id, lessonId };
  return [
    { ...at, source: "lesson view", strings: servedStrings(lesson) },
    {
      ...at,
      source: "lesson page",
      strings: lessonPageStrings(tree, lesson, lessonSteps(found.node.lesson)),
    },
    {
      ...at,
      source: `${dir}/theory.md`,
      strings: [
        ...servedStrings(sectionsOf(theory)),
        ...servedStrings(LessonMarkdown({ markdown: theory, kind: "theory" })),
      ],
    },
    {
      ...at,
      source: `${dir}/task.md`,
      strings: servedStrings(LessonMarkdown({ markdown: task, kind: "task" })),
    },
  ];
}

function cardPageStrings(card: DashboardCardView, project: DashboardProjectView | null): string[] {
  return [
    ...(card.kind === "next"
      ? [nextLessonTitle(card.lesson.title), lessonPath(card.courseId, card.lesson.id)]
      : [catalogPath(card.courseId)]),
    ...(project === null ? [] : [lessonPath(project.courseId, project.lessonId)]),
  ];
}

function dashboardTexts(home: DashboardHomeView): LearnerText[] {
  if (home.kind !== "course") return [];
  const { card, project, groups } = home;
  const texts: LearnerText[] = [];
  if (card !== null) {
    const at = { courseId: card.courseId, lessonId: null };
    texts.push({ ...at, source: "dashboard view", strings: servedStrings([card, project]) });
    texts.push({ ...at, source: "dashboard page", strings: cardPageStrings(card, project) });
  }
  for (const group of groups) {
    const at = { courseId: group.courseId, lessonId: null };
    texts.push({ ...at, source: "dashboard view", strings: servedStrings(group) });
    if ("isUnreadable" in group) continue;
    texts.push({
      ...at,
      source: "dashboard page",
      strings: dialogLinks(group.courseId, group.modules),
    });
  }
  return texts;
}

function myCoursesTexts(rows: MyCourseRow[]): LearnerText[] {
  return rows.map((row) => ({
    courseId: row.id,
    lessonId: null,
    source: "my courses page",
    strings:
      row.kind === "course"
        ? [catalogPath(row.id), courseElementId(row.id, "line")]
        : [catalogPath(row.id)],
  }));
}

// The page lists courses in plain-string directory order, and a readable course's id is its directory name.
function byId(left: CourseTree, right: CourseTree): number {
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/** The learner strings the pages serve for `trees`, read from `root`. */
export async function servedLearnerTexts(
  trees: readonly CourseTree[],
  root: string,
): Promise<LearnerText[]> {
  const texts: LearnerText[] = [];
  for (const tree of trees) {
    const view = toCourseProgram(tree, FIRST_RUN_PROGRESS);
    // A step's dot is one of three fixed words, so no marks give the same learner strings as any other read.
    const modules = toModuleViews(tree, FIRST_RUN_PROGRESS, NO_MARKS, new Set());
    const at = { courseId: tree.id, lessonId: null };
    texts.push({ ...at, source: "catalog view", strings: servedStrings([view, modules]) });
    texts.push({ ...at, source: "catalog page", strings: catalogPageStrings(tree.id, modules) });
    for (const lesson of view.modules.flatMap((module) => module.lessons)) {
      texts.push(...(await lessonTexts(tree, root, lesson.id)));
    }
  }
  // Which course the dashboard's cards show depends on every course and their order, so the dashboard and my courses
  // are built once over all trees, as the pages do.
  const reads = [...trees].sort(byId).map((tree): ListedCourseRead => ({ kind: "course", tree }));
  texts.push(...dashboardTexts(toDashboardHome(reads, FIRST_RUN_PROGRESS, NO_MARKS, new Set())));
  texts.push(...myCoursesTexts(toMyCourseRows(reads, FIRST_RUN_PROGRESS)));
  return texts;
}

export interface ServedFragment {
  courseId: string;
  lessonId: string | null;
  source: string;
  form: ServedForm;
  fragment: string;
}

/** Every fragment `scanner` finds in each string of `texts` in each served form, each finding once. */
export function findServedFragments(
  scanner: FragmentScanner,
  texts: readonly LearnerText[],
): ServedFragment[] {
  const found: ServedFragment[] = [];
  // The code string and the CopyButton text are the same string, so a hit in one is a hit in both.
  const seen = new Set<string>();
  for (const { courseId, lessonId, source, strings } of texts) {
    for (const text of strings) {
      for (const form of SERVED_FORMS) {
        for (const fragment of scanner.scan(encoded(text, form))) {
          const identity = JSON.stringify([courseId, lessonId, source, form, fragment]);
          if (seen.has(identity)) continue;
          seen.add(identity);
          found.push({ courseId, lessonId, source, form, fragment });
        }
      }
    }
  }
  return found;
}

export function describeServedFragment(found: ServedFragment): string {
  const lesson = found.lessonId === null ? "" : `, lesson ${found.lessonId}`;
  return `${found.source} (course ${found.courseId}${lesson}) [${found.form}]: ${found.fragment}`;
}
