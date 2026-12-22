// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type LessonTab, shownLessonTab } from "./lesson-panels";

// LP (#409, #36, #531): the tab a lesson opens on from its `?tab=` value (AC4; ia.md deep link row
// 7). The quiz has its own step page, so `?tab=quiz` opens the theory tab like any unknown value.

interface TabRow {
  id: string;
  value: unknown;
  hasChecksTab: boolean;
  tab: LessonTab;
}

describe("shownLessonTab", () => {
  it.each<TabRow>([
    { id: "LP1", value: "checks", hasChecksTab: true, tab: "checks" },
    { id: "LP2", value: "checks", hasChecksTab: false, tab: "theory" },
    { id: "LP3", value: "task", hasChecksTab: false, tab: "task" },
    { id: "LP4", value: "theory", hasChecksTab: true, tab: "theory" },
    { id: "LP5", value: "quiz", hasChecksTab: true, tab: "theory" },
    { id: "LP6", value: undefined, hasChecksTab: true, tab: "theory" },
    { id: "LP7", value: ["checks"], hasChecksTab: true, tab: "theory" },
  ])("$id opens $tab for ?tab=$value (checks tab: $hasChecksTab)", (row) => {
    const tab = shownLessonTab(row.value, row.hasChecksTab);

    expect(tab).toBe(row.tab);
  });
});
