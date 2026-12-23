import type { MachineClock } from "../terminal/machine";

/**
 * Dispatched on window, a plain Event with no detail, each time the check bar status line's text is
 * written, so another live text of the page, the attempt history's status container, can count
 * CHECK_STATUS_TEXT_GAP_MS from it (ia.md R2).
 */
export const CHECK_STATUS_TEXT_SET_EVENT = "academy:check-status-text-set";

// Paces the check bar status line (checks.md "Live regions", text gap; ia.md R2). Browsers compare
// the accessibility tree once per frame, so two texts inside one frame can reach a screen reader as
// one change; the gap makes each its own. A text due sooner waits, only the newest waiting text is
// set, a text equal to the shown one is dropped, and a re-announce of a shown non-empty text sets
// "" first and the text one gap later.

export interface StatusTextGapOptions {
  /** The text the line is rendered with: "" or the nothing-to-run text (checks.md B1, B2). */
  initialText: string;
  /** `CHECK_STATUS_TEXT_GAP_MS`. */
  gapMs: number;
  clock: MachineClock;
  /**
   * Writes the live region; must not throw. It is the last call of every path and the gap's state
   * already holds the text it writes, so it may call `set` or `dispose`
   * (an unmount flushed at once).
   */
  onText(text: string): void;
}

export interface SetTextOptions {
  /**
   * Set the text again, empty first, when the line already shows it: a press answered with that
   * text (checks.md B31-B33), or a re-read's equal end text (B9, B10).
   */
  isReannounce: boolean;
}

interface WaitingText {
  text: string;
  isReannounce: boolean;
}

export class StatusTextGap {
  readonly #options: StatusTextGapOptions;
  #shown: string;
  #lastSetAt: number | null = null;
  #pending: WaitingText | null = null;
  #cancelTimer: (() => void) | null = null;
  #isDisposed = false;

  constructor(options: StatusTextGapOptions) {
    this.#options = options;
    this.#shown = options.initialText;
  }

  set(text: string, options?: SetTextOptions): void {
    if (this.#isDisposed) return;
    const waiting: WaitingText = { text, isReannounce: options?.isReannounce ?? false };
    this.#pending = waiting;
    const remainingMs = this.#remainingGapMs();
    if (remainingMs <= 0) {
      this.#flush(waiting);
      return;
    }
    // An armed timer is kept: only a flush moves lastSetAt, and every flush cancels it first, so
    // the armed one is due at or just before the gap ends.
    if (this.#cancelTimer === null) this.#arm(remainingMs);
  }

  dispose(): void {
    this.#cancel();
    this.#pending = null;
    this.#isDisposed = true;
  }

  #flush(waiting: WaitingText): void {
    this.#cancel();
    this.#pending = null;
    if (waiting.text !== this.#shown) {
      this.#write(waiting.text);
    } else if (waiting.isReannounce && this.#shown !== "") {
      this.#pending = { text: waiting.text, isReannounce: false };
      this.#arm(this.#options.gapMs);
      this.#write("");
    }
  }

  // A timer can fire after now() passed its due time or before it, so the firing checks
  // the gap again.
  #onTimer(): void {
    this.#cancelTimer = null;
    const waiting = this.#pending;
    if (waiting === null) return;
    const remainingMs = this.#remainingGapMs();
    if (remainingMs <= 0) this.#flush(waiting);
    else this.#arm(remainingMs);
  }

  // onText goes last, after the state is recorded: a dispose() made inside it cancels everything
  // the flush armed, and a set() made inside it waits a full gap after this text.
  #write(text: string): void {
    this.#shown = text;
    this.#lastSetAt = this.#options.clock.now();
    this.#options.onText(text);
  }

  /** Zero or less once a text may be set. */
  #remainingGapMs(): number {
    if (this.#lastSetAt === null) return 0;
    return this.#options.gapMs - (this.#options.clock.now() - this.#lastSetAt);
  }

  #arm(ms: number): void {
    this.#cancelTimer = this.#options.clock.setTimer(() => this.#onTimer(), ms);
  }

  #cancel(): void {
    this.#cancelTimer?.();
    this.#cancelTimer = null;
  }
}
