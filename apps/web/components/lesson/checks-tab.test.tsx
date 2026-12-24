import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactElement, useEffect } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckBarPanel } from "@/components/check-bar/check-bar-panel";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";
import { SHOW_PANE_EVENT } from "@/components/region-cycle";
import type { CheckBarActions } from "@/lib/check-bar/machine";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import { CHECK_STATUS_TEXT_SET_EVENT } from "@/lib/check-bar/status-gap";
import type { CheckStateResult, HistoryResult } from "@/lib/check-run/reads";
import type { StartCheckResult } from "@/lib/check-run/start-entry";
import {
  attemptSummaryNotCountedNote,
  attemptSummaryPassed,
  checkRunningTime,
  checkStateErrorTitle,
  checkStatusWords,
  checksEmptyText,
  checksHeading,
  checksRunningTabSuffix,
  checksTabLabel,
  detailsLabel,
  failedAttemptsCounter,
  historyEmptyText,
  historyErrorHeading,
  historyHeading,
  historyRemovedCheckNote,
  lastAttemptNote,
  openQuizLabel,
  openResultsLabel,
  passedThenRunnerErrorNote,
  quizScoreCorrectPart,
  reconnectLabel,
  retryLabel,
  runChecksLabel,
  signInAgainFirstReason,
  takeQuizLabel,
  taskTabLabel,
} from "@/lib/copy";
import {
  type HistoryAttemptView,
  type QuizCountsView,
  toAttemptHistory,
} from "@/lib/progress/attempt-history";
import type {
  AttemptCheckView,
  CheckStateView,
  CheckView,
  ResultView,
} from "@/lib/progress/check-state";
import { evaluateLesson } from "@/lib/progress/rules";
import {
  FakeStream,
  finishedState,
  idleState,
  passedResult,
  queuedRow,
  runningState,
  stateResult,
  T1,
} from "@/test/check-bar-machine";
import { RecordingResizeObserver } from "@/test/dom-stubs";
import {
  type AttemptSpec,
  attemptId,
  commandCheck,
  lessonFacts,
  lessonWith,
} from "@/test/progress-facts";
import { Deferred } from "@/test/terminal-machine";
import { formatAttemptDate } from "./attempt-history-view";
import { LessonLayout } from "./lesson-layout";
import { useLessonLayout } from "./lesson-layout-context";
import {
  LESSON_PANE_IDS,
  LESSON_PANEL_IDS,
  LESSON_TRIGGER_IDS,
  type LessonTab,
} from "./lesson-panels";
import { LessonTabs } from "./lesson-tabs";

// CT (#409): the checks tab in the real lesson layout beside a real check bar (CheckBarPanel over a
// real machine, with fake server actions and streams). The tab's name and its running icon follow
// the bar's view, and the bar's results button opens the tab.
// CW (#445): the check rows on the same page. What a row says is check-row-view.test.ts's.
// CE (#425): the check-state error in place of the rows, its retry and where focus goes.
// AD (#662): the attempt deep link's focus move when the check state cannot be read (row 6).
// AH (#713): the attempt history and the attempt deep link rows 1-5.
// AH (#723): quiz attempt records in the history.

const LESSON_URL = "/courses/c/lessons/l/practice?tab=task#part-one";

const router = vi.hoisted(
  (): { pathname: string | null; searchParams: URLSearchParams | null } => ({
    pathname: null,
    searchParams: null,
  }),
);

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => router.pathname,
  useSearchParams: () => router.searchParams,
}));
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
  quizHref?: string | null;
  /** An earlier page's id makes this one a page restored from Next's client router cache. */
  readId?: string;
  /** Puts the server's HTML of the page in a container, which the page then hydrates. */
  prerender?: (tree: ReactElement) => HTMLElement;
  /**
   * The page's history read on load. By default an empty history after a load that read a state,
   * else none, because the page reads the history only after a state.
   */
  history?: HistoryResult | null;
  /** Passed to LessonTabs; absent: LessonTabs' own default, the setting's fallback (150). */
  statusTextGapMs?: number;
}

const EMPTY_HISTORY: HistoryResult = { kind: "history", history: { attempts: [] } };

interface Page {
  reads: Deferred<CheckStateResult>[];
  /** The history reads after load, answered by the test. */
  historyReads: Deferred<HistoryResult>[];
  starts: Deferred<StartCheckResult>[];
  streams: FakeStream[];
  hydrationErrors: unknown[];
  rerender(hasChecksTab: boolean): void;
  /** router.refresh: the same mount gets a new server read with its own id. */
  refresh(read: CheckStateResult): void;
  unmount(): void;
}

/** The environment as running, so the run button is enabled. */
function RunningEnvironment(): ReactElement {
  const setCheckEnvironment = useLessonLayout()?.setCheckEnvironment;
  useEffect(() => setCheckEnvironment?.("running"), [setCheckEnvironment]);
  return <section id={LESSON_PANE_IDS.environment} data-region data-pane="environment" />;
}

