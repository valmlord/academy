"use client";

import { FitAddon } from "@xterm/addon-fit";
import type { ITerminalOptions } from "@xterm/xterm";
import { type ReactElement, useEffect, useId, useRef, useState } from "react";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
import { LESSON_PANE_IDS } from "@/components/lesson/lesson-panels";
import { PaneSwitch } from "@/components/lesson/pane-switch";
import { usePracticeGateRefresh } from "@/components/lesson/practice-gate-refresh";
import { regionStep } from "@/components/region-cycle";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { actionsDisabledReason, checkBarEnvironment } from "@/lib/check-bar/status-line";
import {
  environmentRegionHeading,
  environmentTabsLabel,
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
import { ActionsMenu } from "./actions-menu";
import { StatusBar } from "./status-bar";
import { isStatusTextDelayed, statusView } from "./status-view";

// The lesson page's environment region (#32 design 3.6, D1; #106 design 2.5): the status bar with its action,
// the actions menu and the key hint, and one terminal tab holding the xterm terminal driven by the state machine
// of 3.6.1.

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
}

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
}: EnvironmentPanelProps): ReactElement {
  const [status, setStatus] = useState<TerminalStatus | null>(null);
  // What the status bar shows: `status` from the same render, except that an expiry which changes the bar's
  // spoken text is held back by the status text gap (ia.md R2 "Two live texts"). Everything else reads the live
  // `status` at once.
  const [barStatus, setBarStatus] = useState<TerminalStatus | null>(null);
  const isBarStatusHeld = status !== null && isStatusTextDelayed(barStatus, status);
  if (!isBarStatusHeld && barStatus !== status) setBarStatus(status);
  const [alertSetCount, setAlertSetCount] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  const machineRef = useRef<TerminalMachine | null>(null);
  // ia.md R2 "A press answered 401": whether the session alert showed at the last press the machine took, read at
  // the press. A press the machine ignores keeps the reading of the press still waiting for its answer.
  const isAlertShownAtActionRef = useRef(false);
  const terminalRef = useRef<PanelTerminal | null>(null);
  // Off on the server and on the first client render, so both render the same markup; the remembered value is
  // read after mount (D7). The ref holds the value the effects apply, the state only re-renders the menu.
  const [isScreenReaderMode, setIsScreenReaderMode] = useState(false);
  const screenReaderModeRef = useRef(false);
  const isMac = useIsMac();
  const hintId = useId();
  const headingId = useId();
  const layout = useLessonLayout();
  // A dependency of the terminal effect below: the layout keeps its identity.
  const attachCheckRun = layout?.attachCheckRun;
  // Read at the refusal, so the terminal effect does not depend on the context value, which
  // changes with its pending flag.
  const gateRefresh = usePracticeGateRefresh();
  const gateRefreshRef = useRef(gateRefresh);
  useEffect(() => {
    gateRefreshRef.current = gateRefresh;
  }, [gateRefresh]);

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
    terminal.textarea?.setAttribute("aria-describedby", hintId);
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
      // AC9: no status bar text and no retry; the page renders again from the server.
      onPracticeLocked: () => gateRefreshRef.current?.request(),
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
  }, [actions, attachCheckRun, createTerminal, hintId, reconnectAttempts, startSlowSeconds]);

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
  const attention = view?.attention ?? null;
  const checkEnvironment = checkBarEnvironment(status);
  const setEnvironmentAttention = layout?.setEnvironmentAttention;
  const setCheckEnvironment = layout?.setCheckEnvironment;

  // The environment switch tab names a stopped or failed environment while the pane is hidden (design 2.3).
  useEffect(() => {
    setEnvironmentAttention?.(attention);
  }, [attention, setEnvironmentAttention]);

  // The check bar's R1 reasons read the environment (status-line.ts checkBarEnvironment).
  useEffect(() => {
    setCheckEnvironment?.(checkEnvironment);
  }, [checkEnvironment, setCheckEnvironment]);

  function press(run: (machine: TerminalMachine) => boolean): void {
    const machine = machineRef.current;
    if (machine === null) return;
    const isAlertShown = isSessionAlertShown();
    if (run(machine)) isAlertShownAtActionRef.current = isAlertShown;
  }

  function act(): void {
    press((machine) => machine.act());
    // AC12: the action removes itself, so focus goes to the actions menu trigger, which every state keeps.
    actionsTriggerRef.current?.focus();
  }

  function changeScreenReaderMode(isOn: boolean): void {
    screenReaderModeRef.current = isOn;
    setIsScreenReaderMode(isOn);
    // Not saved (storage blocked or full), the mode still applies to this page; nothing else to do.
    writeScreenReaderMode(() => window.localStorage, isOn);
  }

  return (
    // Only `pane`: the lesson layout's CSS sizes the section, and a utility for the same property would compete.
    <section
      id={LESSON_PANE_IDS.environment}
      data-region
      data-pane="environment"
      aria-labelledby={headingId}
      className="pane"
    >
      <h2 id={headingId} className="sr-only">
        {environmentRegionHeading}
      </h2>
      <PaneSwitch />
      <StatusBar
        view={barStatus === null ? null : statusView(barStatus)}
        courseHref={courseHref}
        hintId={hintId}
        isMac={isMac}
        onAct={act}
        actionsMenu={
          <ActionsMenu
            disabledReason={actionsDisabledReason(
              layout?.checkView ?? null,
              checkEnvironment,
              status?.kind === "session-expired" && status.isMaintenanceUnauthenticated === true,
            )}
            isScreenReaderMode={isScreenReaderMode}
            onRestart={() => press((machine) => machine.restart())}
            onReset={() => press((machine) => machine.reset())}
            onScreenReaderModeChange={changeScreenReaderMode}
            triggerRef={actionsTriggerRef}
          />
        }
      />
      {/* min-h-0 here and on the content: their automatic minimum would hold xterm's current height, so the
          terminal could grow with the pane but never shrink (design 2.2.4). */}
      <Tabs value="terminal" activationMode="automatic" className="min-h-0 flex-1 px-4 pt-2 pb-4">
        <TabsList aria-label={environmentTabsLabel}>
          <TabsTrigger value="terminal">{terminalTabLabel}</TabsTrigger>
        </TabsList>
        {/* No tab stop of its own: the terminal inside is the panel's focusable content. */}
        <TabsContent
          value="terminal"
          tabIndex={-1}
          className="flex min-h-0 flex-1"
          aria-busy={view?.isAwaitingAttach === true ? "true" : undefined}
        >
          {/* design/system/README.md "Dark-mode rules", "Terminal frame". */}
          {/* Connecting: keys are dropped until `attached` (design 3.6.1 row 32), so the cursor must not invite
              typing; nothing is lost, so the frame keeps its solid border. */}
          <div
            data-terminal-frame
            data-connection={
              view?.isConnectionLost === true
                ? "lost"
                : view?.isAwaitingAttach === true
                  ? "connecting"
                  : undefined
            }
            className="flex min-h-48 flex-col rounded-md border bg-terminal p-3 font-mono text-sm text-terminal-foreground scheme-dark focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring data-[connection=lost]:border-dashed data-[connection=lost]:border-warning [&[data-connection=lost]_.xterm-cursor]:invisible [&[data-connection=connecting]_.xterm-cursor]:invisible"
          >
            {/* Clipped: before the first fit xterm is 80 columns wide, which must never scroll the page sideways. */}
            <div ref={frameRef} className="min-h-0 flex-1 overflow-hidden" />
          </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}

/** The macOS hint variant (design 3.6), decided after mount so the server render never guesses. */
function useIsMac(): boolean {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    const data: unknown = Reflect.get(navigator, "userAgentData");
    const platform =
      typeof data === "object" && data !== null && typeof Reflect.get(data, "platform") === "string"
        ? String(Reflect.get(data, "platform"))
        : navigator.platform;
    setIsMac(/mac/i.test(platform));
  }, []);
  return isMac;
}
