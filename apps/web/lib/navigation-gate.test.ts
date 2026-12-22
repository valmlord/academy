import { describe, expect, it, vi } from "vitest";
import { createNavigationGates, NavigationAbandonedError } from "./navigation-gate";

// The navigation gate of #451 (design 1.1 and 5.1): which calls run, park, flush, drop or are abandoned.

const ORIGIN = "http://academy.test";
const OWNER_PATH = "/courses/c/lessons/a";
const OTHER_PATH = "/courses/c/lessons/b";
const OWNER_HREF = `${ORIGIN}${OWNER_PATH}`;

type Outcome =
  | { status: "pending" }
  | { status: "fulfilled"; value: unknown }
  | { status: "rejected"; reason: unknown };

function observe(promise: Promise<unknown>): { current(): Outcome } {
  let outcome: Outcome = { status: "pending" };
  promise.then(
    (value) => {
      outcome = { status: "fulfilled", value };
    },
    (reason: unknown) => {
      outcome = { status: "rejected", reason };
    },
  );
  return { current: () => outcome };
}

// A macrotask lets every settled promise run its handlers, so a promise still pending after it never settled.
function afterMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function pageShowTarget(): { target: EventTarget; show(persisted: boolean): void } {
  const target = new EventTarget();
  return {
    target,
    show: (persisted) => target.dispatchEvent(new PageTransitionEvent("pageshow", { persisted })),
  };
}