function renderPage({
  initial = stateResult(idleState()),
  initialTab = "task",
  hasChecksTab = true,
  quizHref = null,
  // One id per page: a rerender keeps the same mount, so it keeps the same server read.
  readId = freshReadId(),
  prerender,
  history,
  statusTextGapMs,
}: PageOptions = {}): Page {
  const initialHistory =
    history === undefined ? (initial.kind === "state" ? EMPTY_HISTORY : null) : history;
  const historyReads: Deferred<HistoryResult>[] = [];
  const readHistory = (): Promise<HistoryResult> => {
    const deferred = new Deferred<HistoryResult>();
    historyReads.push(deferred);
    return deferred.promise;
  };
  const reads: Deferred<CheckStateResult>[] = [];
  const starts: Deferred<StartCheckResult>[] = [];
  const streams: FakeStream[] = [];
  const hydrationErrors: unknown[] = [];
  const actions: CheckBarActions = {
    readCheckState: () => {
      const deferred = new Deferred<CheckStateResult>();
      reads.push(deferred);
      return deferred.promise;
    },
    startCheck: () => {
      const deferred = new Deferred<StartCheckResult>();
      starts.push(deferred);
      return deferred.promise;
    },
  };
  const openStream: OpenCheckStream = (attemptId, handlers) => {
    const stream = new FakeStream(attemptId, handlers);
    streams.push(stream);
    return stream;
  };
  const tree = (isTabShown: boolean, read = initial, id = readId): ReactElement => (
    <LessonLayout
      lesson={
        <section id={LESSON_PANE_IDS.lesson} data-region data-pane="lesson">
          <LessonTabs
            initialTab={initialTab}
            hasChecksTab={isTabShown}
            quizHref={quizHref}
            task={<p>task text</p>}
            initialHistory={initialHistory}
            readHistory={readHistory}
            {...(statusTextGapMs === undefined ? {} : { statusTextGapMs })}
          />
        </section>
      }
      checks={
        <CheckBarPanel
          actions={actions}
          openStream={openStream}
          initial={read}
          readId={id}
          gapMs={150}
          reconnectAttempts={RECONNECT_ATTEMPTS}
          quizHref={null}
          refreshPage={() => undefined}
        />
      }
      environment={<RunningEnvironment />}
      initialCheckState={read}
    />
  );
  const view =
    prerender === undefined
      ? render(tree(hasChecksTab))
      : render(tree(hasChecksTab), {
          container: prerender(tree(hasChecksTab)),
          hydrate: true,
          onRecoverableError: (error) => hydrationErrors.push(error),
        });
  return {
    reads,
    historyReads,
    starts,
    streams,
    hydrationErrors,
    rerender: (isTabShown) => view.rerender(tree(isTabShown)),
    refresh: (read) => view.rerender(tree(hasChecksTab, read, freshReadId())),
    unmount: () => view.unmount(),
  };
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

function layoutRoot(): HTMLElement {
  const element = document.querySelector<HTMLElement>(".lesson-layout");
  if (element === null) throw new Error("no lesson layout");
  return element;
}

function showEnvironmentPane(): void {
  act(() => {
    layoutRoot().dispatchEvent(
      new CustomEvent(SHOW_PANE_EVENT, { detail: { pane: "environment" } }),
    );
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
      seen.pane = layoutRoot().getAttribute("data-active-pane");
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
  // Null is what both hooks return outside a router.
  router.pathname = null;
  router.searchParams = null;
});

afterEach(() => {
  listeners.abort();
  vi.restoreAllMocks();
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

  it("CT-name-8 keeps the label and the hidden words in one inline span, with the running icon after it", () => {
    renderPage({ initial: stateResult(runningState("a1")) });

    const tab = screen.getByRole("tab", { name: RUNNING_NAME });

    // jsdom applies no CSS, so it joins the name with no space either way; this structure is what keeps a
    // browser from spacing it (#464): a direct child of the flex trigger is a block, the inner span is not.
    expect(tab.childNodes, "the wrapper and the icon only").toHaveLength(2);
    const [wrapper, icon] = tab.childNodes;
    expect(wrapper?.nodeName).toBe("SPAN");
    expect(wrapper?.childNodes, "the label and the hidden words only").toHaveLength(2);
    const [label, hiddenWords] = wrapper?.childNodes ?? [];
    expect(label?.nodeType, "the label is a text node").toBe(Node.TEXT_NODE);
    expect(label?.textContent).toBe(checksTabLabel);
    expect(hiddenWords?.nodeName).toBe("SPAN");
    expect(hiddenWords).toHaveClass(...srOnlyInlineClassName.split(" "));
    expect(hiddenWords).not.toHaveClass("sr-only");
    expect(hiddenWords?.textContent).toBe(checksRunningTabSuffix);
    expect(icon).toBe(tab.querySelector(RUNNING_ICON));
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(wrapper?.nextSibling).toBe(icon);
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
      "/courses/c/lessons/l/practice?tab=checks#part-one",
    );
    expect(window.history.length, "history length").toBe(lengthBefore);
  });

  it.each<{ id: string; from: LessonTab }>([
    { id: "CT-open-2a", from: "task" },
    { id: "CT-open-2b", from: "checks" },
  ])("$id from the $from tab shows the lesson pane before the heading takes focus", ({ from }) => {
    renderPage({ initial: stateResult(closedState()), initialTab: from });
    showEnvironmentPane();
    const seen = watchPaneAtHeadingFocus();

    pressOpenResults();

    expect(layoutRoot()).toHaveAttribute("data-active-pane", "lesson");
    expect(document.activeElement).toHaveAttribute("id", "checks-heading");
    expect(seen.pane, "the pane shown when the heading took focus").toBe("lesson");
  });

  it("CT-open-hold the results button selects and focuses the checks heading and writes no ?tab= while the URL names another page (NV9)", () => {
    router.pathname = "/courses/c/lessons/m/practice";
    renderPage({ initial: stateResult(closedState()) });
    const urlBefore = window.location.href;

    pressOpenResults();

    expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(document.activeElement).toHaveAttribute("id", "checks-heading");
    expect(window.location.href).toBe(urlBefore);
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

// The cards check is the one the tests act on, and it is the second row: focus sent to the first
// row of the page is then seen to be wrong.
const TESTS = "tests";
const CARDS = "cards";
const RAW_ERROR = "exec: grader: not found";
const LIMIT_TEXT = "0:30";
const ROW_SELECTOR = "[data-check-row]";
// Longer than any one-shot timer a click or a tab switch leaves behind.
const SHORT_TIMERS_MS = 1000;

function checkOf(checkId: string, fields: Partial<CheckView> = {}): CheckView {
  return {
    checkId,
    kind: "command",
    title: `Title of ${checkId}`,
    timeoutSec: 30,
    isCounted: true,
    spendsTokens: false,
    maxSpendUsd: null,
    failedCount: 2,
    attemptLimit: 10,
    mentorAfter: null,
    hasPassed: false,
    isClosed: false,
    isInNextRun: true,
    latestResult: null,
    ...fields,
  };
}

function failure(attemptId: string): ResultView {
  return { ...passedResult(attemptId), status: "failed", details: "2 of 6 are wrong" };
}

function runnerError(attemptId: string, rawError = RAW_ERROR): ResultView {
  return { ...passedResult(attemptId), status: "error", isCounted: false, rawError };
}

function runningRow(checkId: string): AttemptCheckView {
  return { checkId, state: "running", runningStartedAt: T1, result: null };
}

function withChecks(
  state: CheckStateView,
  checks: CheckView[] = [checkOf(TESTS), checkOf(CARDS)],
): CheckStateResult {
  return stateResult({ ...state, checks });
}

/** `attemptId` is the latest finished run, and `latestResult` is what it left on the cards check. */
function finishedWith(attemptId: string, latestResult: ResultView): CheckStateResult {
  return withChecks(finishedState(attemptId), [checkOf(TESTS), checkOf(CARDS, { latestResult })]);
}

/** A run going since T1 with the cards check running and the tests check queued. */
function runGoing(): CheckStateResult {
  return withChecks(runningState("a1", { checks: [queuedRow(TESTS), runningRow(CARDS)] }));
}

function row(checkId: string): HTMLElement {
  const button = document.querySelector<HTMLElement>(`[data-check-row='${checkId}']`);
  if (button === null) throw new Error(`no row of the check ${checkId}`);
  return button;
}

function panelOf(rowButton: HTMLElement): HTMLElement {
  const panel = document.getElementById(rowButton.getAttribute("aria-controls") ?? "");
  if (panel === null) throw new Error("the row controls no panel");
  return panel;
}

function rawErrorButton(): HTMLElement {
  return screen.getByRole("button", { name: detailsLabel });
}

function rowsHtml(): string {
  return row(CARDS).closest("ul")?.outerHTML ?? "";
}

function advance(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

/** Draws the rows again, or a time that should have stopped would stand still with no tick. */
function redrawRows(): void {
  fireEvent.click(row(TESTS));
}

function selectTab(tab: LessonTab): void {
  const trigger = document.getElementById(LESSON_TRIGGER_IDS[tab]);
  if (trigger === null) throw new Error(`no ${tab} tab`);
  fireEvent.mouseDown(trigger, { button: 0 });
}

function showBrowserTabAgain(): void {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

function pressRun(): void {
  fireEvent.click(screen.getByRole("button", { name: runChecksLabel }));
}

async function answerStart(page: Page, value: StartCheckResult): Promise<void> {
  const pending = page.starts.at(-1);
  if (pending === undefined) throw new Error("no start to answer");
  await act(async () => pending.resolve(value));
}

/** The stream held since T1 drops 18 s into the run, and both tries fail: gave up at 0:22. */
function giveUpAt22Seconds(page: Page): void {
  act(() => lastStream(page).open());
  advance(18_000);
  act(() => lastStream(page).serverClose());
  for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt += 1) {
    advance(RECONNECT_DELAY_MS);
    act(() => lastStream(page).fail());
  }
}

describe("the check rows", () => {
  it("CW-1 lists the counted checks in lesson order, the run's words on them (AC28)", () => {
    vi.setSystemTime(T1.getTime() + 12_000);
    const checks = [checkOf(CARDS), checkOf("quiz", { isCounted: false }), checkOf(TESTS)];
    const state = runningState("a1", { checks: [queuedRow(TESTS), runningRow(CARDS)] });

    renderPage({ initial: withChecks(state, checks), initialTab: "checks" });

    const rows = Array.from(document.querySelectorAll(ROW_SELECTOR));
    expect(rows.map((element) => element.getAttribute("data-check-row"))).toEqual([CARDS, TESTS]);
    expect(row(CARDS)).toHaveTextContent(checkOf(CARDS).title);
    expect(row(CARDS)).toHaveTextContent(checkStatusWords.running);
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:12", LIMIT_TEXT));
    expect(row(CARDS).querySelector("svg")).toHaveAttribute("data-status", "running");
    expect(row(TESTS)).toHaveTextContent(checkStatusWords.queued);
    const list = row(CARDS).closest("ul");
    expect(list?.querySelector("[role], [aria-live], h1, h2, h3, h4, h5, h6")).toBeNull();
  });

  it("CW-2 puts a going run's words, without a time, in the HTML and hydrates it cleanly", () => {
    vi.setSystemTime(T1.getTime() + 12_000);
    let serverText = "";

    const page = renderPage({
      initial: runGoing(),
      initialTab: "checks",
      prerender: (tree) => {
        const container = document.body.appendChild(document.createElement("div"));
        container.innerHTML = renderToString(tree);
        serverText = container.textContent ?? "";
        vi.setSystemTime(T1.getTime() + 14_000);
        return container;
      },
    });

    expect(serverText).toContain(checkStatusWords.running);
    expect(serverText).toContain(checkStatusWords.queued);
    expect(serverText).not.toContain(LIMIT_TEXT);
    expect(serverText).not.toContain(checksEmptyText);
    expect(page.hydrationErrors).toEqual([]);
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:14", LIMIT_TEXT));
  });

  it.each<{ id: string; initial: CheckStateResult }>([
    { id: "CW-3a", initial: { kind: "failed" } },
    { id: "CW-3b", initial: { kind: "unauthenticated" } },
  ])("$id has no rows and no empty text after a load answered $initial.kind", ({ initial }) => {
    renderPage({ initial, initialTab: "checks" });

    expect(document.querySelectorAll(ROW_SELECTOR)).toHaveLength(0);
    expect(screen.queryByText(checksEmptyText)).toBeNull();
  });

  it("CW-4 has no rows while a run started after an unreadable load streams (B18, B28)", async () => {
    const page = renderPage({ initial: { kind: "failed" }, initialTab: "checks" });
    pressRun();
    await answerStart(page, { kind: "started", attemptId: "a1" });

    act(() => lastStream(page).event({ type: "queued", checkId: CARDS }));

    expect(document.querySelectorAll(ROW_SELECTOR)).toHaveLength(0);
    expect(screen.queryByText(checksEmptyText)).toBeNull();
  });

  it("CW-5 keeps old words and the empty text until the first event; a later 404 leaves the text gone", async () => {
    const page = renderPage({ initial: withChecks(idleState()), initialTab: "checks" });
    const expectAsBeforeTheRun = (when: string): void => {
      expect(screen.queryByText(checksEmptyText), when).toBeInTheDocument();
      expect(row(CARDS), when).toHaveTextContent(checkStatusWords.notRun);
    };
    expectAsBeforeTheRun("on load");

    pressRun();
    expectAsBeforeTheRun("while the start is pending");
    await answerStart(page, { kind: "started", attemptId: "a1" });
    expectAsBeforeTheRun("before the first event");
    act(() => lastStream(page).event({ type: "queued", checkId: CARDS }));
    expect(screen.queryByText(checksEmptyText)).toBeNull();
    expect(row(CARDS)).toHaveTextContent(checkStatusWords.queued);
    act(() => lastStream(page).refuse(404));

    expect(screen.queryByText(checksEmptyText)).toBeNull();
  });

  it("CW-6 has no empty text once a run has finished", () => {
    renderPage({ initial: finishedWith("a0", failure("a0")), initialTab: "checks" });

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.failed);
    expect(screen.queryByText(checksEmptyText)).toBeNull();
  });

  it.each<{ id: string; answer: StartCheckResult; behaviour: string }>([
    { id: "CW-7a", answer: { kind: "failed" }, behaviour: "fails" },
    {
      id: "CW-7b",
      answer: { kind: "refused", reason: "no-check-in-next-run" },
      behaviour: "is refused",
    },
  ])("$id leaves the rows exactly as they were when a start $behaviour", async ({ answer }) => {
    const page = renderPage({
      initial: finishedWith("a0", runnerError("a0")),
      initialTab: "checks",
    });
    fireEvent.click(rawErrorButton());
    const before = rowsHtml();

    pressRun();
    expect(rowsHtml(), "after the press").toBe(before);
    await answerStart(page, answer);
    if (answer.kind === "refused") await answerRead(page, { kind: "failed" });

    expect(rowsHtml(), "after the answer").toBe(before);
  });

  it.each([
    { state: "passed", fields: { hasPassed: true } },
    { state: "closed", fields: { failedCount: 3, isClosed: true } },
  ])("CW-quiz-done links the $state quiz row to the quiz step", ({ fields }) => {
    const quizHref = "/courses/course/lessons/lesson/quiz";
    const checks = [checkOf("quiz", { kind: "quiz", attemptLimit: 3, ...fields })];
    renderPage({ initial: withChecks(idleState(), checks), initialTab: "checks", quizHref });

    fireEvent.click(row("quiz"));

    const link = within(panelOf(row("quiz"))).getByRole("link", { name: openQuizLabel });
    expect(link).toHaveAttribute("href", quizHref);
  });

  it("CW-quiz links the take-quiz action of an open quiz row to the quiz step", () => {
    const quizHref = "/courses/course/lessons/lesson/quiz";
    const checks = [checkOf("quiz", { kind: "quiz", failedCount: 1, attemptLimit: 3 })];
    renderPage({ initial: withChecks(idleState(), checks), initialTab: "checks", quizHref });

    fireEvent.click(row("quiz"));

    const link = within(panelOf(row("quiz"))).getByRole("link", { name: takeQuizLabel });
    expect(link).toHaveAttribute("href", quizHref);
  });

  it("CW-8 draws an open row's items in order, the counter last (AC9, AC25, AC26)", () => {
    const latestResult = { ...runnerError("a0"), details: "the grader's message" };
    const checks = [checkOf(CARDS, { latestResult, hasPassed: true })];
    renderPage({ initial: withChecks(finishedState("a0"), checks), initialTab: "checks" });
    expect(row(CARDS), "on load").toHaveAttribute("aria-expanded", "true");
    expect(panelOf(row(CARDS)), "on load").toBeVisible();
    fireEvent.click(row(CARDS));
    expect(row(CARDS), "after a press").toHaveAttribute("aria-expanded", "false");
    expect(panelOf(row(CARDS)), "after a press").not.toBeVisible();

    fireEvent.click(row(CARDS));

    const panel = panelOf(row(CARDS));
    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
    expect(panel).toBeVisible();
    expect(Array.from(panel.children).map((item) => item.textContent)).toEqual([
      passedThenRunnerErrorNote,
      "the grader's message",
      detailsLabel,
      RAW_ERROR,
      failedAttemptsCounter(2, 10),
    ]);
    expect(rawErrorButton()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(RAW_ERROR)).not.toBeVisible();
    fireEvent.click(rawErrorButton());
    expect(rawErrorButton()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(RAW_ERROR)).toBeVisible();
    fireEvent.click(rawErrorButton());
    expect(screen.getByText(RAW_ERROR)).not.toBeVisible();
  });

  it("CW-9 shows markup in a grader message and in a raw error as text", () => {
    const details = "<img src=x> <b>message</b>";
    const rawError = "<img src=x> <b>raw</b>";
    const latestResult = { ...runnerError("a0", rawError), details };
    renderPage({ initial: finishedWith("a0", latestResult), initialTab: "checks" });

    const panel = panelOf(row(CARDS));
    expect(Array.from(panel.querySelectorAll("pre")).map((pre) => pre.textContent)).toEqual([
      details,
      rawError,
    ]);
    expect(panel.querySelector("img, b")).toBeNull();
  });

  it("CW-10 draws the last-attempt words with a warning icon", () => {
    const checks = [checkOf(CARDS, { failedCount: 9, latestResult: failure("a0") })];

    renderPage({ initial: withChecks(finishedState("a0"), checks), initialTab: "checks" });

    const note = screen.getByText(lastAttemptNote);
    expect(row(CARDS)).toContainElement(note);
    expect(note.querySelector("svg")).toHaveAttribute("data-status", "warning");
  });

  it("CW-11 keeps open rows and an expanded raw error through a tab switch, with no timer", () => {
    vi.setSystemTime(T1);
    const checks = [checkOf(CARDS), checkOf(TESTS, { latestResult: runnerError("a0") })];
    const state = runningState("a1", { checks: [runningRow(CARDS)] });
    const page = renderPage({ initial: withChecks(state, checks), initialTab: "checks" });
    act(() => lastStream(page).open());
    fireEvent.click(rawErrorButton());
    // Both counts wait: the clicks, the status text and Radix's tab switch leave one-shot timers,
    // and only the timers that repeat are compared.
    advance(SHORT_TIMERS_MS);
    const repeatingTimers = vi.getTimerCount();

    selectTab("task");
    expect(document.querySelectorAll(ROW_SELECTOR)).toHaveLength(0);
    advance(SHORT_TIMERS_MS);
    expect(vi.getTimerCount(), "the rows' timer went with them").toBe(repeatingTimers - 1);
    advance(3000);
    selectTab("checks");

    expect(row(TESTS)).toHaveAttribute("aria-expanded", "true");
    expect(rawErrorButton()).toHaveAttribute("aria-expanded", "true");
    expect(row(CARDS)).toHaveAttribute("aria-expanded", "false");
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:05", LIMIT_TEXT));
  });

  it("CW-12 names its button for the notifications, and the bar names the run button (AC30)", () => {
    renderPage({ initial: withChecks(idleState()), initialTab: "checks" });
    const standInOf = (element: HTMLElement): Element | null => {
      const selector = element
        .closest("[data-focus-fallback]")
        ?.getAttribute("data-focus-fallback");
      return selector == null ? null : document.querySelector(selector);
    };

    const runButton = screen.getByRole("button", { name: runChecksLabel });
    expect(standInOf(panelOf(row(CARDS)))).toBe(row(CARDS));
    expect(standInOf(runButton)).toBe(runButton);
  });

  it("CW-13 follows the run, not the newer read a refresh of the page brings", () => {
    vi.setSystemTime(T1);
    const page = renderPage({ initial: runGoing(), initialTab: "checks" });
    advance(5000);

    page.refresh(finishedWith("a1", failure("a1")));

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.running);
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:05", LIMIT_TEXT));
    expect(screen.getByRole("tab", { name: RUNNING_NAME })).toBeInTheDocument();
  });

  it("CW-14 shows a restored page's old read first, then what its re-read found", async () => {
    const readId = freshReadId();
    const initial = withChecks(idleState());
    renderPage({ initial, initialTab: "checks", readId }).unmount();

    const page = renderPage({ initial, initialTab: "checks", readId });
    expect(row(CARDS)).toHaveTextContent(checkStatusWords.notRun);
    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.failed);
  });

  it("CW-15 keeps a row's panel and raw error independent of the other row's", () => {
    const checks = [TESTS, CARDS].map((checkId) =>
      checkOf(checkId, { latestResult: runnerError("a0", `${checkId} error`) }),
    );
    renderPage({ initial: withChecks(finishedState("a0"), checks), initialTab: "checks" });

    for (const checkId of [TESTS, CARDS]) {
      const panel = within(panelOf(row(checkId)));
      fireEvent.click(panel.getByRole("button", { name: detailsLabel }));
    }

    expect(screen.getByText("tests error")).toBeVisible();
    expect(screen.getByText("cards error")).toBeVisible();
    fireEvent.click(within(panelOf(row(TESTS))).getByRole("button", { name: detailsLabel }));
    expect(screen.getByText("tests error")).not.toBeVisible();
    expect(screen.getByText("cards error"), "the other raw error").toBeVisible();
    fireEvent.click(row(TESTS));
    expect(row(TESTS)).toHaveAttribute("aria-expanded", "false");
    expect(row(CARDS), "the other row").toHaveAttribute("aria-expanded", "true");
  });

  it("CW-16 stays on the read it loaded with when a refresh brings an idle page a newer one", () => {
    const page = renderPage({ initial: withChecks(idleState()), initialTab: "checks" });

    page.refresh(closedByRun("a1"));

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.notRun);
    expect(screen.getByRole("button", { name: runChecksLabel })).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(screen.queryByRole("button", { name: openResultsLabel })).toBeNull();
  });

  it("CW-17 keeps the tab, the URL and the history length on a row and a details press (AC18)", () => {
    renderPage({ initial: finishedWith("a0", runnerError("a0")) });
    selectTab("checks");
    const urlBefore = window.location.href;
    const lengthBefore = window.history.length;

    // The row opened by itself on load, so its press closes it.
    const presses: { button: () => HTMLElement; expanded: string }[] = [
      { button: rawErrorButton, expanded: "true" },
      { button: () => row(CARDS), expanded: "false" },
    ];
    for (const { button, expanded } of presses) {
      fireEvent.click(button());

      expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(button()).toHaveAttribute("aria-expanded", expanded);
      expect(window.location.href).toBe(urlBefore);
      expect(window.history.length, "history length").toBe(lengthBefore);
    }
  });

  it("CW-18 draws the rows at the first read that succeeds after an unreadable load (AC113)", async () => {
    const page = renderPage({ initial: { kind: "failed" }, initialTab: "checks" });

    showBrowserTabAgain();
    await answerRead(page, { kind: "failed" });
    expect(document.querySelectorAll(ROW_SELECTOR), "after a failed re-read").toHaveLength(0);
    expect(screen.queryByText(checksEmptyText), "after a failed re-read").toBeNull();
    showBrowserTabAgain();
    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.failed);
  });

  it("CW-19 keeps a closed row's word, with no time, while another check runs (AC22)", () => {
    vi.setSystemTime(T1.getTime() + 12_000);
    // A timeout, whose time limit an open check's row would show.
    const latestResult: ResultView = { ...failure("a0"), status: "timeout" };
    const closed = checkOf(CARDS, {
      isClosed: true,
      isInNextRun: false,
      failedCount: 10,
      latestResult,
    });
    const state = runningState("a1", { checks: [runningRow(TESTS)] });

    renderPage({ initial: withChecks(state, [checkOf(TESTS), closed]), initialTab: "checks" });

    expect(row(TESTS)).toHaveTextContent(checkRunningTime("0:12", LIMIT_TEXT));
    expect(row(CARDS).textContent).toBe(`${closed.title}${checkStatusWords.closed}`);
  });
});

describe("a running row's time (F13.3)", () => {
  beforeEach(() => {
    vi.setSystemTime(T1);
  });

  it("CW-time-1 runs while the page reconnects and stops when it gives up", () => {
    const page = renderPage({ initial: runGoing(), initialTab: "checks" });
    act(() => lastStream(page).open());
    advance(18_000);
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:18", LIMIT_TEXT));

    act(() => lastStream(page).serverClose());
    advance(1000);
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:19", LIMIT_TEXT));
    advance(1000);
    act(() => lastStream(page).fail());
    advance(RECONNECT_DELAY_MS);
    act(() => lastStream(page).fail());
    advance(10_000);
    expect(vi.getTimerCount(), "timers left after the give-up").toBe(0);
    redrawRows();

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.running);
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:22", LIMIT_TEXT));
  });

  it.each([
    { id: "CW-time-2a", status: 404 },
    { id: "CW-time-2b", status: 401 },
  ])("$id stops when the stream is answered $status", ({ status }) => {
    const page = renderPage({ initial: runGoing(), initialTab: "checks" });
    advance(5000);

    act(() => lastStream(page).refuse(status));
    advance(10_000);
    redrawRows();

    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:05", LIMIT_TEXT));
  });

  it("CW-time-3 keeps the first instant when the session ends after the page gave up", async () => {
    const page = renderPage({ initial: runGoing(), initialTab: "checks" });
    giveUpAt22Seconds(page);
    advance(5000);

    showBrowserTabAgain();
    await answerRead(page, { kind: "unauthenticated" });
    redrawRows();

    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:22", LIMIT_TEXT));
  });

  it("CW-time-4 jumps to the real time on a reconnect and stops again at the next give-up", () => {
    const page = renderPage({ initial: runGoing(), initialTab: "checks" });
    giveUpAt22Seconds(page);
    advance(10_000);

    fireEvent.click(screen.getByRole("button", { name: reconnectLabel }));
    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:32", LIMIT_TEXT));
    act(() => lastStream(page).fail());
    advance(RECONNECT_DELAY_MS);
    act(() => lastStream(page).fail());
    advance(5000);
    redrawRows();

    expect(row(CARDS)).toHaveTextContent(checkRunningTime("0:34", LIMIT_TEXT));
  });
});

