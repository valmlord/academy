// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type LessonTab, shownLessonTab } from "./lesson-panels";

// LP (#409, #36): the tab a lesson opens on from its `?tab=` value (AC4; ia.md deep link row 7).

interface TabRow {
  id: string;
  value: unknown;
  hasChecksTab: boolean;
  hasQuizTab: boolean;
  tab: LessonTab;
}

describe("shownLessonTab", () => {
  it.each<TabRow>([
    { id: "LP1", value: "checks", hasChecksTab: true, hasQuizTab: false, tab: "checks" },
    { id: "LP2", value: "checks", hasChecksTab: false, hasQuizTab: true, tab: "theory" },
    { id: "LP3", value: "task", hasChecksTab: false, hasQuizTab: false, tab: "task" },
    { id: "LP4", value: "theory", hasChecksTab: true, hasQuizTab: true, tab: "theory" },
    { id: "LP5", value: "quiz", hasChecksTab: true, hasQuizTab: true, tab: "quiz" },
    { id: "LP5b", value: "quiz", hasChecksTab: true, hasQuizTab: false, tab: "theory" },
    { id: "LP6", value: undefined, hasChecksTab: true, hasQuizTab: true, tab: "theory" },
    { id: "LP7", value: ["checks"], hasChecksTab: true, hasQuizTab: false, tab: "theory" },
    { id: "LP-q2", value: "quiz", hasChecksTab: false, hasQuizTab: true, tab: "quiz" },
  ])("$id opens $tab for ?tab=$value (checks tab: $hasChecksTab, quiz tab: $hasQuizTab)", (row) => {
    const tab = shownLessonTab(row.value, row.hasChecksTab, row.hasQuizTab);

    expect(tab).toBe(row.tab);
  });
});
