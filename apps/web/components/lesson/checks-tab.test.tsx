import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckBarPanel } from "@/components/check-bar/check-bar-panel";
import { SHOW_PANE_EVENT } from "@/components/region-cycle";
import type { CheckBarActions } from "@/lib/check-bar/machine";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  checksHeading,
  checksRunningTabSuffix,
  checksTabLabel,
  openResultsLabel,
} from "@/lib/copy";
import type { CheckStateView } from "@/lib/progress/check-state";
import {
  FakeStream,
  finishedState,
  idleState,
  runningState,
  stateResult,
  T1,
} from "@/test/check-bar-machine";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import { Deferred } from "@/test/terminal-machine";
import { LessonLayout } from "./lesson-layout";
import { LESSON_PANE_IDS, type LessonTab } from "./lesson-panels";
import { LessonTabs } from "./lesson-tabs";

// CT (#409): the checks tab in the real lesson layout beside a real check bar (CheckBarPanel over a
// real machine, with fake server actions and streams). The tab's name and its running icon follow
// the bar's view, and the bar's results button opens the tab.

const LESSON_URL = "/courses/c/lessons/l?tab=theory#part-one";
const RUNNING_NAME = `${checksTabLabel}${checksRunningTabSuffix}`;
const RUNNING_ICON = 'svg[data-status="running"]';
// Not the default (5), so the give-up row counts its own tries.
const RECONNECT_ATTEMPTS = 2;
// machine.ts RECONNECT_DELAY_MS: the wait before each retry of a reconnect cycle.
const RECONNECT_DELAY_MS = 2000;

let readIdCount = 0;

/** A read id no earlier render of this file used: a load, not a restored page (#419). */
function freshReadId(): string {
  readIdCount += 1;
  return `read-${readIdCount}`;
}

/** S3: finished, not passed, a check closed: the results button is there from load (AC21). */
function closedState(): CheckStateView {
  return { ...finishedState("a0"), outcome: "not-passed", closedCount: 1 };
}

interface PageOptions {
  initial?: CheckStateResult;
  initialTab?: LessonTab;
  hasChecksTab?: boolean;
}

interface Page {
  reads: Deferred<CheckStateResult>[];
  streams: FakeStream[];
  rerender(hasChecksTab: boolean): void;
}

function renderPage({
  initial = stateResult(idleState()),
  initialTab = "theory",
  hasChecksTab = true,
}: PageOptions = {}): Page {
  const reads: Deferred<CheckStateResult>[] = [];
  const streams: FakeStream[] = [];
  // One id per page: a rerender keeps the same mount, so it keeps the same server read.
  const readId = freshReadId();
  const actions: CheckBarActions = {
    readCheckState: () => {
      const deferred = new Deferred<CheckStateResult>();
      reads.push(deferred);
      return deferred.promise;
    },
    startCheck: () => new Promise(() => undefined),
  };
  const openStream: OpenCheckStream = (attemptId, handlers) => {
    const stream = new FakeStream(attemptId, handlers);
    streams.push(stream);
    return stream;
  };
  const tree = (isTabShown: boolean): ReactElement => (
    <LessonLayout
      lesson={
        <section id={LESSON_PANE_IDS.lesson} data-region data-pane="lesson">
          <LessonTabs
            initialTab={initialTab}
            hasChecksTab={isTabShown}
            theory={<p>theory text</p>}
            task={<p>task text</p>}
          />
        </section>
      }
      checks={
        <CheckBarPanel
          actions={actions}
          openStream={openStream}
          initial={initial}
          readId={readId}
          gapMs={150}
          reconnectAttempts={RECONNECT_ATTEMPTS}
        />
      }
      environment={<section id={LESSON_PANE_IDS.environment} data-region data-pane="environment" />}
    />
  );
  const view = render(tree(hasChecksTab));
  return { reads, streams, rerender: (isTabShown) => view.rerender(tree(isTabShown)) };
}

function lastStream(page: Page): FakeStream {
  const stream = page.streams.at(-1);
  if (stream === undefined) throw new Error("no stream opened");
  return stream;
}

async function answerRead(page: Page, value: CheckStateResult): Promise<void> {
  const pending = page.reads.at(-1);
  if (pending === undefined) throw new Error("no read to answer");
  await act(async () => pending.resolve(value));
}

function endRun(page: Page): void {
  act(() => lastStream(page).event({ type: "end", status: "failed", finishedAt: T1 }));
}

function main(): HTMLElement {
  const element = document.getElementById("main");
  if (element === null) throw new Error("no main");
  return element;
}

function showEnvironmentPane(): void {
  act(() => {
    main().dispatchEvent(new CustomEvent(SHOW_PANE_EVENT, { detail: { pane: "environment" } }));
  });
}

function pressOpenResults(): void {
  fireEvent.click(screen.getByRole("button", { name: openResultsLabel }));
}

let listeners = new AbortController();

/** Records the shown pane at the moment the checks heading receives focus. */
function watchPaneAtHeadingFocus(): { pane: string | null } {
  const seen: { pane: string | null } = { pane: null };
  document.addEventListener(
    "focus",
    (event) => {
      if (!(event.target instanceof HTMLElement) || event.target.id !== "checks-heading") return;
      seen.pane = main().getAttribute("data-active-pane");
    },
    { capture: true, signal: listeners.signal },
  );
  return seen;
}

beforeEach(() => {
  vi.useFakeTimers();
  listeners = new AbortController();
  RecordingResizeObserver.instances.length = 0;
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  window.history.replaceState(null, "", LESSON_URL);
});