interface FocusRow {
  id: string;
  change: string;
  initial: CheckStateResult;
  arrange(page: Page): Promise<void>;
}

/** Run a1 goes on, and its cards check already ended in a runner error. */
function runGoingWithError(): CheckStateResult {
  const done: AttemptCheckView = {
    checkId: CARDS,
    state: "done",
    runningStartedAt: null,
    result: runnerError("a1"),
  };
  return withChecks(runningState("a1", { checks: [done] }));
}

function closedByRun(attemptId: string): CheckStateResult {
  const state = { ...finishedState(attemptId), outcome: "not-passed", closedCount: 1 } as const;
  return withChecks(state, [
    checkOf(TESTS),
    checkOf(CARDS, { isClosed: true, failedCount: 10, latestResult: failure(attemptId) }),
  ]);
}

describe("focus in an open check row (ia.md R2 item 2)", () => {
  it.each<FocusRow>([
    {
      id: "CW-focus-1a",
      change: "a run found going includes the check (B8)",
      initial: finishedWith("a0", runnerError("a0")),
      arrange: async (page) => {
        showBrowserTabAgain();
        await answerRead(page, runGoing());
      },
    },
    {
      id: "CW-focus-1b",
      change: "a newer run failed (B9)",
      initial: finishedWith("a0", runnerError("a0")),
      arrange: async (page) => {
        showBrowserTabAgain();
        await answerRead(page, finishedWith("a1", failure("a1")));
      },
    },
    {
      id: "CW-focus-1c",
      change: "a newer run closed the check (B10)",
      initial: finishedWith("a0", runnerError("a0")),
      arrange: async (page) => {
        showBrowserTabAgain();
        await answerRead(page, closedByRun("a1"));
      },
    },
    {
      id: "CW-focus-1d",
      change: "the end read holds another run's result (B14, B17)",
      initial: runGoingWithError(),
      arrange: async (page) => {
        endRun(page);
        await answerRead(page, finishedWith("a2", passedResult("a2")));
      },
    },
    {
      id: "CW-focus-1e",
      change: "a refused press finds the check closed (B31)",
      initial: finishedWith("a0", runnerError("a0")),
      arrange: async (page) => {
        pressRun();
        await answerStart(page, { kind: "refused", reason: "no-check-in-next-run" });
        await answerRead(page, closedByRun("a1"));
      },
    },
  ])("$id moves from a removed details button to its row: $change", async (focusRow) => {
    const page = renderPage({ initial: focusRow.initial, initialTab: "checks" });
    rawErrorButton().focus();

    await focusRow.arrange(page);

    expect(screen.queryByRole("button", { name: detailsLabel })).toBeNull();
    expect(row(CARDS)).toHaveFocus();
    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
  });

  it("CW-focus-2 stays on the details button, collapsed, when a new runner error comes", async () => {
    const page = renderPage({
      initial: finishedWith("a0", runnerError("a0")),
      initialTab: "checks",
    });
    const details = rawErrorButton();
    fireEvent.click(details);
    details.focus();
    const onRowFocus = vi.fn();
    row(CARDS).addEventListener("focus", onRowFocus);

    showBrowserTabAgain();
    await answerRead(page, finishedWith("a1", runnerError("a1", "another error")));

    expect(details).toHaveFocus();
    expect(onRowFocus).not.toHaveBeenCalled();
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("another error")).not.toBeVisible();
    fireEvent.click(details);
    expect(screen.getByText("another error"), "after one click").toBeVisible();
  });

  it.each<FocusRow>([
    {
      id: "CW-focus-3a",
      change: "the end read fails (B34)",
      initial: runGoingWithError(),
      arrange: async (page) => {
        endRun(page);
        await answerRead(page, { kind: "failed" });
      },
    },
    {
      id: "CW-focus-3b",
      change: "the session ends with no run followed (B35)",
      initial: finishedWith("a0", runnerError("a0")),
      arrange: async (page) => {
        showBrowserTabAgain();
        await answerRead(page, { kind: "unauthenticated" });
      },
    },
  ])("$id stays on the expanded details button when $change", async ({ initial, arrange }) => {
    const page = renderPage({ initial, initialTab: "checks" });
    fireEvent.click(rawErrorButton());
    rawErrorButton().focus();

    await arrange(page);

    expect(rawErrorButton()).toHaveFocus();
    expect(rawErrorButton()).toHaveAttribute("aria-expanded", "true");
  });

  it("CW-focus-4 does not move when the removed details button did not hold it", async () => {
    const page = renderPage({
      initial: finishedWith("a0", runnerError("a0")),
      initialTab: "checks",
    });
    row(TESTS).focus();
    // React gives focus back to an element that is still there after a commit, so the final focus
    // alone would hide a move.
    const onRowFocus = vi.fn();
    row(CARDS).addEventListener("focus", onRowFocus);

    showBrowserTabAgain();
    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(screen.queryByRole("button", { name: detailsLabel })).toBeNull();
    expect(row(TESTS)).toHaveFocus();
    expect(onRowFocus).not.toHaveBeenCalled();
  });

  it("CW-focus-5 stays on the same row button from the found run to its end (AC27)", async () => {
    const page = renderPage({ initial: withChecks(idleState()), initialTab: "checks" });
    const button = row(CARDS);
    button.focus();

    showBrowserTabAgain();
    await answerRead(page, runGoing());
    expect(button).toHaveTextContent(checkStatusWords.running);
    expect(button).toHaveFocus();
    act(() => lastStream(page).event({ type: "result", checkId: CARDS, result: failure("a1") }));
    expect(button).toHaveTextContent(checkStatusWords.failed);
    expect(button).toHaveFocus();
    endRun(page);
    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(row(CARDS)).toBe(button);
    expect(button).toHaveFocus();
  });

  it("CW-focus-6 moves to the row when a refused press finds a run going with the check (AC114)", async () => {
    const page = renderPage({
      initial: finishedWith("a0", runnerError("a0")),
      initialTab: "checks",
    });
    pressRun();
    rawErrorButton().focus();

    await answerStart(page, { kind: "refused", reason: "no-check-in-next-run" });
    await answerRead(page, runGoing());

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.running);
    expect(screen.queryByRole("button", { name: detailsLabel })).toBeNull();
    expect(row(CARDS)).toHaveFocus();
  });

  it("CW-focus-7 stays on the details button when the end read is answered 401 (AC115 f)", async () => {
    const page = renderPage({ initial: runGoingWithError(), initialTab: "checks" });
    const details = rawErrorButton();
    details.focus();

    endRun(page);
    await answerRead(page, { kind: "unauthenticated" });

    expect(row(TESTS)).toBeInTheDocument();
    expect(row(CARDS)).toHaveTextContent(checkStatusWords.runnerError);
    expect(details).toHaveFocus();
  });
});

