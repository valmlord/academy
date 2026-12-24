// Browser APIs jsdom lacks, for component tests that render the environment panel. Radix's menu and dialog in
// jsdom 30 need nothing more: IntersectionObserver and the pointer capture and scrollIntoView methods were
// stubbed once and removed again, because no test went red without them (#106 commit 6).

/** Records what it observes, its callback and whether it was disconnected; never calls back by itself (jsdom has no layout). */
export class RecordingResizeObserver {
  static readonly instances: RecordingResizeObserver[] = [];
  readonly observed: Element[] = [];
  isDisconnected = false;

  constructor(readonly callback: ResizeObserverCallback) {
    RecordingResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target);
  }

  unobserve(target: Element): void {
    const index = this.observed.indexOf(target);
    if (index !== -1) this.observed.splice(index, 1);
  }

  disconnect(): void {
    this.isDisconnected = true;
  }
}

/** A `matchMedia` that answers every query with `matches`; `setMatches` tells the listeners of the change. */
export class FakeMatchMedia {
  matches: boolean;
  private readonly listeners = new Set<() => void>();

  constructor(matches: boolean) {
    this.matches = matches;
  }

  readonly matchMedia = (): {
    matches: boolean;
    addEventListener(type: "change", listener: () => void): void;
    removeEventListener(type: "change", listener: () => void): void;
  } => ({
    matches: this.matches,
    addEventListener: (_type, listener) => void this.listeners.add(listener),
    removeEventListener: (_type, listener) => void this.listeners.delete(listener),
  });

  setMatches(matches: boolean): void {
    this.matches = matches;
    for (const listener of this.listeners) listener();
  }
}
