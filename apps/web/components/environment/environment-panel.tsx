"use client";

import { FitAddon } from "@xterm/addon-fit";
import type { ITerminalOptions } from "@xterm/xterm";
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
import { BOTTOM_TASK_PANEL_ID, LESSON_PANE_IDS } from "@/components/lesson/lesson-panels";
import { regionStep } from "@/components/region-cycle";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KEYS_TEXT_ID, PageGuide } from "@/components/workspace/page-guide";
import { BOTTOM_TAB_CHOICE, parseChoice } from "@/components/workspace/stored-choice";
import { actionsDisabledReason, checkBarEnvironment } from "@/lib/check-bar/status-line";
import {
  environmentRegionHeading,
  environmentTabsLabel,
  pageGuideTabLabel,
  secondTerminalTabLabel,
  taskTabLabel,
  terminalName,
  terminalTabLabel,
} from "@/lib/copy";
import {
  IDLE_CLEARED_EVENT,
  IDLE_CONTINUE_EVENT,
  IDLE_STEP_LEFT_EVENT,
  IDLE_WARNING_EVENT,
  type IdleActions,
  IdleWatcher,
} from "@/lib/environment/idle";
import { readScreenReaderMode, writeScreenReaderMode } from "@/lib/environment/screen-reader-mode";
import {
  isSessionAlertShown,
  reportPressSessionExpired,
  SESSION_ALERT_SET_EVENT,
} from "@/lib/session-expiry";
import {
  browserClock,
  type EnvironmentActions,
  type MachineTerminal,
  TerminalMachine,
} from "@/lib/terminal/machine";
import { browserSocketOpener } from "@/lib/terminal/protocol";
import {
  isEnvironmentRunning,
  SESSION_EXPIRED_EVENT,
  type TerminalStatus,
} from "@/lib/terminal/state";
import { terminalTheme } from "@/lib/terminal/theme";
import { StatusBar } from "./status-bar";
import { isStatusTextDelayed, statusView } from "./status-view";

// The practice page's environment region (#32 design 3.6, D1; proto.css `.workspace-env`): the line with the status
// and its action, and four tabs, the guide, two terminals and the task, of which "Терминал 1" holds the xterm terminal
// driven by the state machine of 3.6.1. "Терминал 2" has no session yet.

/** The parts of xterm's `Terminal` the region uses; the real class satisfies it (environment-region.tsx). */
export interface PanelTerminal extends MachineTerminal {
  readonly textarea: HTMLTextAreaElement | undefined;
  /** xterm's live options (`Terminal.options` is a mutable accessor): the screen reader mode is set here. */
  readonly options: ITerminalOptions;
  open(parent: HTMLElement): void;
  onData(listener: (data: string) => void): { dispose(): void };
  /** Never subscribed: a shell must not set the page title (design 5). Declared so a test can watch it. */
  onTitleChange(listener: (title: string) => void): { dispose(): void };
  attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void;
  loadAddon(addon: FitAddon): void;
}

export type TerminalFactory = (options: ITerminalOptions) => PanelTerminal;

export interface EnvironmentPanelProps {
  /** The machine's actions and the idle watcher's, bound to this lesson. */
  actions: EnvironmentActions & IdleActions;
  createTerminal: TerminalFactory;
  /** The course page, where the rejected state's action leads. */
  courseHref: string;
  reconnectAttempts: number;
  startSlowSeconds: number;
  /** `CHECK_STATUS_TEXT_GAP_MS`, read on the server. Required: a silent default would hide a missing wire. */
  statusTextGapMs: number;
  /** The task text, for the tab that shows it beside the lesson region. */
  task: ReactNode;
}

/** The one element that speaks the environment's status. */
const ENVIRONMENT_STATUS_ID = "env-status";
const BOTTOM_TASK_TRIGGER_ID = "tab-bottom-task";

// Matches the frame's text-sm (design/system/proto.css `.terminal-frame`).
const TERMINAL_FONT_SIZE_PX = 14;

/**
 * Design 3.6: no `windowOptions` (xterm's defaults keep every window report off) and no `linkHandler`, so
 * xterm 6 ignores OSC 8 links that are not http(s) (`src/browser/OscLinkProvider.ts:72-82`) and asks before
 * opening the rest.
 */