interface LoadRow {
  id: string;
  result: string;
  initial: CheckStateResult;
  expanded: "true" | "false";
}

/** One cards check, finished in a0, with `fields` over the default check. */
function loadedWith(fields: Partial<CheckView>): CheckStateResult {
  return withChecks(finishedState("a0"), [checkOf(CARDS, fields)]);
}

function quizWith(fields: Partial<CheckView>): CheckStateResult {
  return loadedWith({ kind: "quiz", timeoutSec: null, ...fields });
}

/** The cards row shows the result of `attemptId`, a failure, from the run's stream (B18). */
async function streamFailure(page: Page, attemptId: string): Promise<void> {
  pressRun();
  await answerStart(page, { kind: "started", attemptId });
  act(() => lastStream(page).event({ type: "result", checkId: CARDS, result: failure(attemptId) }));
}

describe("a row that opens by itself (AC132)", () => {
  it.each<LoadRow>([
    {
      id: "CW-open-load-a",
      result: "a counted failure",
      initial: loadedWith({ latestResult: failure("a0") }),
      expanded: "true",
    },
    {
      id: "CW-open-load-b",
      result: "a failure that spent the budget",
      initial: loadedWith({ latestResult: { ...failure("a0"), isBudgetExhausted: true } }),
      expanded: "true",
    },
    {
      id: "CW-open-load-c",
      result: "a counted timeout",
      initial: loadedWith({ latestResult: { ...failure("a0"), status: "timeout" } }),
      expanded: "true",
    },
    {
      id: "CW-open-load-d",
      result: "a timeout that did not count",
      initial: loadedWith({
        latestResult: { ...failure("a0"), status: "timeout", isCounted: false },
      }),
      expanded: "true",
    },
    {
      id: "CW-open-load-e",
      result: "a format error",
      initial: loadedWith({
        latestResult: { ...failure("a0"), isCounted: false, isFormatError: true },
      }),
      expanded: "true",
    },
    {
      id: "CW-open-load-f",
      result: "a runner error",
      initial: loadedWith({ latestResult: runnerError("a0") }),
      expanded: "true",
    },
    {
      id: "CW-open-load-g",
      result: "the failure that closed the check",
      initial: loadedWith({ isClosed: true, failedCount: 10, latestResult: failure("a0") }),
      expanded: "true",
    },
    {
      id: "CW-open-load-h",
      result: "a failure after a pass",
      initial: loadedWith({ hasPassed: true, latestResult: failure("a0") }),
      expanded: "true",
    },
    {
      id: "CW-open-load-i",
      result: "a runner error in the entry of a run going (B3)",
      initial: runGoingWithError(),
      expanded: "true",
    },
    {
      id: "CW-open-load-j",
      result: "a quiz not passed",
      initial: quizWith({ failedCount: 1, attemptLimit: 3, latestResult: failure("a0") }),
      expanded: "true",
    },
    {
      id: "CW-open-load-k",
      result: "a quiz closed by its failures",
      initial: quizWith({
        isClosed: true,
        failedCount: 3,
        attemptLimit: 3,
        latestResult: failure("a0"),
      }),
      expanded: "true",
    },
    {
      id: "CW-open-load-l",
      result: "no result",
      initial: loadedWith({ latestResult: null }),
      expanded: "false",
    },
    {
      id: "CW-open-load-m",
      result: "a pass",
      initial: loadedWith({ latestResult: passedResult("a0") }),
      expanded: "false",
    },
    {
      id: "CW-open-load-n",
      result: "a quiz with no answers sent",
      initial: quizWith({ failedCount: 0, attemptLimit: 3, latestResult: null }),
      expanded: "false",
    },
    {
      id: "CW-open-load-o",
      result: "a quiz passed",
      initial: quizWith({ hasPassed: true, latestResult: passedResult("a0") }),
      expanded: "false",
    },
  ])(
    "$id has aria-expanded $expanded in the server HTML and after hydration with $result",
    ({ initial, expanded }) => {
      let serverExpanded: string | null | undefined;

      const page = renderPage({
        initial,
        initialTab: "checks",
        prerender: (tree) => {
          const container = document.body.appendChild(document.createElement("div"));
          container.innerHTML = renderToString(tree);
          serverExpanded = container
            .querySelector(`[data-check-row='${CARDS}']`)
            ?.getAttribute("aria-expanded");
          return container;
        },
      });

      expect(serverExpanded, "in the server HTML").toBe(expanded);
      expect(row(CARDS), "after hydration").toHaveAttribute("aria-expanded", expanded);
      expect(page.hydrationErrors).toEqual([]);
    },
  );

  it("CW-open-b29 takes the defaults at the first read that succeeds after an unreadable load", async () => {
    const page = renderPage({ initial: { kind: "failed" }, initialTab: "checks" });

    showBrowserTabAgain();
    await answerRead(
      page,
      withChecks(finishedState("a1"), [
        checkOf(TESTS, { latestResult: passedResult("a1") }),
        checkOf(CARDS, { latestResult: failure("a1") }),
      ]),
    );

    expect(row(CARDS), "the failed check").toHaveAttribute("aria-expanded", "true");
    expect(row(TESTS), "the passed check").toHaveAttribute("aria-expanded", "false");
  });

  it("CW-open-stream opens a row the learner closed before the run when its result is not a pass", async () => {
    const page = renderPage({ initial: finishedWith("a0", failure("a0")), initialTab: "checks" });
    expect(row(CARDS), "on load").toHaveAttribute("aria-expanded", "true");
    fireEvent.click(row(CARDS));
    expect(row(CARDS), "closed by the press").toHaveAttribute("aria-expanded", "false");

    await streamFailure(page, "a1");

    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
  });

  it("CW-open-task-tab opens the row while the task tab is selected, shown on the return", async () => {
    const page = renderPage({ initial: finishedWith("a0", failure("a0")), initialTab: "checks" });
    expect(row(CARDS), "on load").toHaveAttribute("aria-expanded", "true");
    fireEvent.click(row(CARDS));
    expect(row(CARDS), "closed by the press").toHaveAttribute("aria-expanded", "false");
    pressRun();
    await answerStart(page, { kind: "started", attemptId: "a1" });
    selectTab("task");

    act(() => lastStream(page).event({ type: "result", checkId: CARDS, result: failure("a1") }));
    selectTab("checks");

    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
  });

  it("CW-open-read opens a closed row on a re-read that brings a newer failure (B9)", async () => {
    const page = renderPage({ initial: finishedWith("a0", failure("a0")), initialTab: "checks" });
    expect(row(CARDS), "on load").toHaveAttribute("aria-expanded", "true");
    fireEvent.click(row(CARDS));
    expect(row(CARDS), "closed by the press").toHaveAttribute("aria-expanded", "false");

    showBrowserTabAgain();
    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
  });

  it("CW-open-pass never closes an open row on a pass", async () => {
    const page = renderPage({ initial: finishedWith("a0", failure("a0")), initialTab: "checks" });
    expect(row(CARDS), "on load").toHaveAttribute("aria-expanded", "true");

    pressRun();
    await answerStart(page, { kind: "started", attemptId: "a1" });
    act(() =>
      lastStream(page).event({ type: "result", checkId: CARDS, result: passedResult("a1") }),
    );
    expect(row(CARDS), "after the streamed pass").toHaveAttribute("aria-expanded", "true");
    endRun(page);
    await answerRead(page, finishedWith("a1", passedResult("a1")));

    expect(row(CARDS), "after the end read").toHaveAttribute("aria-expanded", "true");
  });

  it("CW-open-closed keeps a closed row closed until the next result that is not a pass", async () => {
    const page = renderPage({ initial: withChecks(idleState()), initialTab: "checks" });
    expect(row(CARDS), "on load with no result").toHaveAttribute("aria-expanded", "false");
    await streamFailure(page, "a1");
    expect(row(CARDS), "after B18").toHaveAttribute("aria-expanded", "true");
    fireEvent.click(row(CARDS));

    endRun(page);
    await answerRead(page, finishedWith("a1", failure("a1")));
    expect(row(CARDS), "the same result read at B19").toHaveAttribute("aria-expanded", "false");
    selectTab("task");
    selectTab("checks");
    expect(row(CARDS), "after a tab switch").toHaveAttribute("aria-expanded", "false");
    showBrowserTabAgain();
    await answerRead(page, finishedWith("a1", failure("a1")));
    expect(row(CARDS), "after a re-read with nothing newer (B11)").toHaveAttribute(
      "aria-expanded",
      "false",
    );
    pressRun();
    await answerStart(page, { kind: "started", attemptId: "a2" });
    act(() => lastStream(page).event({ type: "queued", checkId: CARDS }));
    expect(row(CARDS), "after the run's start").toHaveAttribute("aria-expanded", "false");
    act(() => lastStream(page).event({ type: "result", checkId: CARDS, result: failure("a2") }));

    expect(row(CARDS), "after the next failure").toHaveAttribute("aria-expanded", "true");
  });

  it("CW-open-step keeps the rows through a same-route step change and still opens on a newer result", async () => {
    const page = renderPage({ initial: finishedWith("a0", failure("a0")), initialTab: "checks" });
    expect(row(CARDS), "on load").toHaveAttribute("aria-expanded", "true");
    fireEvent.click(row(CARDS));
    expect(row(CARDS), "closed by the press").toHaveAttribute("aria-expanded", "false");

    page.refresh(finishedWith("a0", failure("a0")));
    expect(row(CARDS), "after the step change").toHaveAttribute("aria-expanded", "false");
    showBrowserTabAgain();
    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(row(CARDS), "after a newer failure").toHaveAttribute("aria-expanded", "true");
  });

  it.each<{ id: string; place: string; focused: () => HTMLElement }>([
    {
      id: "CW-open-focus-a",
      place: "the run button",
      focused: () => screen.getByRole("button", { name: runChecksLabel }),
    },
    { id: "CW-open-focus-b", place: "another row's button", focused: () => row(TESTS) },
    {
      id: "CW-open-focus-c",
      place: "the details button inside another row's panel",
      focused: rawErrorButton,
    },
  ])("$id leaves focus on $place when a row opens by itself", ({ focused }) => {
    const checks = [checkOf(TESTS, { latestResult: runnerError("a0") }), checkOf(CARDS)];
    const state = runningState("a1", { checks: [runningRow(CARDS)] });
    const page = renderPage({ initial: withChecks(state, checks), initialTab: "checks" });
    const target = focused();
    target.focus();
    // React gives focus back to an element that is still there after a commit, so the final focus
    // alone would hide a move.
    const onRowFocus = vi.fn();
    row(CARDS).addEventListener("focus", onRowFocus);

    act(() => lastStream(page).event({ type: "result", checkId: CARDS, result: failure("a1") }));

    expect(target).toHaveFocus();
    expect(onRowFocus).not.toHaveBeenCalled();
    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
  });

  it("CW-open-results still focuses the checks heading with a row open", () => {
    renderPage({ initial: closedByRun("a1"), initialTab: "task" });

    pressOpenResults();

    expect(document.activeElement).toHaveAttribute("id", "checks-heading");
    expect(row(CARDS)).toHaveAttribute("aria-expanded", "true");
  });
});

