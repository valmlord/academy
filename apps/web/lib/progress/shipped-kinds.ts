import type { Check } from "@academy/lesson-schema/schema";

export type CheckKind = Check["kind"];

/**
 * The check kinds whose runner has shipped, so their checks are counted (ADR-0007 as amended by #101,
 * rule 1). Each runner issue (#36 quiz, #37 rubric, #39 hidden-task, #75 bug-hunt) added its kind
 * in its own PR, so since #39 every kind of the lesson contract is listed; a kind the contract gains
 * later is listed only with its runner, because a kind listed before its runner exists would be
 * counted but never run, so its lessons could never complete. Code, not an env var, because shipping
 * a runner is a code change and a variable could declare a kind counted with no runner in the image.
 */
export const SHIPPED_CHECK_KINDS: ReadonlySet<CheckKind> = new Set<CheckKind>([
  "command",
  "bug-hunt",
  "rubric",
  "quiz",
  "hidden-task",
]);

export interface CheckKindTraits {
  spendsTokens: boolean;
  /**
   * Whether the kind's checks join a "Проверить" run. A quiz is answered in its own tab and graded by its
   * own send, so it never joins a run and its records are never a run's baseline (ADR-0007 as amended by
   * #36).
   */
  isRun: boolean;
}

/**
 * Per-kind facts the panel needs before a run. A Record over the union, so a new kind in the lesson
 * contract is a type error here until someone decides its traits.
 */
export const CHECK_KIND_TRAITS: Readonly<Record<CheckKind, CheckKindTraits>> = {
  quiz: { spendsTokens: false, isRun: false },
  command: { spendsTokens: false, isRun: true },
  rubric: { spendsTokens: true, isRun: true },
  "hidden-task": { spendsTokens: true, isRun: true },
  "bug-hunt": { spendsTokens: false, isRun: true },
};