export function terminalOptions(
  readToken: (name: string) => string,
  fontFamily: string,
): ITerminalOptions {
  return {
    theme: terminalTheme(readToken),
    fontFamily,
    fontSize: TERMINAL_FONT_SIZE_PX,
  };
}

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "AltGraph",
]);

/**
 * Sets xterm's screen reader mode only when it differs, so the default-off path never writes the option at all and
 * the options stay exactly what the terminal was created with.
 */
function applyScreenReaderMode(terminal: PanelTerminal | null, isOn: boolean): void {
  if (terminal === null) return;
  if ((terminal.options.screenReaderMode ?? false) !== isOn)
    terminal.options.screenReaderMode = isOn;
}

/** Usable sizes only: a frame laid out at 0 px, or a proposal of no whole cells, is not fitted. */
function isFittable(frame: HTMLElement, cols: number, rows: number): boolean {
  if (frame.clientWidth === 0 || frame.clientHeight === 0) return false;
  return Number.isInteger(cols) && cols > 0 && Number.isInteger(rows) && rows > 0;
}

/** A key the terminal sends on (design 3.4): a keydown that is neither a region key nor a lone modifier. */
function isUserKey(event: KeyboardEvent): boolean {
  return event.type === "keydown" && regionStep(event) === 0 && !MODIFIER_KEYS.has(event.key);
}