describe("navigation gate", () => {
  it("runs the call at once and passes its result through when no navigation has started", async () => {
    const gates = createNavigationGates();
    const call = vi.fn(() => Promise.resolve("peeked"));

    const result = gates.gateFor(OWNER_PATH).run(call);

    expect(call).toHaveBeenCalledTimes(1);
    await expect(result).resolves.toBe("peeked");
  });

  it("does not call the action after a navigation to another path started, and its promise stays pending", async () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("opened"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);

    const outcome = observe(gate.run(call));
    await afterMacrotask();

    expect(call).not.toHaveBeenCalled();
    expect(outcome.current()).toEqual({ status: "pending" });
  });

  it("runs a parked call once, inside the navigation start that targets the owner's path again", async () => {
    const gates = createNavigationGates();
    const restore = pageShowTarget();
    gates.watchBfcacheRestore(restore.target, () => OWNER_HREF);
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("started"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const outcome = observe(gate.run(call));
    expect(call).not.toHaveBeenCalled();

    gates.noteNavigationStart(OWNER_PATH, `${ORIGIN}${OTHER_PATH}`);

    expect(call).toHaveBeenCalledTimes(1);
    await afterMacrotask();
    expect(outcome.current()).toEqual({ status: "fulfilled", value: "started" });
    gates.noteNavigationStart(OWNER_PATH, OWNER_HREF);
    restore.show(true);
    await afterMacrotask();
    expect(call).toHaveBeenCalledTimes(1);
    expect(outcome.current()).toEqual({ status: "fulfilled", value: "started" });
  });

  it("settles a parked call with the action's rejection when it runs", async () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const failure = new Error("start failed");
    const call = vi.fn(() => Promise.reject(failure));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const outcome = observe(gate.run(call));
    expect(call).not.toHaveBeenCalled();

    gates.noteNavigationStart(OWNER_PATH, `${ORIGIN}${OTHER_PATH}`);
    await afterMacrotask();

    expect(outcome.current()).toEqual({ status: "rejected", reason: failure });
  });

  it("treats a navigation to the same path with another search or hash as staying", () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("read"));

    gates.noteNavigationStart(`${OWNER_PATH}?tab=task#outcomes`, OWNER_HREF);
    void gate.run(call);

    expect(call).toHaveBeenCalledTimes(1);
  });

  it("resolves a relative URL against the current href, and an absolute one as it is", () => {
    const relativeGates = createNavigationGates();
    const absoluteGates = createNavigationGates();
    const calls = {
      relativeOwner: vi.fn(() => Promise.resolve("owner")),
      relativeTarget: vi.fn(() => Promise.resolve("target")),
      absoluteOwner: vi.fn(() => Promise.resolve("owner")),
      absoluteTarget: vi.fn(() => Promise.resolve("target")),
    };

    relativeGates.noteNavigationStart("b", OWNER_HREF);
    void relativeGates.gateFor(OWNER_PATH).run(calls.relativeOwner);
    void relativeGates.gateFor(OTHER_PATH).run(calls.relativeTarget);
    absoluteGates.noteNavigationStart(`${ORIGIN}${OTHER_PATH}`, "http://elsewhere.test/x/y");
    void absoluteGates.gateFor(OWNER_PATH).run(calls.absoluteOwner);
    void absoluteGates.gateFor(OTHER_PATH).run(calls.absoluteTarget);

    expect(calls.relativeOwner).not.toHaveBeenCalled();
    expect(calls.relativeTarget).toHaveBeenCalledTimes(1);
    expect(calls.absoluteOwner).not.toHaveBeenCalled();
    expect(calls.absoluteTarget).toHaveBeenCalledTimes(1);
  });

  it("never runs a call dropped by dropParked, even after a navigation back to the owner's path", async () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("reset"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const outcome = observe(gate.run(call));

    gate.dropParked();
    gates.noteNavigationStart(OWNER_PATH, `${ORIGIN}${OTHER_PATH}`);
    await afterMacrotask();

    expect(call).not.toHaveBeenCalled();
    expect(outcome.current()).toEqual({ status: "pending" });
  });

  it("keeps working after dropParked: a call made while staying runs at once", () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("peeked"));

    gate.dropParked();
    void gate.run(call);

    expect(call).toHaveBeenCalledTimes(1);
  });

  it("runs only the parked calls of the gate whose path the navigation targets", () => {
    const gates = createNavigationGates();
    const ownerGate = gates.gateFor(OWNER_PATH);
    const otherGate = gates.gateFor(OTHER_PATH);
    const ownerCall = vi.fn(() => Promise.resolve("owner"));
    const otherCall = vi.fn(() => Promise.resolve("other"));
    gates.noteNavigationStart("/courses/c", OWNER_HREF);
    void ownerGate.run(ownerCall);
    void otherGate.run(otherCall);

    gates.noteNavigationStart(OWNER_PATH, `${ORIGIN}/courses/c`);

    expect(ownerCall).toHaveBeenCalledTimes(1);
    expect(otherCall).not.toHaveBeenCalled();
  });

  it("rejects a parked call on a bfcache restore without calling it, and a call made after it runs at once", async () => {
    const gates = createNavigationGates();
    const restore = pageShowTarget();
    gates.watchBfcacheRestore(restore.target, () => OWNER_HREF);
    const gate = gates.gateFor(OWNER_PATH);
    const parkedCall = vi.fn(() => Promise.resolve("reset"));
    const laterCall = vi.fn(() => Promise.resolve("peeked"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const outcome = observe(gate.run(parkedCall));

    restore.show(true);
    void gate.run(laterCall);
    await afterMacrotask();

    expect(parkedCall).not.toHaveBeenCalled();
    const current = outcome.current();
    expect(current.status).toBe("rejected");
    if (current.status !== "rejected") return;
    expect(current.reason).toBeInstanceOf(NavigationAbandonedError);
    expect(current.reason).toMatchObject({ ownerPath: OWNER_PATH });
    expect(laterCall).toHaveBeenCalledTimes(1);
  });

  it("changes nothing on a pageshow that is not a bfcache restore", async () => {
    const gates = createNavigationGates();
    const restore = pageShowTarget();
    gates.watchBfcacheRestore(restore.target, () => OWNER_HREF);
    const gate = gates.gateFor(OWNER_PATH);
    const parkedCall = vi.fn(() => Promise.resolve("reset"));
    const laterCall = vi.fn(() => Promise.resolve("peeked"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const outcome = observe(gate.run(parkedCall));

    restore.show(false);
    void gate.run(laterCall);
    await afterMacrotask();

    expect(outcome.current()).toEqual({ status: "pending" });
    expect(parkedCall).not.toHaveBeenCalled();
    expect(laterCall).not.toHaveBeenCalled();
  });

  it("keeps the previous target when the URL does not parse, and does not throw", () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("opened"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);

    expect(() => gates.noteNavigationStart("http://[", OWNER_HREF)).not.toThrow();
    void gate.run(call);

    expect(call).not.toHaveBeenCalled();
  });

  it("claims the committed URL at mount: the owner's parked calls run and new calls run at once", async () => {
    const gates = createNavigationGates();
    gates.noteNavigationStart("/redirects-to-a", OWNER_HREF);
    const gate = gates.gateFor(OWNER_PATH);
    const parkedCall = vi.fn(() => Promise.resolve("peeked"));
    const laterCall = vi.fn(() => Promise.resolve("started"));
    const outcome = observe(gate.run(parkedCall));
    expect(parkedCall).not.toHaveBeenCalled();

    gate.noteMounted(OWNER_PATH);
    void gate.run(laterCall);

    expect(parkedCall).toHaveBeenCalledTimes(1);
    expect(laterCall).toHaveBeenCalledTimes(1);
    await afterMacrotask();
    expect(outcome.current()).toEqual({ status: "fulfilled", value: "peeked" });
  });

  it("does not claim at mount when the committed URL is another path", () => {
    const gates = createNavigationGates();
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const gate = gates.gateFor(OWNER_PATH);
    const call = vi.fn(() => Promise.resolve("peeked"));
    void gate.run(call);

    gate.noteMounted(OTHER_PATH);

    expect(call).not.toHaveBeenCalled();
  });

  it("does not claim at mount once a navigation started after the gate was created", () => {
    const gates = createNavigationGates();
    gates.noteNavigationStart("/redirects-to-a", OWNER_HREF);
    const gate = gates.gateFor(OWNER_PATH);
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const call = vi.fn(() => Promise.resolve("peeked"));
    void gate.run(call);

    gate.noteMounted(OWNER_PATH);

    expect(call).not.toHaveBeenCalled();
  });

  it("rejects only the parked call that throws synchronously on flush, and still runs the next one", async () => {
    const gates = createNavigationGates();
    const gate = gates.gateFor(OWNER_PATH);
    const failure = new Error("thrown before a promise");
    const throwingCall = vi.fn((): Promise<string> => {
      throw failure;
    });
    const nextCall = vi.fn(() => Promise.resolve("opened"));
    gates.noteNavigationStart(OTHER_PATH, OWNER_HREF);
    const throwingOutcome = observe(gate.run(throwingCall));
    const nextOutcome = observe(gate.run(nextCall));
    expect(throwingCall).not.toHaveBeenCalled();
    expect(nextCall).not.toHaveBeenCalled();

    gates.noteNavigationStart(OWNER_PATH, `${ORIGIN}${OTHER_PATH}`);
    await afterMacrotask();

    expect(throwingOutcome.current()).toEqual({ status: "rejected", reason: failure });
    expect(nextOutcome.current()).toEqual({ status: "fulfilled", value: "opened" });
  });
});
