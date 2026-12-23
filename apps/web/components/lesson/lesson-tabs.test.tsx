import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checksHeading, checksTabLabel, taskTabLabel } from "@/lib/copy";
import type { LessonTab } from "./lesson-panels";
import { LessonTabs } from "./lesson-tabs";

const PRACTICE_URL = "/courses/c/lessons/l/practice?ref=dash#sec-2";
const PRACTICE_PATH = "/courses/c/lessons/l/practice";

const router = vi.hoisted(
  (): { searchParams: URLSearchParams | null; pathname: string | null } => ({
    searchParams: null,
    pathname: null,
  }),
);

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => router.searchParams,
  usePathname: () => router.pathname,
}));

// Null for both is what the hooks return outside a router.
beforeEach(() => {
  router.searchParams = null;
  router.pathname = null;
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

function renderTabs(initialTab: LessonTab, hasChecksTab = false): void {
  render(
    <LessonTabs
      initialTab={initialTab}
      hasChecksTab={hasChecksTab}
      quizHref={null}
      task={<p>task text</p>}
    />,
  );
}

function tabNames(): (string | null)[] {
  return screen.getAllByRole("tab").map((tab) => tab.textContent);
}

describe("LessonTabs", () => {
  it("opens the tab named by the initial prop", () => {
    renderTabs("task");

    expect(screen.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("task text");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("id", "panel-task");
  });

  it("writes ?tab=task with replaceState, keeping the other parameters and the hash", () => {
    window.history.replaceState(null, "", PRACTICE_URL);
    const lengthBefore = window.history.length;
    renderTabs("checks", true);

    fireEvent.mouseDown(screen.getByRole("tab", { name: taskTabLabel }), { button: 0 });

    expect(screen.getByRole("tabpanel")).toHaveTextContent("task text");
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l/practice?ref=dash&tab=task#sec-2",
    );
    expect(window.history.length, "history length after a tab selection").toBe(lengthBefore);
  });

  it("moves the selection with the arrow keys", async () => {
    renderTabs("checks", true);
    const checks = screen.getByRole("tab", { name: checksTabLabel });
    checks.focus();

    fireEvent.keyDown(checks, { key: "ArrowLeft" });

    // Radix moves focus in a timeout; the focus then selects the tab (automatic activation).
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    expect(window.location.search).toBe("?tab=task");
  });

  it("LT-4 lists only the task tab on a lesson without the checks tab (AC2, AC103)", () => {
    renderTabs("task");

    expect(tabNames()).toEqual([taskTabLabel]);
  });

  it("LT-5 puts the checks tab last, and selecting it writes ?tab=checks (AC17)", () => {
    window.history.replaceState(null, "", PRACTICE_URL);
    renderTabs("task", true);
    expect(tabNames()).toEqual([taskTabLabel, checksTabLabel]);

    fireEvent.mouseDown(screen.getByRole("tab", { name: checksTabLabel }), { button: 0 });

    expect(screen.getByRole("tabpanel")).toHaveAttribute("id", "panel-checks");
    expect(screen.getByRole("heading", { level: 2, name: checksHeading })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l/practice?ref=dash&tab=checks#sec-2",
    );
  });

  it("LT-url-1 opens the tab the URL names over the initial prop (NV3)", () => {
    router.searchParams = new URLSearchParams("tab=checks");

    renderTabs("task", true);

    expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("LT-url-2 opens the task tab for ?tab=checks on a lesson without the checks tab", () => {
    router.searchParams = new URLSearchParams("tab=checks");

    renderTabs("task");

    expect(screen.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("task text");
  });

  it("LT-url-3 opens the task tab when the URL repeats tab, as the server does", () => {
    router.searchParams = new URLSearchParams("tab=checks&tab=checks");

    renderTabs("task", true);

    expect(screen.getByRole("tab", { name: taskTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("LT-url-4 falls back to the initial prop with no router search params", () => {
    renderTabs("checks", true);

    expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("LT-hold-0 writes ?tab= when the URL's path is the rendered one", () => {
    window.history.replaceState(null, "", PRACTICE_URL);
    router.pathname = PRACTICE_PATH;
    renderTabs("task", true);

    fireEvent.mouseDown(screen.getByRole("tab", { name: checksTabLabel }), { button: 0 });

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l/practice?ref=dash&tab=checks#sec-2",
    );
  });

  it("LT-hold-1 shows the panel and writes no ?tab= while the URL names another page (NV9)", () => {
    window.history.replaceState(null, "", "/courses/c");
    router.pathname = PRACTICE_PATH;
    const lengthBefore = window.history.length;
    renderTabs("task", true);

    fireEvent.mouseDown(screen.getByRole("tab", { name: checksTabLabel }), { button: 0 });

    expect(screen.getByRole("tabpanel")).toHaveAttribute("id", "panel-checks");
    expect(window.location.pathname + window.location.search).toBe("/courses/c");
    expect(window.history.length, "history length after a tab selection").toBe(lengthBefore);
  });

  it("LT-nv5-1 writes the shown tab onto the entry an in-page traversal reaches, keeping its other parameters and hash (NV5)", () => {
    window.history.replaceState(null, "", `${PRACTICE_PATH}?ref=dash&tab=task`);
    router.pathname = PRACTICE_PATH;
    renderTabs("task", true);
    fireEvent.mouseDown(screen.getByRole("tab", { name: checksTabLabel }), { button: 0 });
    // The Back to the skip link's entry: the browser shows that entry's URL, then fires popstate.
    window.history.replaceState(null, "", `${PRACTICE_PATH}?ref=dash&tab=task#main`);
    const lengthBefore = window.history.length;

    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l/practice?ref=dash&tab=checks#main",
    );
    expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(window.history.length, "history length after the traversal").toBe(lengthBefore);
  });

  it("LT-nv5-2 leaves an entry whose URL already names the shown tab as it is (NV5)", () => {
    window.history.replaceState(null, "", `${PRACTICE_PATH}?ref=dash`);
    router.pathname = PRACTICE_PATH;
    renderTabs("task", true);
    window.history.replaceState(null, "", `${PRACTICE_PATH}?ref=dash#main`);

    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l/practice?ref=dash#main",
    );
  });

  it("LT-nv5-3 writes nothing on a traversal to another page's entry (NV9)", () => {
    router.pathname = PRACTICE_PATH;
    renderTabs("checks", true);
    window.history.replaceState(null, "", "/courses/c#main");

    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c#main",
    );
  });
});
