// Holds back a page's server actions once a router navigation away from it has started (#451). Next 16.4.5 runs every
// server action through the router's one useState, so an action dispatched between a navigation's start and its
// commit is entangled with the navigation and holds it until the action ends. A call made in that window is parked
// here instead of dispatched: the old page unmounts at the commit and its parked calls are dropped with it.
// A plain module, no React and no DOM global, so the unit tests import it directly.

export class NavigationAbandonedError extends Error {
  readonly ownerPath: string;

  constructor(ownerPath: string) {
    super(
      `call parked while leaving ${ownerPath} was abandoned: the page was restored from bfcache`,
    );
    this.name = "NavigationAbandonedError";
    this.ownerPath = ownerPath;
  }
}

export interface NavigationGate {
  /**
   * Returns `call()` as is while the owner's page is not being left. While it is, `call` is not invoked: the promise
   * settles with its outcome if a later navigation targets the owner's path again, rejects with
   * NavigationAbandonedError on a bfcache restore, and never settles otherwise.
   */
  run<T>(call: () => Promise<T>): Promise<T>;
  /** Forgets this gate's parked calls for good; the gate itself keeps working. */
  dropParked(): void;
  /** Claims the committed URL for the owner when it equals the owner's path; call it from the mount effect. */
  noteMounted(locationPathname: string): void;
}

export interface PageShowTarget {
  addEventListener(type: "pageshow", listener: (event: Event) => void): void;
}

export interface NavigationGates {
  noteNavigationStart(url: string, currentHref: string): void;
  gateFor(ownerPath: string): NavigationGate;
  watchBfcacheRestore(target: PageShowTarget, currentHref: () => string): void;
}

interface ParkedCall {
  ownerPath: string;
  gate: NavigationGate;
  start(): void;
  abandon(): void;
}

function pathnameOf(url: string, base?: string): string | undefined {
  try {
    return new URL(url, base).pathname;
  } catch (error) {
    // Not URL.canParse: Safari before 17 lacks it. A URL that does not parse is ignored and the previous target kept:
    // parking on a target nobody can navigate back to would hold the page's calls for good.
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}

export function createNavigationGates(): NavigationGates {
  // The pathname of the latest navigation start; undefined until one starts, which means "not leaving".
  let target: string | undefined;
  let startCount = 0;
  let parked: ParkedCall[] = [];

  // Synchronous on purpose: it runs inside onRouterTransitionStart, before that navigation's dispatchAppRouterAction,
  // so the calls it starts are dispatched before the navigation, the "pending at the click" case that does not hold
  // it. Run in a microtask they would be dispatched after it and entangled with it, which is the bug.
  // The owner's entries leave the list before any runs, so a call that triggers another flush cannot run twice.
  function flush(ownerPath: string): void {
    const due = parked.filter((entry) => entry.ownerPath === ownerPath);
    parked = parked.filter((entry) => entry.ownerPath !== ownerPath);
    for (const entry of due) entry.start();
  }

  function noteNavigationStart(url: string, currentHref: string): void {
    const pathname = pathnameOf(url, currentHref);
    if (pathname === undefined) return;
    startCount += 1;
    target = pathname;
    flush(pathname);
  }

  function gateFor(ownerPath: string): NavigationGate {
    // Gates are created while the page renders, after the navigation that brought it has started.
    const startCountAtCreation = startCount;
    const isLeaving = (): boolean => target !== undefined && target !== ownerPath;

    const gate: NavigationGate = {
      run<T>(call: () => Promise<T>): Promise<T> {
        if (!isLeaving()) return call();
        return new Promise<T>((resolve, reject) => {
          parked.push({
            ownerPath,
            gate,
            // Isolated per call: a synchronous throw rejects only this promise. Left to reach Next's try/catch around
            // the hook (router-transition.js:30-38), it would skip the rest of the flush and leave those pending.
            start: () => {
              try {
                resolve(call());
              } catch (error) {
                reject(error);
              }
            },
            abandon: () => reject(new NavigationAbandonedError(ownerPath)),
          });
        });
      },
      dropParked(): void {
        parked = parked.filter((entry) => entry.gate !== gate);
      },
      // The hook's target can differ from the path the page commits at (a server redirect reached by a client
      // navigation, a non-canonical href); without the claim a page mounted that way would park its whole mount chain.
      // Next writes history in HistoryUpdater's useInsertionEffect (app-router.js:73-74), before passive effects, so
      // the URL is the committed one here. No claim once a later navigation has started: that one is leaving.
      // Known limit: a navigation away that a redirect brings back to this same page commits without a remount, so
      // nothing calls this and the gate stays leaving until the next navigation or a reload.
      noteMounted(locationPathname: string): void {
        if (startCount !== startCountAtCreation) return;
        if (locationPathname !== ownerPath || target === ownerPath) return;
        target = ownerPath;
        flush(ownerPath);
      },
    };
    return gate;
  }

  // Next restores its router on a bfcache pageshow without calling the hook (app-router.js:199-215), so the target
  // recorded before the page was left would make every call of the restored page park. Calls still parked belong to
  // the visit the learner ended: running a reset or restart now would act late on a workspace they may have used
  // since, and leaving them pending would freeze the restored status. A rejection is the truthful "not done": the
  // machine shows its generic start-failed copy with a retry, a rejected reset or restart included.
  function watchBfcacheRestore(eventTarget: PageShowTarget, currentHref: () => string): void {
    eventTarget.addEventListener("pageshow", (event) => {
      if (Reflect.get(event, "persisted") !== true) return;
      target = pathnameOf(currentHref());
      const abandoned = parked;
      parked = [];
      for (const entry of abandoned) entry.abandon();
    });
  }

  return { noteNavigationStart, gateFor, watchBfcacheRestore };
}

/** The app's one instance, shared by instrumentation-client.ts and every gated page owner. */
export const navigationGates: NavigationGates = createNavigationGates();