export function EnvironmentPanel({
  actions,
  createTerminal,
  courseHref,
  reconnectAttempts,
  startSlowSeconds,
  statusTextGapMs,
  task,
}: EnvironmentPanelProps): ReactElement {
  const [status, setStatus] = useState<TerminalStatus | null>(null);
  // What the status line shows and says: `status` from the same render, except that an expiry which changes the
  // spoken text is held back by the status text gap (ia.md R2 "Two live texts"). Everything else reads the live
  // `status` at once.
  const [barStatus, setBarStatus] = useState<TerminalStatus | null>(null);
  const isBarStatusHeld = status !== null && isStatusTextDelayed(barStatus, status);
  if (!isBarStatusHeld && barStatus !== status) setBarStatus(status);
  const [alertSetCount, setAlertSetCount] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const machineRef = useRef<TerminalMachine | null>(null);
  // ia.md R2 "A press answered 401": whether the session alert showed at the last press the machine took, read at
  // the press. A press the machine ignores keeps the reading of the press still waiting for its answer.
  const isAlertShownAtActionRef = useRef(false);
  const terminalRef = useRef<PanelTerminal | null>(null);
  // Off on the server and on the first client render, so both render the same markup; the remembered value is
  // read after mount (D7). The ref holds the value the effects apply, the state only re-renders the menu.
  const [isScreenReaderMode, setIsScreenReaderMode] = useState(false);
  const screenReaderModeRef = useRef(false);
  const headingId = useId();
  const layout = useLessonLayout();
  // A dependency of the terminal effect below: the layout keeps its identity.
  const attachCheckRun = layout?.attachCheckRun;

  // The next three effects run in this order on mount (#106 design 2.5): the stored mode is read first, the toggle
  // apply finds no terminal yet, and the terminal effect applies the mode once at creation, so a remembered "on"
  // is never assigned off first.
  useEffect(() => {
    const isOn = readScreenReaderMode(() => window.localStorage);
    screenReaderModeRef.current = isOn;
    setIsScreenReaderMode(isOn);
  }, []);

  // The state only triggers the run. It applies the ref, which is always set before the state: on mount the state
  // still reads off while the ref already holds the stored value.
  useEffect(() => {
    applyScreenReaderMode(terminalRef.current, screenReaderModeRef.current);
  }, [isScreenReaderMode]);

  // One machine per effect run: mount() works once and unmount() is final, so a machine kept across runs would
  // stay dead after React's development mount-unmount-mount. The terminal never takes focus by itself.
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    const rootStyle = getComputedStyle(document.documentElement);
    const terminal = createTerminal(
      terminalOptions(
        (name) => rootStyle.getPropertyValue(name),
        getComputedStyle(frame).fontFamily,
      ),
    );
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(frame);
    terminal.textarea?.setAttribute("aria-label", terminalName);
    terminal.textarea?.setAttribute("aria-describedby", KEYS_TEXT_ID);
    terminalRef.current = terminal;
    // A terminal created later (the effect re-runs when `actions` changes) starts in the remembered mode too.
    applyScreenReaderMode(terminal, screenReaderModeRef.current);
    const machine = new TerminalMachine({
      actions,
      terminal,
      openSocket: browserSocketOpener(WebSocket, window.location),
      fitSize: () => {
        const size = fit.proposeDimensions();
        if (size === undefined || !isFittable(frame, size.cols, size.rows)) return null;
        fit.fit();
        return { cols: size.cols, rows: size.rows };
      },
      clock: browserClock,
      // One event per 401: the press report for a press's own request (ia.md R2), which Notifications reads as the
      // plain event plus the re-set when the alert showed at the press.
      onSessionExpired: (isPressRequest) => {
        if (isPressRequest)
          reportPressSessionExpired({ isAlertShownAtPress: isAlertShownAtActionRef.current });
        else window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      },
      onStatus: setStatus,
      onCheckRunning: (attemptId) => attachCheckRun?.(attemptId),
      reconnectAttempts,
      startSlowSeconds,
    });
    machineRef.current = machine;
    const dataListener = terminal.onData((data) => machine.input(data));
    terminal.attachCustomKeyEventHandler((event) => {
      if (isUserKey(event)) machine.userInput();
      return true;
    });
    // Capture phase: xterm stops the paste event's propagation on its textarea.
    const onPaste = (): void => machine.userInput();
    frame.addEventListener("paste", onPaste, true);
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box !== undefined && (box.width === 0 || box.height === 0)) return;
      fit.fit();
      machine.fitChanged();
    });
    observer.observe(frame);
    machine.mount();
    return () => {
      observer.disconnect();
      frame.removeEventListener("paste", onPaste, true);
      dataListener.dispose();
      machineRef.current = null;
      terminalRef.current = null;
      // Disposes the terminal too (row 38).
      machine.unmount();
    };
  }, [actions, attachCheckRun, createTerminal, reconnectAttempts, startSlowSeconds]);

  const isRunning = status !== null && isEnvironmentRunning(status);

  // True from the panel's unmount on. Declared before the idle effect, because React runs a component's cleanups
  // in declaration order on unmount: the idle cleanup then reads it set. A change of the idle effect's deps does
  // not run this cleanup. The body resets it for StrictMode's mount-unmount-mount.
  const isUnmountingRef = useRef(false);
  useEffect(() => {
    isUnmountingRef.current = false;
    return () => {
      isUnmountingRef.current = true;
    };
  }, []);

  // The idle watcher runs while the environment runs (#106 design 5). Its callbacks dispatch in a microtask, so a
  // listener always runs after React has finished the commit that triggered it. The cleared event reads the
  // machine's live status there: the cleanup that stops the watcher runs with the previous render's closure. An
  // unmount sends the step-left event instead of the cleared one, because the warning leaves with the page
  // (ia.md NV6, NV7).
  useEffect(() => {
    if (!isRunning) return;
    // Read at the press. A continue the watcher ignores means it stopped, and a stopped watcher reports nothing, so
    // no earlier reading needs keeping.
    let isAlertShownAtContinue = false;
    const dispatchLater = (event: Event): void => queueMicrotask(() => window.dispatchEvent(event));
    const watcher = new IdleWatcher({
      actions,
      clock: browserClock,
      onWarning: (minutes) => {
        if (minutes !== null) {
          dispatchLater(new CustomEvent(IDLE_WARNING_EVENT, { detail: { minutes } }));
          return;
        }
        if (isUnmountingRef.current) return;
        queueMicrotask(() => {
          const isEnvironmentStopped = machineRef.current?.status.kind === "stopped";
          window.dispatchEvent(
            new CustomEvent(IDLE_CLEARED_EVENT, { detail: { isEnvironmentStopped } }),
          );
        });
      },
      onSessionExpired: (isPressRequest) => {
        const report = isPressRequest ? { isAlertShownAtPress: isAlertShownAtContinue } : null;
        queueMicrotask(() => {
          if (report === null) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
          else reportPressSessionExpired(report);
        });
      },
    });
    const onVisibilityChange = (): void => watcher.setHidden(document.hidden);
    const onContinue = (): void => {
      isAlertShownAtContinue = isSessionAlertShown();
      watcher.continue();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener(IDLE_CONTINUE_EVENT, onContinue);
    // No visibilitychange fires for a tab that was already hidden, so the start is told.
    watcher.start({ isHidden: document.hidden });
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener(IDLE_CONTINUE_EVENT, onContinue);
      watcher.stop();
      if (isUnmountingRef.current) dispatchLater(new Event(IDLE_STEP_LEFT_EVENT));
    };
  }, [isRunning, actions]);

  // Only re-arms the status text gap below; the count itself is never read.
  useEffect(() => {
    const onAlertSet = (): void => setAlertSetCount((count) => count + 1);
    window.addEventListener(SESSION_ALERT_SET_EVENT, onAlertSet);
    return () => window.removeEventListener(SESSION_ALERT_SET_EVENT, onAlertSet);
  }, []);

  // ia.md R2 "Two live texts": the status text comes no sooner than the gap after the session alert's text was
  // set. The timer starts with the hold, which covers a first show committed with the status or before it, and
  // bounds the hold when no set follows (no Notifications in the tree, frames paused in a hidden tab). Every
  // SESSION_ALERT_SET_EVENT during the hold starts it again, so after a re-set, whose text comes back two frames
  // after the 401, the gap counts from that set. A newer expired status starts it again too: the text only ever
  // comes later, never sooner.
  useEffect(() => {
    if (!isBarStatusHeld) return;
    const timer = setTimeout(() => setBarStatus(status), statusTextGapMs);
    return () => clearTimeout(timer);
  }, [isBarStatusHeld, status, statusTextGapMs, alertSetCount]);

  const view = status === null ? null : statusView(status);
  const barView = barStatus === null ? null : statusView(barStatus);
  const statusText = barView?.text ?? null;
  const checkEnvironment = checkBarEnvironment(status);
  const disabledReason = actionsDisabledReason(
    layout?.checkView ?? null,
    checkEnvironment,
    status?.kind === "session-expired" && status.isMaintenanceUnauthenticated === true,
  );
  const setCheckEnvironment = layout?.setCheckEnvironment;
  const setEnvironmentControls = layout?.setEnvironmentControls;
  const openBottomPanel = layout?.openBottomPanel;

  // The check bar's R1 reasons read the environment (status-line.ts checkBarEnvironment).
  useEffect(() => {
    setCheckEnvironment?.(checkEnvironment);
  }, [checkEnvironment, setCheckEnvironment]);

  // A status that asks for an action opens a hidden panel. Keyed on the two texts, never on the action object: that is
  // new on every render and would open again a panel the learner has hidden since. A layout effect, because after an
  // idle stop Notifications focuses the action in the microtask after this commit, and a hidden button takes no focus.
  const shownText = view?.text ?? null;
  const actionLabel = view?.action?.label ?? null;
  useLayoutEffect(() => {
    if (shownText !== null && actionLabel !== null) openBottomPanel?.();
  }, [shownText, actionLabel, openBottomPanel]);

  const press = useCallback((run: (machine: TerminalMachine) => boolean): void => {
    const machine = machineRef.current;
    if (machine === null) return;
    const isAlertShown = isSessionAlertShown();
    if (run(machine)) isAlertShownAtActionRef.current = isAlertShown;
  }, []);
  // Stable, as `press`: the effect below publishes them, and new ones on every render would publish without end.
  const restart = useCallback((): void => press((machine) => machine.restart()), [press]);
  const reset = useCallback((): void => press((machine) => machine.reset()), [press]);
  const changeScreenReaderMode = useCallback((isOn: boolean): void => {
    screenReaderModeRef.current = isOn;
    setIsScreenReaderMode(isOn);
    // Not saved (storage blocked or full), the mode still applies to this page; nothing else to do.
    writeScreenReaderMode(() => window.localStorage, isOn);
  }, []);

  // The actions menu stands in the tool strip (actions-menu.tsx).
  useEffect(() => {
    setEnvironmentControls?.({
      restart,
      reset,
      changeScreenReaderMode,
      statusText,
      disabledReason,
      isScreenReaderMode,
    });
  }, [
    setEnvironmentControls,
    restart,
    reset,
    changeScreenReaderMode,
    statusText,
    disabledReason,
    isScreenReaderMode,
  ]);

  function act(): void {
    press((machine) => machine.act());
    // AC12: the action removes itself, so focus goes to the region's selected tab, which every state keeps.
    sectionRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }

  function selectTab(value: string): void {
    const tab = parseChoice(BOTTOM_TAB_CHOICE, value);
    if (tab !== null) layout?.chooseBottomTab(tab);
  }

  return (
    <>
      {/* Outside the section, which can be hidden. aria-live, not only the role: the menu and the dialog are modal and
          hide every branch of the page but [aria-live] ones (ia.md R2), and a stop while they are open must still be
          announced. */}
      <p id={ENVIRONMENT_STATUS_ID} role="status" aria-live="polite" className="sr-only">
        {barView === null ? null : (
          <>
            <span className="block">{barView.text}</span>
            {barView.note === null ? null : <span className="block">{barView.note}</span>}
            {barView.agentKeyNote === null ? null : (
              <span className="block">{barView.agentKeyNote}</span>
            )}
          </>
        )}
      </p>
      <section
        ref={sectionRef}
        id={LESSON_PANE_IDS.environment}
        data-region
        data-pane="environment"
        data-region-focus="[data-status-action], [role=tab][aria-selected=true]"
        aria-labelledby={headingId}
        className="workspace-env"
      >
        <h2 id={headingId} className="sr-only">
          {environmentRegionHeading}
        </h2>
        <StatusBar view={barView} courseHref={courseHref} onAct={act} />
        <Tabs
          value={layout?.bottomTab ?? BOTTOM_TAB_CHOICE.fallback}
          onValueChange={selectTab}
          activationMode="automatic"
          className="min-h-0 flex-1"
        >
          <TabsList variant="strip" aria-label={environmentTabsLabel}>
            <TabsTrigger variant="strip" value="guide">
              {pageGuideTabLabel}
            </TabsTrigger>
            <TabsTrigger variant="strip" value="terminal-1">
              {terminalTabLabel}
            </TabsTrigger>
            <TabsTrigger variant="strip" value="terminal-2">
              {secondTerminalTabLabel}
            </TabsTrigger>
            <TabsTrigger
              variant="strip"
              value="task"
              id={BOTTOM_TASK_TRIGGER_ID}
              aria-controls={BOTTOM_TASK_PANEL_ID}
            >
              {taskTabLabel}
            </TabsTrigger>
          </TabsList>
          {/* Every panel takes the same place at full size, the unselected ones invisible (globals.css), so selecting
              a tab never resizes the terminal. */}
          <div className="workspace-panels">
            {/* Mounted while another tab is selected too: its keys text describes the terminal. */}
            <TabsContent value="guide" forceMount className="workspace-panel">
              <PageGuide />
            </TabsContent>
            {/* No tab stop of its own: the terminal inside is the panel's focusable content. */}
            <TabsContent
              value="terminal-1"
              forceMount
              tabIndex={-1}
              data-flush
              className="workspace-panel"
              aria-busy={view?.isAwaitingAttach === true ? "true" : undefined}
            >
              {/* design/system/README.md "Dark-mode rules", "Terminal frame". Connecting: keys are dropped until
                  `attached` (design 3.6.1 row 32), so the cursor must not invite typing. The border is always there,
                  transparent until the connection is lost: a border that came and went would resize the terminal. */}
              <div
                data-terminal-frame
                data-connection={
                  view?.isConnectionLost === true
                    ? "lost"
                    : view?.isAwaitingAttach === true
                      ? "connecting"
                      : undefined
                }
                className="flex min-h-0 min-w-0 flex-1 flex-col border border-transparent bg-terminal p-3 font-mono text-sm text-terminal-foreground scheme-dark focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring data-[connection=lost]:border-dashed data-[connection=lost]:border-warning [&[data-connection=lost]_.xterm-cursor]:invisible [&[data-connection=connecting]_.xterm-cursor]:invisible"
              >
                {/* Clipped: before the first fit xterm is 80 columns wide, which must never scroll the page sideways. */}
                <div ref={frameRef} className="min-h-0 flex-1 overflow-hidden" />
              </div>
            </TabsContent>
            <TabsContent value="terminal-2" forceMount data-flush className="workspace-panel" />
            <TabsContent
              value="task"
              id={BOTTOM_TASK_PANEL_ID}
              aria-labelledby={BOTTOM_TASK_TRIGGER_ID}
              className="workspace-panel"
            >
              {task}
            </TabsContent>
          </div>
        </Tabs>
      </section>
    </>
  );
}