const UNREADABLE: CheckStateResult = { kind: "failed" };

function retryButton(): HTMLElement {
  return screen.getByRole("button", { name: retryLabel });
}

function errorTitle(): HTMLElement {
  return screen.getByRole("heading", { level: 3, name: checkStateErrorTitle });
}

function panelHeading(): HTMLElement {
  return screen.getByRole("heading", { level: 2, name: checksHeading });
}

function checksPanel(): HTMLElement {
  const panel = document.getElementById(LESSON_PANEL_IDS.checks);
  if (panel === null) throw new Error("no checks panel");
  return panel;
}

function runButton(): HTMLElement {
  return screen.getByRole("button", { name: runChecksLabel });
}

async function answerNth(page: Page, index: number, value: CheckStateResult): Promise<void> {
  const pending = page.reads[index];
  if (pending === undefined) throw new Error(`no read ${index}`);
  await act(async () => pending.resolve(value));
}

describe("the check-state error (B28, AC113)", () => {
  it("CE-1 replaces the rows under the heading with a static Alert, its h3 and retry", () => {
    renderPage({ initial: UNREADABLE, initialTab: "checks" });

    const alert = errorTitle().closest('[data-slot="alert"]');
    expect(alert).not.toBeNull();
    expect(alert).not.toHaveAttribute("role");
    expect(alert).toHaveAttribute("data-focus-fallback", "#checks-heading");
    expect(panelHeading().nextElementSibling).toBe(alert);
    expect(errorTitle()).toHaveAttribute("tabindex", "-1");
    expect(retryButton()).toHaveAccessibleDescription(checkStateErrorTitle);
    expect(retryButton()).not.toHaveAttribute("aria-disabled");
    expect(document.querySelectorAll(ROW_SELECTOR)).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  // Stepan's answer on #425: a 401 on load is no read failure, and the tab keeps only its heading.
  it("CE-2 shows only the heading after a load answered 401", async () => {
    renderPage({ initial: { kind: "unauthenticated" }, initialTab: "checks" });
    await act(async () => undefined);

    expect(within(checksPanel()).getAllByRole("heading")).toEqual([panelHeading()]);
    expect(within(checksPanel()).queryByRole("button")).toBeNull();
    expect(checksPanel().querySelector('[data-slot="alert"]')).toBeNull();
  });

  it("CE-3 a press focuses the retry button and reads once; a second press reads nothing", () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    runButton().focus();

    fireEvent.click(retryButton());
    expect(retryButton()).toHaveFocus();
    runButton().focus();
    fireEvent.click(retryButton());

    expect(retryButton()).toHaveFocus();
    expect(page.reads).toHaveLength(1);
    expect(errorTitle()).toBeInTheDocument();
  });

  it("CE-4a draws the rows when the retry loads and focuses the panel heading", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    fireEvent.click(retryButton());

    await answerRead(page, finishedWith("a1", failure("a1")));

    expect(row(CARDS)).toHaveTextContent(checkStatusWords.failed);
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(panelHeading()).toHaveFocus();
  });

  it("CE-4b moves focus from the panel itself to its heading when the retry loads", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    fireEvent.click(retryButton());
    checksPanel().focus();

    await answerRead(page, stateResult(closedState()));

    expect(panelHeading()).toHaveFocus();
  });

  it("CE-5 focuses the error heading each time the retry fails; the Alert stays", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    const button = retryButton();

    for (const attempt of [1, 2]) {
      fireEvent.click(button);
      expect(button, `press ${attempt}`).toHaveFocus();
      await answerRead(page, UNREADABLE);
      expect(errorTitle(), `answer ${attempt}`).toHaveFocus();
    }

    expect(retryButton()).toBe(button);
    expect(page.reads).toHaveLength(2);
  });

  it.each<{ id: string; answer: CheckStateResult }>([
    { id: "CE-6a", answer: finishedWith("a1", failure("a1")) },
    { id: "CE-6b", answer: UNREADABLE },
  ])("$id leaves focus where the learner moved it out of the panel", async ({ answer }) => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    fireEvent.click(retryButton());
    runButton().focus();

    await answerRead(page, answer);

    expect(runButton()).toHaveFocus();
  });

  it("CE-7 moves no focus for a retry answered after the learner went to another tab", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    fireEvent.click(retryButton());
    const taskTab = screen.getByRole("tab", { name: taskTabLabel });
    taskTab.focus();
    selectTab("task");

    await answerRead(page, UNREADABLE);
    expect(taskTab).toHaveFocus();
    selectTab("checks");

    expect(errorTitle()).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: checksTabLabel })).toHaveFocus();
  });

  it("CE-8 keeps the retry and its focus after a 401, aria-disabled with the reason", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    const button = retryButton();
    fireEvent.click(button);

    await answerRead(page, { kind: "unauthenticated" });

    expect(retryButton()).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(`${signInAgainFirstReason} ${checkStateErrorTitle}`);
    panelHeading().focus();
    fireEvent.click(button);
    expect(panelHeading()).toHaveFocus();
    expect(page.reads).toHaveLength(1);
  });

  it.each<{ id: string; focused: () => HTMLElement; target: () => HTMLElement }>([
    { id: "CE-9a", focused: retryButton, target: panelHeading },
    { id: "CE-9b", focused: errorTitle, target: panelHeading },
    { id: "CE-9c", focused: runButton, target: runButton },
  ])(
    "$id moves focus to the heading only from inside the error when another read replaces it",
    async ({ focused, target }) => {
      const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
      focused().focus();

      showBrowserTabAgain();
      await answerRead(page, finishedWith("a1", failure("a1")));

      expect(row(CARDS)).toBeInTheDocument();
      expect(target()).toHaveFocus();
    },
  );

  it("CE-10 keeps the error and focus on its retry through a run started from it", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    retryButton().focus();
    fireEvent.click(runButton());
    await answerStart(page, { kind: "started", attemptId: "a1" });
    await answerRead(page, UNREADABLE);

    act(() => lastStream(page).event({ type: "queued", checkId: CARDS }));
    expect(retryButton()).toHaveFocus();
    act(() => lastStream(page).refuse(404));

    expect(retryButton()).toHaveFocus();
    expect(errorTitle()).toBeInTheDocument();
    expect(document.querySelectorAll(ROW_SELECTOR)).toHaveLength(0);
  });

  it("CE-11 moves no focus for a retry answered after another read left the error", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    showBrowserTabAgain();
    fireEvent.click(retryButton());
    await answerNth(page, 0, finishedWith("a1", failure("a1")));
    expect(panelHeading()).toHaveFocus();
    row(CARDS).focus();

    await answerNth(page, 1, finishedWith("a2", failure("a2")));

    expect(row(CARDS)).toHaveFocus();
  });

  // A failed read after a good one keeps the state and sets isStateUnreadable (B30, B34).
  it.each<{ id: string; read: string; initial: CheckStateResult; arrange(page: Page): void }>([
    {
      id: "CE-12a",
      read: "the end read of a run",
      initial: runGoingWithError(),
      arrange: (page) => endRun(page),
    },
    {
      id: "CE-12b",
      read: "a visibility read in idle",
      initial: finishedWith("a1", failure("a1")),
      arrange: () => showBrowserTabAgain(),
    },
  ])("$id keeps the rows and draws no error when $read fails", async ({ initial, arrange }) => {
    const page = renderPage({ initial, initialTab: "checks" });
    arrange(page);

    await answerRead(page, UNREADABLE);

    expect(document.querySelectorAll(ROW_SELECTOR).length).toBeGreaterThan(0);
    expect(checksPanel().querySelector('[data-slot="alert"]')).toBeNull();
    expect(screen.queryByRole("button", { name: retryLabel })).toBeNull();
  });
});

const DEEP_LINK_ATTEMPT_ID = "6f1c2a9e-4b7d-4e2a-9c3f-8d5b1e7a0c42";

function arriveWith(query: string): void {
  router.searchParams = new URLSearchParams(query);
}

describe("the attempt deep link while the check state cannot be read (row 6, AC63, AC113)", () => {
  it.each([
    `tab=checks&attempt=${DEEP_LINK_ATTEMPT_ID}`,
    "tab=checks&attempt=not-an-attempt-id",
    "tab=checks&attempt=",
  ])("AD-1 moves focus to the error h3 on load for attempt %s", (query) => {
    arriveWith(query);

    renderPage({ initial: UNREADABLE, initialTab: "checks" });

    expect(errorTitle()).toHaveFocus();
  });

  it.each<{
    id: string;
    case: string;
    query: string;
    initial: CheckStateResult;
    expectShown?(): void;
  }>([
    {
      id: "AD-2a",
      case: "no attempt",
      query: "tab=checks",
      initial: UNREADABLE,
      expectShown: () => expect(errorTitle()).toBeInTheDocument(),
    },
    {
      id: "AD-2b",
      case: "no tab",
      query: `attempt=${DEEP_LINK_ATTEMPT_ID}`,
      initial: UNREADABLE,
      expectShown: () => expect(screen.queryByRole("heading", { level: 3 })).toBeNull(),
    },
    {
      id: "AD-2c",
      case: "attempt given twice",
      query: "tab=checks&attempt=a&attempt=b",
      initial: UNREADABLE,
    },
    {
      id: "AD-2d",
      case: "the state was read",
      query: `tab=checks&attempt=${DEEP_LINK_ATTEMPT_ID}`,
      initial: stateResult(idleState()),
    },
    {
      id: "AD-2e",
      case: "the load answered 401",
      query: `tab=checks&attempt=${DEEP_LINK_ATTEMPT_ID}`,
      initial: { kind: "unauthenticated" },
    },
  ])("$id moves no focus on load: $case", async ({ query, initial, expectShown }) => {
    arriveWith(query);
    renderPage({ initial, initialTab: "checks" });
    await act(async () => undefined);

    expectShown?.();
    expect(document.body).toHaveFocus();
  });

  it("AD-3 a later selection of the checks tab moves no focus to the h3", () => {
    const query = `tab=checks&attempt=${DEEP_LINK_ATTEMPT_ID}`;
    arriveWith(query);
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    const checksTrigger = document.getElementById(LESSON_TRIGGER_IDS.checks);
    if (checksTrigger === null) throw new Error("no checks tab");
    checksTrigger.focus();
    selectTab("task");
    selectTab("checks");

    // Next syncs useSearchParams in a transition after writeTabParam's replaceState, so in a later render than the
    // tab change: the same entries in a new object.
    arriveWith(query);
    page.rerender(true);

    expect(errorTitle()).toBeInTheDocument();
    expect(checksTrigger).toHaveFocus();
  });

  it("AD-4 a new view after load moves no focus to the h3", () => {
    arriveWith(`tab=checks&attempt=${DEEP_LINK_ATTEMPT_ID}`);
    renderPage({ initial: UNREADABLE, initialTab: "checks" });
    runButton().focus();

    // A run start publishes a new view, so LessonTabs renders again with a new checkView.
    fireEvent.click(runButton());

    expect(errorTitle()).toBeInTheDocument();
    expect(runButton()).toHaveFocus();
  });
});

