import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearStepChangeMark,
  type RouterTransitionType,
  recordTransitionStart,
  runAsTraversal,
  subscribeTransitionStarts,
  takeStepChangeMark,
} from "./router-transition-log";

const ORIGIN = "http://localhost";
const LESSON = "/courses/c/lessons/l";
const OTHER_LESSON = "/courses/c/lessons/m";

function start(from: string, to: string, type: RouterTransitionType): void {
  recordTransitionStart(to, type, `${ORIGIN}${from}`);
}

afterEach(() => {
  clearStepChangeMark();
});

describe("the step change mark", () => {
  it.each<[string, string, string, RouterTransitionType]>([
    ["a push from a step to the next step", `${LESSON}/theory`, `${LESSON}/quiz`, "push"],
    ["a replace from a step to a step", `${LESSON}/quiz`, `${LESSON}/theory`, "replace"],
    ["a link from a step to the URL it shows", `${LESSON}/theory`, `${LESSON}/theory`, "push"],
    [
      "a link from a step to another lesson's step",
      `${LESSON}/quiz`,
      `${OTHER_LESSON}/theory`,
      "push",
    ],
  ])("is set by %s and taken on its target", (_, from, to, type) => {
    start(from, to, type);

    expect(takeStepChangeMark(to)).toBe(true);
  });

  it("is taken once per step change", () => {
    start(`${LESSON}/theory`, `${LESSON}/quiz`, "push");
    takeStepChangeMark(`${LESSON}/quiz`);

    expect(takeStepChangeMark(`${LESSON}/quiz`)).toBe(false);
  });

  it("is kept across the redirect leg of a link to the lesson's bare URL and taken on the step it reaches", () => {
    start(`${LESSON}/practice`, LESSON, "push");
    start(LESSON, `${LESSON}/practice`, "replace");

    expect(takeStepChangeMark(`${LESSON}/practice`)).toBe(true);
  });

  it("is taken on any step of the lesson whose bare URL a rail link opened", () => {
    start(`${LESSON}/theory`, OTHER_LESSON, "push");
    start(OTHER_LESSON, `${OTHER_LESSON}/quiz`, "replace");

    expect(takeStepChangeMark(`${OTHER_LESSON}/quiz`)).toBe(true);
  });

  it("stays for its own page when another page asks for it", () => {
    start(`${LESSON}/theory`, `${LESSON}/quiz`, "push");

    expect(takeStepChangeMark(`${LESSON}/theory`)).toBe(false);
    expect(takeStepChangeMark(`${LESSON}/quiz`)).toBe(true);
  });

  it.each<[string, string, string, RouterTransitionType]>([
    ["Back or Forward between steps", `${LESSON}/quiz`, `${LESSON}/theory`, "traverse"],
    ["a link from a frame page to a lesson", "/courses/c", LESSON, "push"],
    ["a link from a step to the course page", `${LESSON}/theory`, "/courses/c", "push"],
    [
      "a replace from a bare URL to another lesson's step",
      LESSON,
      `${OTHER_LESSON}/theory`,
      "replace",
    ],
  ])("is cleared by %s", (_, from, to, type) => {
    start(`${LESSON}/theory`, `${LESSON}/quiz`, "push");

    start(from, to, type);

    expect(takeStepChangeMark(to)).toBe(false);
    expect(takeStepChangeMark(`${LESSON}/quiz`)).toBe(false);
  });

  it("stays clear through the redirect leg of a link from a frame page", () => {
    start("/", LESSON, "push");
    start(LESSON, `${LESSON}/theory`, "replace");

    expect(takeStepChangeMark(`${LESSON}/theory`)).toBe(false);
  });
});

describe("the transition starts", () => {
  it("reach each subscriber with the target pathname, the type and the pathname left, until it unsubscribes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTransitionStarts(listener);

    recordTransitionStart("/courses/c?tab=x#y", "push", `${ORIGIN}${LESSON}/theory?a=1`);
    unsubscribe();
    recordTransitionStart("/courses/d", "push", `${ORIGIN}/courses/c`);

    expect(listener.mock.calls).toEqual([
      [{ pathname: "/courses/c", type: "push", currentPathname: `${LESSON}/theory` }],
    ]);
  });
});

describe("a navigation run as a traversal", () => {
  it("records a replace run as a traversal as traverse and sets no step mark", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTransitionStarts(listener);

    runAsTraversal(() => {
      recordTransitionStart(`${LESSON}/theory`, "replace", `${ORIGIN}${LESSON}/theory`);
    });
    unsubscribe();

    expect(listener.mock.calls).toEqual([
      [{ pathname: `${LESSON}/theory`, type: "traverse", currentPathname: `${LESSON}/theory` }],
    ]);
    expect(takeStepChangeMark(`${LESSON}/theory`)).toBe(false);
  });

  it("records the start after a traversal run with its own type", () => {
    runAsTraversal(() => {});

    start(`${LESSON}/theory`, `${LESSON}/quiz`, "push");

    expect(takeStepChangeMark(`${LESSON}/quiz`)).toBe(true);
  });
});
