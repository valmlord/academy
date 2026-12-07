// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MaintenanceMarkers } from "./maintenance";

const KEY = { userId: "user-1", courseId: "course-1", lessonId: "lesson-1" };

describe("MaintenanceMarkers", () => {
  it("U-mk-1 keeps a lesson marked until every overlapping restart or reset released it", () => {
    const markers = new MaintenanceMarkers();
    const releaseFirst = markers.begin(KEY);
    const releaseSecond = markers.begin(KEY);

    releaseFirst();
    releaseFirst();
    const isSetAfterFirst = markers.isSet(KEY);
    releaseSecond();

    expect(isSetAfterFirst).toBe(true);
    expect(markers.isSet(KEY)).toBe(false);
  });

  it("U-mk-2 marks only the lesson it was given", () => {
    const markers = new MaintenanceMarkers();

    markers.begin({ userId: "user-1", courseId: "ab", lessonId: "c" });

    expect(markers.isSet({ userId: "user-1", courseId: "ab", lessonId: "c" })).toBe(true);
    expect(markers.isSet({ userId: "user-1", courseId: "a", lessonId: "bc" })).toBe(false);
    expect(markers.isSet({ userId: "user-2", courseId: "ab", lessonId: "c" })).toBe(false);
    expect(markers.isSet({ userId: "user-1", courseId: "ab", lessonId: "d" })).toBe(false);
  });
});