// AH (#713): the attempt history below the check rows, its error state and retry, its re-read after
// a run, and the attempt deep link rows 1-5. The fixture goes through the server's builder, so the
// list order, the numbers and the result order are the builder's.
const HISTORY_LESSON = lessonWith([commandCheck(TESTS), commandCheck(CARDS)]);
const REMOVED_CHECK = "removed-check";
const HISTORY_RAW_ERROR = "exec: removed: not found";
const HISTORY_MESSAGE = "3 of 6 are wrong";
const OLD = attemptId(0);
const PLAIN = attemptId(1);
const RECENT = attemptId(2);
const NEXT_RUN = attemptId(3);
const HISTORY_SPECS: AttemptSpec[] = [
  {
    results: [
      { checkId: REMOVED_CHECK, status: "error", rawError: HISTORY_RAW_ERROR },
      { checkId: CARDS, status: "passed" },
      { checkId: TESTS, status: "passed" },
    ],
  },
  { status: "error", results: [] },
  {
    results: [
      { checkId: CARDS, status: "failed", message: HISTORY_MESSAGE },
      { checkId: TESTS, status: "passed" },
    ],
  },
];
const NEXT_RUN_SPEC: AttemptSpec = { results: [{ checkId: CARDS, status: "failed" }] };

function historyOf(specs: AttemptSpec[] = HISTORY_SPECS): HistoryResult {
  const facts = lessonFacts(HISTORY_LESSON.checks, specs);
  const history = toAttemptHistory(
    HISTORY_LESSON,
    facts.attempts,
    evaluateLesson(facts),
    new Map(),
  );
  return { kind: "history", history };
}

function historyAttempt(id: string): HistoryAttemptView {
  const result = historyOf([...HISTORY_SPECS, NEXT_RUN_SPEC]);
  const found =
    result.kind === "history"
      ? result.history.attempts.find((attempt) => attempt.attemptId === id)
      : undefined;
  if (found === undefined) throw new Error(`no attempt ${id} in the fixture`);
  return found;
}

function attemptDate(id: string): string {
  return formatAttemptDate(historyAttempt(id).startedAt, new Date());
}

function historyHeadingElement(): HTMLElement {
  const heading = document.getElementById("history-heading");
  if (heading === null) throw new Error("no history heading");
  return heading;
}

function historySection(): HTMLElement {
  const section = historyHeadingElement().closest("section");
  if (section === null) throw new Error("the history heading is in no section");
  return section;
}

function attemptElement(id: string): HTMLElement {
  const element = document.getElementById(`history-attempt-${id}`);
  if (element === null) throw new Error(`no element of the attempt ${id}`);
  return element;
}

function historyItemIds(): string[] {
  const list = screen.getByRole("list", { name: historyHeading });
  return Array.from(list.children).map(
    (item) => (item.id === "" ? item.querySelector("button")?.id : item.id) ?? "",
  );
}

function expandedAttemptIds(): string[] {
  return Array.from(
    document.querySelectorAll('[id^="history-attempt-"][aria-expanded="true"]'),
    (element) => element.id,
  );
}

function historyRetryButton(): HTMLElement {
  return within(historySection()).getByRole("button", { name: retryLabel });
}

async function answerHistory(page: Page, value: HistoryResult | Error): Promise<void> {
  const pending = page.historyReads.at(-1);
  if (pending === undefined) throw new Error("no history read to answer");
  await act(async () => (value instanceof Error ? pending.reject(value) : pending.resolve(value)));
}

/** A run of the cards check from the press to its end read; the end read moves the run baseline. */
async function runToEnd(page: Page): Promise<void> {
  fireEvent.click(runButton());
  await answerStart(page, { kind: "started", attemptId: NEXT_RUN });
  endRun(page);
  await answerRead(page, finishedWith(NEXT_RUN, failure(NEXT_RUN)));
}

const AFTER_RECENT = finishedWith(RECENT, failure(RECENT));
const UNKNOWN_ATTEMPT = "9d1f6c8a-0e2b-4d93-b8e2-d4f63a5c4e7b";

describe("the attempt history (AH, #713)", () => {
  it("AH-L1 lists finished attempts newest first below the check rows, named by number, date and summary", () => {
    renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });

    const section = historySection();
    const rowList = row(CARDS).closest("ul");
    expect(rowList?.compareDocumentPosition(section)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(historyItemIds()).toEqual([RECENT, PLAIN, OLD].map((id) => `history-attempt-${id}`));
    const recentName = `№ 3. ${attemptDate(RECENT)}. ${attemptSummaryPassed(1, 2)}`;
    const oldName = `№ 1. ${attemptDate(OLD)}. ${attemptSummaryPassed(2, 3)}. ${attemptSummaryNotCountedNote(1)}`;
    // A button's name is its text. dom-accessibility-api trims the hidden ". " joins, which
    // Playwright's name computation keeps, so the text is compared here and the name by e2e AH-1.
    expect(attemptElement(RECENT).tagName).toBe("BUTTON");
    expect(attemptElement(RECENT).textContent).toBe(recentName);
    expect(attemptElement(OLD).textContent).toBe(oldName);
    const icons = [RECENT, PLAIN, OLD].map((id) =>
      attemptElement(id).querySelector("svg")?.getAttribute("data-status"),
    );
    expect(icons).toEqual(["destructive", "warning", "warning"]);
    expect(within(checksPanel()).queryByRole("region")).toBeNull();
    expect(attemptElement(RECENT).querySelector("time")).toHaveAttribute(
      "datetime",
      historyAttempt(RECENT).startedAt.toISOString(),
    );
    expect(section.querySelectorAll(ROW_SELECTOR)).toHaveLength(0);
  });

  it("AH-L2 shows an attempt without results as a plain item that takes focus only from script", () => {
    renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });

    const plain = attemptElement(PLAIN);
    expect(plain.tagName).toBe("LI");
    expect(plain).toHaveAttribute("tabindex", "-1");
    expect(within(plain).queryByRole("button")).toBeNull();
    expect(plain).toHaveTextContent(`№ 2. ${attemptDate(PLAIN)}. ${checkStatusWords.runnerError}`);
  });

  it("AH-L3 opens an attempt's panel in place: lesson order, each result's own word, the message verbatim", () => {
    const stickyPass = checkOf(CARDS, { hasPassed: true, latestResult: failure(RECENT) });
    const initial = withChecks(finishedState(RECENT), [checkOf(TESTS), stickyPass]);
    renderPage({ initial, initialTab: "checks", history: historyOf() });
    const search = window.location.search;

    attemptElement(RECENT).focus();
    fireEvent.click(attemptElement(RECENT));
    fireEvent.click(attemptElement(OLD));

    expect(attemptElement(RECENT)).toHaveAttribute("aria-expanded", "true");
    expect(attemptElement(RECENT)).toHaveFocus();
    expect(window.location.search).toBe(search);
    expect(row(CARDS)).toHaveTextContent(checkStatusWords.passed);
    const recentResults = within(panelOf(attemptElement(RECENT))).getAllByRole("listitem");
    expect(recentResults.map((item) => item.firstElementChild?.textContent)).toEqual([
      "Check tests",
      "Check cards",
    ]);
    expect(recentResults[1]).toHaveTextContent(checkStatusWords.failed);
    expect(within(panelOf(attemptElement(RECENT))).getByText(HISTORY_MESSAGE).tagName).toBe("PRE");
    const oldResults = within(panelOf(attemptElement(OLD))).getAllByRole("listitem");
    expect(oldResults.map((item) => item.firstElementChild?.textContent)).toEqual([
      "Check tests",
      "Check cards",
      REMOVED_CHECK,
    ]);
    expect(oldResults[2]?.querySelector("code")).toHaveTextContent(REMOVED_CHECK);
    expect(oldResults[2]).toHaveTextContent(historyRemovedCheckNote);
    const details = within(panelOf(attemptElement(OLD))).getByRole("button", {
      name: detailsLabel,
    });
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(within(panelOf(attemptElement(OLD))).getByText(HISTORY_RAW_ERROR)).not.toBeVisible();
  });

  it("AH-E0 holds the long empty text before any run and the short one alone after the first event", async () => {
    const page = renderPage({
      initial: withChecks(idleState()),
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });

    expect(screen.getAllByText(checksEmptyText)).toEqual([
      within(historySection()).getByText(checksEmptyText),
    ]);
    pressRun();
    await answerStart(page, { kind: "started", attemptId: NEXT_RUN });
    act(() => lastStream(page).event({ type: "queued", checkId: CARDS }));

    expect(screen.queryByText(checksEmptyText)).toBeNull();
    expect(within(historySection()).getByText(historyEmptyText)).toBeInTheDocument();
  });

  it.each<{ state: string; history: HistoryResult; failRereadAfterRun?: boolean }>([
    { state: "loaded", history: historyOf() },
    { state: "empty", history: EMPTY_HISTORY },
    { state: "error", history: { kind: "failed" } },
    {
      state: "error after a failed first re-read, at the failure",
      history: EMPTY_HISTORY,
      failRereadAfterRun: true,
    },
  ])(
    "AH-SC1 keeps the status container present and empty: $state",
    async ({ history, failRereadAfterRun }) => {
      const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history });
      if (failRereadAfterRun === true) {
        await runToEnd(page);
        await answerHistory(page, { kind: "failed" });
        expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
      }

      const container = document.getElementById("history-status");
      expect(container).toHaveAttribute("role", "status");
      expect(container).toHaveAttribute("aria-live", "polite");
      expect(container?.textContent).toBe("");
      expect(historySection()).toContainElement(container);
    },
  );

  it("AH-D1 leaves the date out of the server HTML and writes it in the browser's zone after hydration", () => {
    let serverDateTime: string | null = null;
    let serverDateText: string | null = null;

    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: historyOf(),
      prerender: (tree) => {
        const container = document.body.appendChild(document.createElement("div"));
        container.innerHTML = renderToString(tree);
        const time = container.querySelector(`[id="history-attempt-${RECENT}"] time`);
        serverDateTime = time?.getAttribute("datetime") ?? null;
        serverDateText = time?.textContent ?? null;
        return container;
      },
    });

    expect(serverDateTime).toBe(historyAttempt(RECENT).startedAt.toISOString());
    expect(serverDateText).toBe("");
    expect(page.hydrationErrors).toEqual([]);
    expect(attemptElement(RECENT).querySelector("time")).toHaveTextContent(attemptDate(RECENT));
  });

  it.each<{ row: string; attempt: string; expanded: string[] }>([
    { row: "row 1", attempt: RECENT, expanded: [`history-attempt-${RECENT}`] },
    { row: "row 2", attempt: PLAIN, expanded: [] },
  ])(
    "AH-AD1 $row focuses its target on mount, its panel open in the server HTML",
    ({ attempt, expanded }) => {
      arriveWith(`tab=checks&attempt=${attempt}`);
      let serverExpanded: string[] = [];

      renderPage({
        initial: AFTER_RECENT,
        initialTab: "checks",
        history: historyOf(),
        prerender: (tree) => {
          const container = document.body.appendChild(document.createElement("div"));
          container.innerHTML = renderToString(tree);
          serverExpanded = Array.from(
            container.querySelectorAll('[id^="history-attempt-"][aria-expanded="true"]'),
            (element) => element.id,
          );
          return container;
        },
      });

      expect(serverExpanded).toEqual(expanded);
      expect(attemptElement(attempt)).toHaveFocus();
    },
  );

  it.each<{ list: string; history: HistoryResult; after: string }>([
    { list: "earlier attempts", history: historyOf(), after: "" },
    { list: "an empty history", history: EMPTY_HISTORY, after: historyEmptyText },
  ])(
    "AH-AD3 row 3 focuses the h3 for the running attempt, with $list",
    async ({ history, after }) => {
      arriveWith("tab=checks&attempt=a1");

      renderPage({ initial: runGoing(), initialTab: "checks", history });
      await act(async () => undefined);

      expect(historyHeadingElement()).toHaveFocus();
      expect(expandedAttemptIds()).toEqual([]);
      if (after !== "") {
        expect(within(historySection()).getByText(historyEmptyText).textContent).toBe(after);
      }
    },
  );

  it.each<{ row: string; attempt: string; history: HistoryResult; target: () => Element }>([
    { row: "row 4", attempt: "a1", history: { kind: "failed" }, target: historyHeadingElement },
    {
      row: "row 4",
      attempt: UNKNOWN_ATTEMPT,
      history: { kind: "failed" },
      target: historyHeadingElement,
    },
    { row: "row 4", attempt: "x", history: { kind: "failed" }, target: historyHeadingElement },
    { row: "row 5", attempt: UNKNOWN_ATTEMPT, history: historyOf(), target: () => document.body },
    { row: "row 5", attempt: "x", history: historyOf(), target: () => document.body },
  ])("AH-AD4 $row on load with attempt $attempt", async ({ attempt, history, target }) => {
    arriveWith(`tab=checks&attempt=${attempt}`);

    renderPage({ initial: runGoing(), initialTab: "checks", history });
    await act(async () => undefined);

    expect(target()).toHaveFocus();
    expect(expandedAttemptIds()).toEqual([]);
  });

  it("AH-AD6 the deep link moves focus once: a run and a re-read after load do not pull it back, and a tab switch keeps the open set", async () => {
    const query = `tab=checks&attempt=${RECENT}`;
    arriveWith(query);
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });
    expect(attemptElement(RECENT)).toHaveFocus();

    runButton().focus();
    // A run start publishes a new view, so LessonTabs renders again with a new checkView.
    fireEvent.click(runButton());
    await answerStart(page, { kind: "started", attemptId: NEXT_RUN });
    expect(runButton(), "after the start").toHaveFocus();
    endRun(page);
    await answerRead(page, finishedWith(NEXT_RUN, failure(NEXT_RUN)));
    expect(runButton(), "after the end read").toHaveFocus();
    await answerHistory(page, historyOf([...HISTORY_SPECS, NEXT_RUN_SPEC]));
    expect(runButton(), "after the re-read").toHaveFocus();

    selectTab("task");
    selectTab("checks");
    arriveWith(query);
    page.rerender(true);

    expect(expandedAttemptIds()).toEqual([`history-attempt-${RECENT}`]);
    expect(attemptElement(NEXT_RUN)).toHaveAttribute("aria-expanded", "false");
  });

  it("AH-AD7 with the check state unreadable, the deep link focuses its error and no history renders", () => {
    arriveWith(`tab=checks&attempt=${RECENT}`);

    renderPage({ initial: UNREADABLE, initialTab: "checks", history: historyOf() });

    expect(errorTitle()).toHaveFocus();
    expect(document.getElementById("history-heading")).toBeNull();
  });

  it.each<{ row: string; query: string; history: HistoryResult }>([
    { row: "row 1 id", query: `tab=task&attempt=${RECENT}`, history: historyOf() },
    { row: "row 4", query: "tab=task&attempt=x", history: { kind: "failed" } },
    { row: "no tab", query: `attempt=${RECENT}`, history: historyOf() },
  ])(
    "AH-AD8 ignores attempt unless the tab on mount is the checks tab: $row",
    async ({ query, history }) => {
      arriveWith(query);
      renderPage({ initial: AFTER_RECENT, initialTab: "checks", history });
      await act(async () => undefined);
      expect(document.body).toHaveFocus();

      const checksTrigger = document.getElementById(LESSON_TRIGGER_IDS.checks);
      if (checksTrigger === null) throw new Error("no checks tab");
      checksTrigger.focus();
      selectTab("checks");
      await act(async () => undefined);

      expect(historyHeadingElement()).toBeInTheDocument();
      expect(expandedAttemptIds()).toEqual([]);
      expect(checksTrigger).toHaveFocus();
    },
  );

  it("AH-E1 shows the history error with its retry while the check rows stay", () => {
    renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: { kind: "failed" } });

    expect(screen.getByRole("heading", { level: 3, name: historyErrorHeading })).toBe(
      historyHeadingElement(),
    );
    expect(historyRetryButton()).toBeInTheDocument();
    expect(row(CARDS)).toHaveTextContent(checkStatusWords.failed);
  });

  it.each<{ outcome: string; answer: HistoryResult | Error; heading: string }>([
    { outcome: "loads", answer: historyOf(), heading: historyHeading },
    { outcome: "rejects", answer: new Error("web restarted"), heading: historyErrorHeading },
  ])(
    "AH-E2 moves focus to the history heading when the retry $outcome",
    async ({ answer, heading }) => {
      const page = renderPage({
        initial: AFTER_RECENT,
        initialTab: "checks",
        history: { kind: "failed" },
      });
      const search = window.location.search;

      fireEvent.click(historyRetryButton());
      await answerHistory(page, answer);

      expect(historyHeadingElement()).toHaveFocus();
      expect(historyHeadingElement()).toHaveTextContent(heading);
      expect(window.location.search).toBe(search);
    },
  );

  it.each<{ press: string; moveAway: boolean; focused: () => HTMLElement }>([
    { press: "a pointer press", moveAway: false, focused: historyHeadingElement },
    { press: "focus moved away", moveAway: true, focused: runButton },
  ])("AH-E4 the retry focus guard after $press", async ({ moveAway, focused }) => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: { kind: "failed" },
    });
    runButton().focus();

    // jsdom moves no focus on a click, as a Safari pointer press does not.
    fireEvent.click(historyRetryButton());
    if (moveAway) runButton().focus();
    await answerHistory(page, { kind: "failed" });

    expect(focused()).toHaveFocus();
  });

  it("AH-E6 starts no history read when a run ends in the error state", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: { kind: "failed" },
    });

    await runToEnd(page);

    expect(page.historyReads).toHaveLength(0);
    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
  });

  it("AH-RR1 a run's end re-reads: the new attempt on top, the open panel and focus kept", async () => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });
    attemptElement(OLD).focus();
    fireEvent.click(attemptElement(OLD));

    await runToEnd(page);
    expect(page.historyReads).toHaveLength(1);
    await answerHistory(page, historyOf([...HISTORY_SPECS, NEXT_RUN_SPEC]));

    expect(historyItemIds()[0]).toBe(`history-attempt-${NEXT_RUN}`);
    expect(expandedAttemptIds()).toEqual([`history-attempt-${OLD}`]);
    expect(attemptElement(OLD)).toHaveFocus();
  });

  it.each<{ list: string; history: HistoryResult; expectAfter: (heading: HTMLElement) => void }>([
    {
      list: "a non-empty list stays",
      history: historyOf(),
      expectAfter: () =>
        expect(historyItemIds()).toEqual([RECENT, PLAIN, OLD].map((id) => `history-attempt-${id}`)),
    },
    {
      list: "an empty history turns into the error in the same h3",
      history: EMPTY_HISTORY,
      expectAfter: (heading) => {
        expect(historyHeadingElement()).toBe(heading);
        expect(heading).toHaveTextContent(historyErrorHeading);
      },
    },
  ])("AH-RR2 after a failed re-read, $list", async ({ history, expectAfter }) => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history });
    const heading = historyHeadingElement();

    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });

    expectAfter(heading);
  });
});