afterEach(() => {
  listeners.abort();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

interface NameRow {
  id: string;
  behaviour: string;
  initial: CheckStateResult;
  arrange(page: Page): Promise<void> | void;
  name: string;
}

describe("the checks tab's name (AC6)", () => {
  it.each<NameRow>([
    {
      id: "CT-name-1",
      behaviour: "says a run is going while the bar follows a run found on load",
      initial: stateResult(runningState("a1")),
      arrange: () => undefined,
      name: RUNNING_NAME,
    },
    {
      id: "CT-name-2",
      behaviour: "still says a run is going while the bar reconnects to its stream",
      initial: stateResult(runningState("a1")),
      arrange: (page) => {
        act(() => lastStream(page).open());
        act(() => lastStream(page).serverClose());
      },
      name: RUNNING_NAME,
    },
    {
      id: "CT-name-3",
      behaviour: "still says a run is going while the end read is pending",
      initial: stateResult(runningState("a1")),
      arrange: endRun,
      name: RUNNING_NAME,
    },
    {
      id: "CT-name-4",
      behaviour: "drops the icon and the hidden words once the end read answers",
      initial: stateResult(runningState("a1")),
      arrange: async (page) => {
        endRun(page);
        await answerRead(page, stateResult(finishedState("a1")));
      },
      name: checksTabLabel,
    },
    {
      id: "CT-name-5",
      behaviour: "drops the icon and the hidden words when the stream gives up",
      initial: stateResult(runningState("a1")),
      arrange: (page) => {
        act(() => lastStream(page).open());
        act(() => lastStream(page).serverClose());
        for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt += 1) {
          act(() => vi.advanceTimersByTime(RECONNECT_DELAY_MS));
          act(() => lastStream(page).fail());
        }
      },
      name: checksTabLabel,
    },
    {
      id: "CT-name-6",
      behaviour: "drops the icon and the hidden words when the session ends during the run",
      initial: stateResult(runningState("a1")),
      arrange: (page) => {
        act(() => lastStream(page).refuse(401));
      },
      name: checksTabLabel,
    },
    {
      id: "CT-name-7",
      behaviour: "has no icon and no hidden words with no run",
      initial: stateResult(idleState()),
      arrange: () => undefined,
      name: checksTabLabel,
    },
  ])("$id $behaviour", async ({ initial, arrange, name }) => {
    const page = renderPage({ initial });

    await arrange(page);

    const tab = screen.getByRole("tab", { name });
    expect(tab).toHaveAttribute("id", "tab-checks");
    expect(tab.querySelectorAll(RUNNING_ICON), "running icons in the tab").toHaveLength(
      name === RUNNING_NAME ? 1 : 0,
    );
  });

  it("CT-name-8 adds a running icon, then hidden words, after the label while a run goes", () => {
    renderPage({ initial: stateResult(runningState("a1")) });

    const tab = screen.getByRole("tab", { name: RUNNING_NAME });

    // Nodes, not elements: the label is a text node, so `children` cannot see an icon before it.
    expect(tab.childNodes, "the label, the icon and the hidden words only").toHaveLength(3);
    const [label, icon, hiddenWords] = tab.childNodes;
    expect(label?.nodeType, "the label is a text node").toBe(Node.TEXT_NODE);
    expect(label?.textContent).toBe(checksTabLabel);
    expect(icon).toBe(tab.querySelector(RUNNING_ICON));
    expect(icon).toHaveAttribute("aria-hidden", "true");
    // jsdom applies no CSS: in a browser the `sr-only` class is what keeps the words unseen.
    expect(hiddenWords).toHaveClass("sr-only");
    expect(hiddenWords?.textContent).toBe(checksRunningTabSuffix);
  });
});

describe("the check bar's results button (AC7, B25)", () => {
  it("CT-open-1 selects the checks tab, writes ?tab=checks in place, focuses its heading", () => {
    renderPage({ initial: stateResult(closedState()) });
    const lengthBefore = window.history.length;

    pressOpenResults();

    expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const heading = screen.getByRole("heading", { level: 2, name: checksHeading });
    expect(heading).toHaveAttribute("id", "checks-heading");
    expect(document.activeElement).toBe(heading);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/courses/c/lessons/l?tab=checks#part-one",
    );
    expect(window.history.length, "history length").toBe(lengthBefore);
  });

  it.each<{ id: string; from: LessonTab }>([
    { id: "CT-open-2a", from: "theory" },
    { id: "CT-open-2b", from: "checks" },
  ])("$id from the $from tab shows the lesson pane before the heading takes focus", ({ from }) => {
    renderPage({ initial: stateResult(closedState()), initialTab: from });
    showEnvironmentPane();
    const seen = watchPaneAtHeadingFocus();

    pressOpenResults();

    expect(main()).toHaveAttribute("data-active-pane", "lesson");
    expect(document.activeElement).toHaveAttribute("id", "checks-heading");
    expect(seen.pane, "the pane shown when the heading took focus").toBe("lesson");
  });

  it("CT-open-3 is not drawn on a lesson without the checks tab", () => {
    renderPage({ initial: stateResult(closedState()), hasChecksTab: false });

    expect(screen.queryByRole("button", { name: openResultsLabel })).toBeNull();
    expect(screen.queryByRole("tab", { name: checksTabLabel })).toBeNull();
  });

  it("CT-open-4 goes away when a refresh renders the lesson without the checks tab", () => {
    const page = renderPage({ initial: stateResult(closedState()) });
    expect(screen.getByRole("button", { name: openResultsLabel })).toBeInTheDocument();

    page.rerender(false);

    expect(screen.queryByRole("button", { name: openResultsLabel })).toBeNull();
  });
});
