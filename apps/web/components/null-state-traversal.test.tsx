import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearStepChangeMark,
  type RouterTransitionStart,
  recordTransitionStart,
  subscribeTransitionStarts,
} from "@/lib/router-transition-log";
import { NullStateTraversal } from "./null-state-traversal";

const state = vi.hoisted((): { pathname: string | null } => ({ pathname: null }));
const replace = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => state.pathname,
}));

const STEP_PATH = "/courses/c/lessons/l/theory";

afterEach(() => {
  replace.mockReset();
  state.pathname = null;
  clearStepChangeMark();
  window.history.replaceState(null, "", "/");
});

function renderOn(renderedPath: string, locationUrl: string): void {
  // Stands in for Next's replace, which calls the transition-start hook synchronously with the target and the
  // address bar's URL; the transition log itself is the real one.
  replace.mockImplementation((href: string) => {
    recordTransitionStart(href, "replace", window.location.href);
  });
  state.pathname = renderedPath;
  window.history.replaceState(null, "", locationUrl);
  render(<NullStateTraversal />);
}

function popState(historyState: unknown): void {
  window.dispatchEvent(new PopStateEvent("popstate", { state: historyState }));
}

describe("NullStateTraversal", () => {
  it("T1 replaces to the entry's URL, as a traversal, on a null state of another path", () => {
    renderOn(STEP_PATH, "/#main");
    const starts: RouterTransitionStart[] = [];
    const unsubscribe = subscribeTransitionStarts((start) => starts.push(start));

    popState(null);
    unsubscribe();

    expect(replace.mock.calls).toEqual([[`${window.location.origin}/#main`]]);
    expect(starts.map((start) => start.type)).toEqual(["traverse"]);
  });

  it("T2 does nothing on a null state of the rendered path", () => {
    renderOn("/", "/#main");

    popState(null);

    expect(replace).not.toHaveBeenCalled();
  });

  it("T3 leaves a state of Next's own to Next", () => {
    renderOn(STEP_PATH, "/#main");

    popState({ __NA: true });

    expect(replace).not.toHaveBeenCalled();
  });
});