// AH (#723): quiz attempt records in the history, the quiz part of the empty-text rule, and the
// re-reads after a new attempt record and after a pending retry, and the status container's one write
// (SW rows, on the fake clock: performance.now() moves with vi.advanceTimersByTime).
const QUIZ = "quiz";
const QUIZ_TITLE = "Quiz on sessions";
const QUIZ_RECORD = attemptId(7);
const QUIZ_SENT_AT = new Date(T1.getTime() + 60_000);

function quizRecordAttempt(quizCounts: QuizCountsView | null): HistoryAttemptView {
  return {
    attemptId: QUIZ_RECORD,
    number: 4,
    startedAt: QUIZ_SENT_AT,
    results: [
      {
        checkId: QUIZ,
        title: QUIZ_TITLE,
        status: "failed",
        isCounted: true,
        isFormatError: false,
        message: null,
        rawError: null,
        quizCounts,
      },
    ],
  };
}

function quizRecordHistory(quizCounts: QuizCountsView | null): HistoryResult {
  return { kind: "history", history: { attempts: [quizRecordAttempt(quizCounts)] } };
}

/** historyOf()'s runs below a quiz record sent after them. */
function quizRecordOnTop(): HistoryResult {
  const runs = historyOf();
  if (runs.kind !== "history") throw new Error("historyOf gave no history");
  const quizRecord = quizRecordAttempt({ correctCount: 1, questionCount: 1 });
  return { kind: "history", history: { attempts: [quizRecord, ...runs.history.attempts] } };
}

/** The same check state with another newest attempt record, as after a quiz send. */
function withRecordId(result: CheckStateResult, recordId: string): CheckStateResult {
  if (result.kind !== "state") throw new Error("only a read state has a newest record");
  return stateResult({ ...result.state, latestAttemptRecordId: recordId });
}

function statusContainer(): HTMLElement {
  const container = document.getElementById("history-status");
  if (container === null) throw new Error("no history status container");
  return container;
}

/** The times of every check bar status line text from now on, on the faked clock. */
function recordLineTexts(): number[] {
  const times: number[] = [];
  window.addEventListener(CHECK_STATUS_TEXT_SET_EVENT, () => times.push(performance.now()), {
    signal: listeners.signal,
  });
  return times;
}

/** Stands in for the check bar writing its status line; the history only listens. */
function dispatchLineText(): void {
  act(() => window.dispatchEvent(new Event(CHECK_STATUS_TEXT_SET_EVENT)));
}

/** Steps the clock 1 ms at a time until the status container has text; the time it appeared. */
function advanceUntilText(limitMs: number): number {
  const start = performance.now();
  while (performance.now() - start < limitMs) {
    advance(1);
    if (statusContainer().textContent !== "") return performance.now();
  }
  throw new Error(`no status text within ${limitMs} ms`);
}

/** A run of the cards check with this id, from the press to its end read. */
async function runToEndAs(page: Page, runId: string): Promise<void> {
  fireEvent.click(runButton());
  await answerStart(page, { kind: "started", attemptId: runId });
  endRun(page);
  await answerRead(page, finishedWith(runId, failure(runId)));
}

// Taken at module load, before the fake timers: React's scheduler posts its tasks with the real
// setImmediate, so only the real one queues a task behind them.
const realSetImmediate = globalThis.setImmediate;

/** Waits for one host task, queued behind the tasks the scheduler has posted so far. */
function nextHostTask(): Promise<void> {
  return new Promise((resolve) => {
    realSetImmediate(() => resolve());
  });
}

function lessonPane(): HTMLElement {
  const pane = document.getElementById(LESSON_PANE_IDS.lesson);
  if (pane === null) throw new Error("no lesson pane");
  return pane;
}

/** Waits host tasks one at a time until the condition holds, so it runs right after the task that met it. */
async function hostTasksUntil(condition: () => boolean, limit = 50): Promise<void> {
  for (let task = 0; task < limit; task += 1) {
    await nextHostTask();
    if (condition()) return;
  }
  throw new Error(`the condition did not hold within ${limit} host tasks`);
}

/** History failed on load, its retry pressed, the retry's read pending. */
async function pressRetryAfterFailedLoad(): Promise<Page> {
  const page = renderPage({
    initial: AFTER_RECENT,
    initialTab: "checks",
    history: { kind: "failed" },
  });
  fireEvent.click(historyRetryButton());
  expect(page.historyReads).toHaveLength(1);
  return page;
}

