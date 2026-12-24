import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LessonLayout } from "@/components/lesson/lesson-layout";
import { Notifications } from "@/components/notifications";
import { BOTTOM_PANEL_CHOICE } from "@/components/workspace/stored-choice";
import { WorkspaceGrid } from "@/components/workspace/workspace-grid";
import { continueWorkLabel, idleWarningMessage, startAgainLabel } from "@/lib/copy";
import { FakeMatchMedia, RecordingResizeObserver } from "@/test/dom-stubs";
import { FakeWebSocket, FakeXterm, fakePanelActions } from "@/test/panel-fakes";
import type { Deferred } from "@/test/terminal-machine";
import { EnvironmentPanel } from "./environment-panel";

// NI1 (#106 design 7.1): the panel's idle watcher and "Уведомления" together. An idle stop while focus is on the
// warning's button sends focus to the panel's start-again action (ia.md R2 item 5), not to the element the
// learner came from and not to the lesson region.

vi.mock("next/navigation", () => ({
  usePathname: () => "/courses/c1/lessons/l1",
  useSearchParams: () => new URLSearchParams(""),
}));

async function answer<T>(queue: Deferred<T>[], value: T): Promise<void> {
  const pending = queue.at(-1);
  if (pending === undefined) throw new Error("no call to answer");
  await act(async () => pending.resolve(value));
}

beforeEach(() => {
  FakeWebSocket.instances.length = 0;
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  vi.stubGlobal("matchMedia", new FakeMatchMedia(false).matchMedia);
  // jsdom keeps localStorage across the tests of a file.
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ session: {} }), { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The rule of globals.css the scenario turns on; jsdom loads no style sheet of the app.
const HIDDEN_PANEL_CSS =
  '.workspace[data-env="hidden"] > .workspace-env, .workspace[data-env="hidden"] > .workspace-env * { visibility: hidden; }';

/** The practice page with a running environment and its idle warning shown, focus on the warning's button. */
async function renderWarnedPage(): Promise<{ stopIdle(): Promise<void> }> {
  const fakes = fakePanelActions();
  render(
    <LessonLayout>
      <style>{HIDDEN_PANEL_CSS}</style>
      <Notifications />
      <WorkspaceGrid
        lesson={
          <section data-region data-pane="lesson">
            <button type="button">lesson</button>
          </section>
        }
        environment={
          <EnvironmentPanel
            actions={fakes.actions}
            createTerminal={(options) => new FakeXterm(options)}
            courseHref="/courses/c1"
            reconnectAttempts={5}
            startSlowSeconds={7}
            statusTextGapMs={150}
            task={null}
          />
        }
      />
    </LessonLayout>,
  );
  await answer(fakes.peeks, { kind: "running", outcome: "running", isVolumeRecreated: false });
  await answer(fakes.opens, { kind: "ticket", ticket: "t", renewInMs: null });
  const socket = FakeWebSocket.instances.at(-1);
  if (socket === undefined) throw new Error("no socket");
  act(() => socket.receive({ t: "attached", resumed: false }));
  await answer(fakes.idleReads, {
    kind: "idle",
    warnInMs: 0,
    stopInMs: 240_000,
    warningMinutes: 5,
  });
  await act(async () => undefined);
  act(() => screen.getByRole("button", { name: "lesson" }).focus());
  act(() => screen.getByRole("button", { name: continueWorkLabel }).focus());
  return {
    stopIdle: () =>
      act(async () => {
        socket.closedBy(4002);
        fakes.peeks.at(-1)?.resolve({ kind: "stopped" });
      }),
  };
}

describe("the idle warning between the panel and Notifications (NI1)", () => {
  beforeEach(() => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  });

  it("lands on the start-again action when the environment stops idle under the warning", async () => {
    const consoleError = vi.spyOn(console, "error");
    const page = await renderWarnedPage();

    await page.stopIdle();

    expect(screen.queryByText(idleWarningMessage(5))).toBeNull();
    expect(screen.getByRole("button", { name: startAgainLabel })).toHaveFocus();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("an idle stop opens the hidden bottom panel before focus goes to its action", async () => {
    localStorage.setItem(BOTTOM_PANEL_CHOICE.key, "hidden");
    const page = await renderWarnedPage();
    const panel = document.getElementById("environment-pane");
    if (panel === null) throw new Error("no environment region");
    expect(getComputedStyle(panel).visibility).toBe("hidden");

    await page.stopIdle();

    expect(getComputedStyle(panel).visibility).toBe("visible");
    expect(screen.getByRole("button", { name: startAgainLabel })).toHaveFocus();
  });
});