describe("the attempt history (AH, #723)", () => {
  it.each<{ record: string; quizCounts: QuizCountsView | null; scoreLine: string | null }>([
    {
      record: "with its counts",
      quizCounts: { correctCount: 4, questionCount: 6 },
      scoreLine: quizScoreCorrectPart(4, 6),
    },
    { record: "whose details gave no counts", quizCounts: null, scoreLine: null },
  ])("AH-Q1 lists a quiz record $record and opens its panel", ({ quizCounts, scoreLine }) => {
    renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: quizRecordHistory(quizCounts),
    });
    const record = attemptElement(QUIZ_RECORD);

    fireEvent.click(record);

    const date = formatAttemptDate(QUIZ_SENT_AT, new Date());
    expect(record.textContent).toBe(`№ 4. ${date}. ${attemptSummaryPassed(0, 1)}`);
    expect(record.querySelector("svg")?.getAttribute("data-status")).toBe("destructive");
    const result = within(panelOf(record)).getByRole("listitem");
    const lines = Array.from(result.querySelectorAll("p"), (line) => line.textContent);
    expect(lines).toEqual(
      [QUIZ_TITLE, checkStatusWords.failed, scoreLine].filter((line) => line !== null),
    );
    if (scoreLine !== null) {
      expect(within(result).getByText(scoreLine)).toHaveClass("text-sm");
    }
    expect(result.querySelector("pre")).toBeNull();
    expect(within(result).queryByRole("button", { name: detailsLabel })).toBeNull();
  });

  it("AH-E0b holds the long empty text while the only result is a quiz's", () => {
    const checks = [
      checkOf(CARDS),
      checkOf(QUIZ, { kind: "quiz", isCounted: true, latestResult: failure(QUIZ_RECORD) }),
    ];

    renderPage({
      initial: withChecks(idleState(), checks),
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });

    expect(within(historySection()).getByText(checksEmptyText)).toBeInTheDocument();
  });

  it("RB-1 a visibility re-read with a new record id and the same run reads the history once, and the quiz record lands on top", async () => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });

    showBrowserTabAgain();
    await answerRead(page, withRecordId(AFTER_RECENT, QUIZ_RECORD));
    expect(page.historyReads).toHaveLength(1);
    await answerHistory(page, quizRecordOnTop());

    expect(historyItemIds()[0]).toBe(`history-attempt-${QUIZ_RECORD}`);
  });

  it("RB-2 a visibility re-read with the same run and record ids reads no history", async () => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });

    showBrowserTabAgain();
    await answerRead(page, finishedWith(RECENT, failure(RECENT)));

    expect(page.historyReads).toHaveLength(0);
  });

  it("RB-3 a visibility re-read with a new run and the same record id reads the history once", async () => {
    const page = renderPage({
      initial: withRecordId(AFTER_RECENT, QUIZ_RECORD),
      initialTab: "checks",
      history: historyOf(),
    });

    showBrowserTabAgain();
    await answerRead(page, withRecordId(finishedWith(NEXT_RUN, failure(NEXT_RUN)), QUIZ_RECORD));

    expect(page.historyReads).toHaveLength(1);
  });

  it("RP-1 (a) a run that ends while the retry is pending gets one more read once the retry loads", async () => {
    const page = await pressRetryAfterFailedLoad();
    await runToEnd(page);
    expect(page.historyReads).toHaveLength(1);

    await answerHistory(page, EMPTY_HISTORY);
    expect(within(historySection()).getByText(historyEmptyText)).toBeInTheDocument();
    expect(page.historyReads).toHaveLength(2);
    await answerHistory(page, historyOf([...HISTORY_SPECS, NEXT_RUN_SPEC]));

    expect(historyItemIds()[0]).toBe(`history-attempt-${NEXT_RUN}`);
  });

  it("RP-2 a run that ends while the retry is pending gets no more read when the retry fails", async () => {
    const page = await pressRetryAfterFailedLoad();
    await runToEnd(page);

    await answerHistory(page, { kind: "failed" });

    expect(page.historyReads).toHaveLength(1);
    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
  });

  it("RP-3 a retry that loads with no record since the press reads nothing more", async () => {
    const page = await pressRetryAfterFailedLoad();

    await answerHistory(page, EMPTY_HISTORY);

    expect(page.historyReads).toHaveLength(1);
  });

  it("RP-4 a run that ended before the press, unread in the error state, gets no read after the retry loads", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: { kind: "failed" },
    });
    await runToEnd(page);
    expect(page.historyReads).toHaveLength(0);

    fireEvent.click(historyRetryButton());
    await answerHistory(page, EMPTY_HISTORY);

    expect(page.historyReads).toHaveLength(1);
  });

  it("RP-5 a run's end read and the retry's answer landing in one act give exactly one more read", async () => {
    const page = await pressRetryAfterFailedLoad();
    fireEvent.click(runButton());
    await answerStart(page, { kind: "started", attemptId: NEXT_RUN });
    endRun(page);
    const endRead = page.reads.at(-1);
    const retryRead = page.historyReads.at(-1);
    if (endRead === undefined || retryRead === undefined) throw new Error("no pending reads");

    await act(async () => {
      endRead.resolve(finishedWith(NEXT_RUN, failure(NEXT_RUN)));
      retryRead.resolve(EMPTY_HISTORY);
    });

    expect(page.historyReads).toHaveLength(2);
  });

  it("RP-6 a run's end committed with its effects still pending when the retry loads gives one more read", async () => {
    const page = await pressRetryAfterFailedLoad();
    fireEvent.click(runButton());
    await answerStart(page, { kind: "started", attemptId: NEXT_RUN });
    endRun(page);
    const endRead = page.reads.at(-1);
    const retryRead = page.historyReads.at(-1);
    if (endRead === undefined || retryRead === undefined) throw new Error("no pending reads");
    const wasActEnvironment: unknown = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT");

    // Outside act React renders through the scheduler, which yields to the host after a commit, so
    // the end read's commit keeps its passive effects (closure: error) pending across a host task.
    // The retry answers in that task: the stale effect runs before the render that shows the list.
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
    try {
      const before = lessonPane().innerHTML;
      endRead.resolve(finishedWith(NEXT_RUN, failure(NEXT_RUN)));
      await hostTasksUntil(() => lessonPane().innerHTML !== before);
      retryRead.resolve(EMPTY_HISTORY);
      for (let task = 0; task < 5; task += 1) await nextHostTask();
    } finally {
      Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", wasActEnvironment);
    }

    expect(within(historySection()).getByText(historyEmptyText)).toBeInTheDocument();
    expect(page.historyReads).toHaveLength(2);
  });

  it("RP-1 (b) the follow-up read after a pending retry fails on the empty list: the error, then the status text once", async () => {
    const page = await pressRetryAfterFailedLoad();
    await runToEnd(page);
    await answerHistory(page, EMPTY_HISTORY);

    await answerHistory(page, { kind: "failed" });

    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
    advanceUntilText(2000);
    expect(statusContainer().textContent).toBe(historyErrorHeading);
  });

  it("SW-1 (a) writes the text after the check bar's end text and the container's minimum age, focus kept", async () => {
    const mountedAt = performance.now();
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    const lineTexts = recordLineTexts();
    await runToEnd(page);
    const focused = document.activeElement;

    await answerHistory(page, { kind: "failed" });
    const failedAt = performance.now();
    expect(statusContainer().textContent).toBe("");
    const writtenAt = advanceUntilText(2000);

    const lastLineText = lineTexts.at(-1) ?? Number.NaN;
    expect(lastLineText, "the bar's end text was still waiting at the failure").toBeGreaterThan(
      failedAt,
    );
    expect(writtenAt).toBeGreaterThanOrEqual(lastLineText + 150);
    expect(writtenAt).toBeGreaterThanOrEqual(mountedAt + 100);
    expect(statusContainer().textContent).toBe(historyErrorHeading);
    expect(document.activeElement).toBe(focused);
  });

  it.each<{ gap: string; statusTextGapMs: number | undefined; gapMs: number }>([
    { gap: "the default gap", statusTextGapMs: undefined, gapMs: 150 },
    { gap: "a gap of 400 ms passed to the tabs", statusTextGapMs: 400, gapMs: 400 },
  ])(
    "SW-1 (b) a line text set during the wait moves the write a full gap after it: $gap",
    async ({ statusTextGapMs, gapMs }) => {
      const page = renderPage({
        initial: AFTER_RECENT,
        initialTab: "checks",
        history: EMPTY_HISTORY,
        statusTextGapMs,
      });
      advance(5000);
      const lineTexts = recordLineTexts();
      showBrowserTabAgain();
      await answerRead(page, withRecordId(AFTER_RECENT, QUIZ_RECORD));
      dispatchLineText();
      advance(50);

      await answerHistory(page, { kind: "failed" });
      const failedAt = performance.now();
      expect(statusContainer().textContent).toBe("");
      advance(50);
      expect(statusContainer().textContent).toBe("");
      dispatchLineText();
      const writtenAt = advanceUntilText(1000);

      expect(lineTexts).toEqual([failedAt - 50, failedAt + 50]);
      expect(writtenAt - failedAt).toBe(gapMs + 50);
    },
  );

  it("SW-1 (c) leaving and coming back during a wait the gap re-armed writes nothing", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    advance(5000);
    showBrowserTabAgain();
    await answerRead(page, withRecordId(AFTER_RECENT, QUIZ_RECORD));
    dispatchLineText();
    advance(50);
    await answerHistory(page, { kind: "failed" });
    // The first timer fires now and waits again for the gap after the line text.
    advance(1);

    selectTab("task");
    selectTab("checks");
    advance(2000);

    expect(statusContainer().textContent).toBe("");
  });

  it("SW-2 waits the minimum age after the container mounts", async () => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "task", history: EMPTY_HISTORY });
    await runToEnd(page);
    advance(1000);
    selectTab("checks");

    await answerHistory(page, { kind: "failed" });
    advance(99);
    expect(statusContainer().textContent).toBe("");
    advance(1);

    expect(statusContainer().textContent).toBe(historyErrorHeading);
  });

  it("SW-3 (a) writes nothing when the panel was not shown at the failure, though it is at the write", async () => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "task", history: EMPTY_HISTORY });
    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });

    selectTab("checks");
    advance(2000);

    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
    expect(statusContainer().textContent).toBe("");
  });

  it.each<{ moment: string; hiddenAtFailure: boolean }>([
    { moment: "hidden at the failure, shown at the write", hiddenAtFailure: true },
    { moment: "shown at the failure, hidden at the write", hiddenAtFailure: false },
  ])("SW-3 (b, c) writes nothing when the container is $moment", async ({ hiddenAtFailure }) => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    await runToEnd(page);
    if (hiddenAtFailure) statusContainer().style.visibility = "hidden";

    await answerHistory(page, { kind: "failed" });
    statusContainer().style.visibility = hiddenAtFailure ? "" : "hidden";
    advance(2000);

    expect(statusContainer().textContent).toBe("");
  });

  it("SW-3 (d) writes nothing when the panel left and came back during the wait", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });

    selectTab("task");
    selectTab("checks");
    advance(2000);

    expect(statusContainer().textContent).toBe("");
  });

  it("SW-4 the retry loading empties the text, and a later failure writes nothing again", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });
    advanceUntilText(2000);

    fireEvent.click(historyRetryButton());
    await answerHistory(page, EMPTY_HISTORY);
    expect(statusContainer().textContent).toBe("");
    await runToEndAs(page, attemptId(4));
    await answerHistory(page, { kind: "failed" });
    advance(2000);

    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
    expect(statusContainer().textContent).toBe("");
  });

  it("SW-5 a failed recovery read does not spend the case: a later failure after a new record writes", async () => {
    const page = renderPage({ initial: UNREADABLE, initialTab: "checks" });
    fireEvent.click(retryButton());
    await answerRead(page, AFTER_RECENT);
    expect(page.historyReads).toHaveLength(1);
    await answerHistory(page, { kind: "failed" });
    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
    expect(statusContainer().textContent).toBe("");
    fireEvent.click(historyRetryButton());
    await answerHistory(page, EMPTY_HISTORY);

    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });

    advanceUntilText(2000);
    expect(statusContainer().textContent).toBe(historyErrorHeading);
  });

  it("SW-6 a container that mounts again after the text was written mounts empty", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });
    advanceUntilText(2000);

    selectTab("task");
    selectTab("checks");

    expect(statusContainer().textContent).toBe("");
  });

  it("SW-7 a failed re-read that keeps a list writes nothing", async () => {
    const page = renderPage({ initial: AFTER_RECENT, initialTab: "checks", history: historyOf() });
    showBrowserTabAgain();
    await answerRead(page, withRecordId(AFTER_RECENT, QUIZ_RECORD));

    await answerHistory(page, { kind: "failed" });
    advance(2000);

    expect(historyItemIds()).toEqual([RECENT, PLAIN, OLD].map((id) => `history-attempt-${id}`));
    expect(statusContainer().textContent).toBe("");
  });

  it("SW-8 a failure while the panel was not shown spends the case: a later one writes nothing", async () => {
    const page = renderPage({
      initial: AFTER_RECENT,
      initialTab: "checks",
      history: EMPTY_HISTORY,
    });
    selectTab("task");
    await runToEnd(page);
    await answerHistory(page, { kind: "failed" });
    selectTab("checks");
    expect(historyHeadingElement()).toHaveTextContent(historyErrorHeading);
    fireEvent.click(historyRetryButton());
    await answerHistory(page, EMPTY_HISTORY);

    await runToEndAs(page, attemptId(4));
    await answerHistory(page, { kind: "failed" });
    advance(2000);

    expect(statusContainer().textContent).toBe("");
  });
});
