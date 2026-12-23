// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inputFrame } from "@/lib/terminal/protocol";
import type { TerminalStatus } from "@/lib/terminal/state";
import {
  type FakeSocket,
  type Harness,
  harness,
  RUNNING,
  settle,
  T0,
  ticket,
  toRunning,
} from "@/test/terminal-machine";

// U-machine, restart and reset (#106 design 3.2): both leave a running environment through starting, both keep
// the connection open at the press until the answer (#570), and only a reset that answered running shows the
// reset note.

const RENEW_IN_MS = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("restart and reset", () => {
  it("restarts with the connection kept and never shows the stop the restart itself sends (MK-F1)", async () => {
    const h = harness();
    const old = await toRunning(h);
    const pending: TerminalStatus = {
      kind: "starting",
      copy: "starting",
      startedAt: 0,
      isSlow: false,
      connection: { kind: "running" },
    };

    h.machine.restart();
    expect(h.status()).toEqual(pending);
    expect(h.restarts).toHaveLength(1);
    const peeksBefore = h.peeks.length;
    const opensBefore = h.opens.length;
    old.closedBy(4002);
    expect(h.status()).toEqual(pending);
    expect(h.peeks).toHaveLength(peeksBefore);
    expect(h.opens).toHaveLength(opensBefore);
    h.restarts[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    h.lastSocket().attached(false);

    expect(h.status()).toEqual({ kind: "running" });
    expect(old.closeCalls).toBe(0);
    expect(h.statuses.map((status) => status.kind)).not.toContain("stopped");
  });

  it("resets with the creating copy and keeps the reset note until the status changes", async () => {
    const h = harness();
    await toRunning(h);

    h.machine.reset();

    expect(h.status()).toMatchObject({ kind: "starting", copy: "creating" });
    expect(h.resets).toHaveLength(1);
    h.resets[0]?.resolve(RUNNING);
    await settle();
    expect(h.status()).toEqual({ kind: "connecting", note: "workspace-reset" });
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    const socket = h.lastSocket();
    socket.attached(false);
    expect(h.status()).toEqual({ kind: "running", note: "workspace-reset" });
    socket.closedBy(1006);
    expect(h.status()).toEqual({ kind: "reconnecting" });
    vi.advanceTimersByTime(1000);
    h.lastOpen().resolve(ticket("t3"));
    await settle();
    h.lastSocket().attached(false);
    expect(h.status()).toEqual({ kind: "running" });
    expect(h.status()).not.toHaveProperty("note");
  });

  it("shows a failed reset as its failure and an unauthenticated one as an expired session", async () => {
    const failing = harness();
    await toRunning(failing);
    failing.machine.reset();
    failing.resets[0]?.resolve({ kind: "docker-down" });
    await settle();

    const expiring = harness();
    await toRunning(expiring);
    expiring.machine.reset();
    expiring.resets[0]?.resolve({ kind: "unauthenticated" });
    await settle();

    expect(failing.status()).toEqual({ kind: "failed", failure: { kind: "docker-down" } });
    expect(expiring.status()).toMatchObject({ kind: "session-expired" });
    expect(expiring.sessionExpired).toHaveBeenCalledTimes(1);
  });

  it("does nothing while the environment is stopped or still starting", async () => {
    const stopped = harness();
    const socket = await toRunning(stopped);
    socket.closedBy(4002);
    stopped.peeks[1]?.resolve({ kind: "stopped" });
    await settle();
    const starting = harness();
    starting.machine.mount();
    const stoppedBefore = stopped.status();
    const startingBefore = starting.status();

    for (const h of [stopped, starting]) {
      h.machine.restart();
      h.machine.reset();
    }

    expect(stopped.restarts).toEqual([]);
    expect(stopped.resets).toEqual([]);
    expect(stopped.status()).toEqual(stoppedBefore);
    expect(starting.restarts).toEqual([]);
    expect(starting.resets).toEqual([]);
    expect(starting.status()).toEqual(startingBefore);
  });

  it("lets a renewal in flight go on while the restart is pending (MK-F2)", async () => {
    const h = harness();
    const old = await toRunning(h, RENEW_IN_MS);
    vi.advanceTimersByTime(RENEW_IN_MS);
    const renewal = h.lastOpen();
    const socketsBefore = h.sockets.length;

    h.machine.restart();
    renewal.resolve(ticket("renewed", RENEW_IN_MS));
    await settle();
    expect(h.sockets).toHaveLength(socketsBefore + 1);
    h.lastSocket().attached(false);

    expect(old.closeCalls).toBe(1);
    expect(h.status()).toMatchObject({ kind: "starting", connection: { kind: "running" } });
  });

  it("shows a rejected restart as a failed start", async () => {
    const h = harness();
    await toRunning(h);

    h.machine.restart();
    h.restarts[0]?.reject(new Error("network"));
    await settle();

    expect(h.status()).toEqual({ kind: "failed", failure: { kind: "start-failed" } });
  });

  it("opens nothing when the restart answers after an unmount", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.restart();
    const opensBefore = h.opens.length;

    h.machine.unmount();
    h.restarts[0]?.resolve(RUNNING);
    await settle();

    expect(h.opens).toHaveLength(opensBefore);
  });

  it("ignores restart and reset after an unmount even though the kept status reads running", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.unmount();
    const statusesBefore = h.statuses.length;

    h.machine.restart();
    h.machine.reset();

    expect(h.status()).toEqual({ kind: "running" });
    expect(h.restarts).toEqual([]);
    expect(h.resets).toEqual([]);
    expect(h.statuses).toHaveLength(statusesBefore);
  });

  it.each([
    {
      name: "restart",
      act: (h: Harness) => h.machine.restart(),
      calls: (h: Harness) => h.restarts,
    },
    { name: "reset", act: (h: Harness) => h.machine.reset(), calls: (h: Harness) => h.resets },
  ])(
    "$name keeps the connection and names the run when the server refuses because a check runs (MK-F3)",
    async ({ act, calls }) => {
      const h = harness();
      const old = await toRunning(h);
      const statusAtReport: (string | undefined)[] = [];
      h.checkRunning.mockImplementation(() => statusAtReport.push(h.statuses.at(-1)?.kind));
      const opensBefore = h.opens.length;

      act(h);
      calls(h)[0]?.resolve({ kind: "check-running", runningAttemptId: "attempt-1" });
      await settle();
      h.machine.input("x");

      expect(h.checkRunning.mock.calls).toEqual([["attempt-1"]]);
      expect(statusAtReport).toEqual(["running"]);
      expect(h.status()).toEqual({ kind: "running" });
      expect(h.opens).toHaveLength(opensBefore);
      expect(old.closeCalls).toBe(0);
      expect(old.sent.at(-1)).toBe(inputFrame("x"));
    },
  );
});

// ia.md R2 B37: a 401 on the restart's or reset's own request (the call, or the ticket after a call that answered
// running) marks the expired session, and the machine then refuses both until a reload.
describe("restart and reset answered unauthenticated", () => {
  /** Restart from running, the call answers running, the ticket after it answers unauthenticated. */
  async function toRestartTicketExpired(h: Harness): Promise<void> {
    await toRunning(h);
    h.machine.restart();
    h.restarts[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();
  }

  it.each([
    {
      name: "restart",
      act: (h: Harness) => h.machine.restart(),
      calls: (h: Harness) => h.restarts,
    },
    { name: "reset", act: (h: Harness) => h.machine.reset(), calls: (h: Harness) => h.resets },
  ])(
    "marks the expired session as its own when the $name call answers unauthenticated (MM-1)",
    async ({ act, calls }) => {
      const h = harness();
      await toRunning(h);

      act(h);
      calls(h)[0]?.resolve({ kind: "unauthenticated" });
      await settle();

      expect(h.status()).toEqual({
        kind: "session-expired",
        shown: { kind: "running" },
        isMaintenanceUnauthenticated: true,
        isConnectionKept: true,
      });
    },
  );

  it("marks it when the ticket after a restart that answered running answers unauthenticated (MM-2)", async () => {
    const h = harness();

    await toRestartTicketExpired(h);

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "connecting" },
      isMaintenanceUnauthenticated: true,
    });
  });

  it("does not mark it when a try's ticket answers unauthenticated after the kept connection dropped following a 409 (MM-3)", async () => {
    const h = harness();
    const old = await toRunning(h);
    h.machine.restart();
    h.restarts[0]?.resolve({ kind: "check-running", runningAttemptId: "attempt-1" });
    await settle();
    old.closedBy(1006);
    vi.advanceTimersByTime(1000);

    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();

    expect(h.status()).toEqual({ kind: "session-expired", shown: { kind: "connecting" } });
  });

  it("refuses restart and reset after the ticket of a successful restart answered unauthenticated (MM-4)", async () => {
    const h = harness();
    await toRestartTicketExpired(h);
    const before = h.status();

    h.machine.restart();
    h.machine.reset();

    expect(h.restarts).toHaveLength(1);
    expect(h.resets).toHaveLength(0);
    expect(h.status()).toEqual(before);
  });

  it("still restarts out of an expiry another request found (MM-5)", async () => {
    const h = harness();
    h.machine.mount();
    h.peeks[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();

    h.machine.restart();

    expect(h.restarts).toHaveLength(1);
  });

  it("keeps the mark when the agent key note is composed on (MM-6)", async () => {
    const h = harness();
    await toRestartTicketExpired(h);

    h.agentKeyReads.at(-1)?.resolve({ kind: "known", hasAgentApiKey: false });
    await settle();

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "connecting", isAgentKeyMissing: true },
      isMaintenanceUnauthenticated: true,
    });
  });
});

// #570 rows KP0-KP9, KA1-KA5, KE1-KE4 and rule G8 (machine.ts header): the connection open at the press runs on
// while the call is pending, the ends that would stop it are held and the answer decides them.
describe("kept connection while the call is pending (#570)", () => {
  const CHECK_RUNNING = { kind: "check-running", runningAttemptId: "attempt-1" } as const;
  const UNAUTHENTICATED = { kind: "unauthenticated" } as const;

  /** Restart from running, then a drop: the backoff's try asks for a ticket that is still pending (CO). */
  async function toPendingTry(h: Harness): Promise<FakeSocket> {
    const old = await toRunning(h);
    h.machine.restart();
    old.closedBy(1006);
    vi.advanceTimersByTime(1000);
    return old;
  }

  /** Mount with a renewal, then the renewal's ticket answers 401: SE shown running, an expiry another request found. */
  async function toRenewalExpired(h: Harness): Promise<void> {
    await toRunning(h, RENEW_IN_MS);
    vi.advanceTimersByTime(RENEW_IN_MS);
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();
  }

  it("sends keys to and shows output of the kept shell while pending (MK-1)", async () => {
    const h = harness();
    const old = await toRunning(h);

    h.machine.restart();
    h.machine.input("x");
    old.output("pending");

    expect(old.sent.at(-1)).toBe(inputFrame("x"));
    expect(h.terminal.writes()).toContain("bytes:pending");
  });

  it.each([
    { code: 1006, kind: "reconnecting" },
    { code: 4001, kind: "taken-over" },
    { code: 4000, kind: "shell-exited" },
  ])(
    "applies a close $code at once while the bar keeps starting (MK-2)",
    async ({ code, kind }) => {
      const h = harness();
      const old = await toRunning(h);

      h.machine.restart();
      old.closedBy(code);

      expect(h.status()).toMatchObject({ kind: "starting", connection: { kind } });
    },
  );

  it("ends a 401 after the connection dropped and attached again on the kept running connection (MK-3)", async () => {
    const h = harness();
    const old = await toPendingTry(h);
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    h.lastSocket().attached(false);

    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "running" },
      isMaintenanceUnauthenticated: true,
      isConnectionKept: true,
    });
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.sockets).toHaveLength(2);
    expect(old.closeCalls).toBe(0);
  });

  it("shows a 4002 held during the call as stopped after a 401, then the peek refines it (MK-4)", async () => {
    const h = harness();
    const old = await toRunning(h);
    h.machine.restart();
    const pending = h.status();
    old.closedBy(4002);
    expect(h.status()).toEqual(pending);

    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();
    const atAnswer = h.status();
    h.peeks[1]?.resolve({ kind: "limits" });
    await settle();

    expect(atAnswer).toEqual({
      kind: "session-expired",
      shown: { kind: "stopped", isMemoryLimit: false },
      isMaintenanceUnauthenticated: true,
      isConnectionKept: true,
    });
    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "stopped", isMemoryLimit: true },
      isMaintenanceUnauthenticated: true,
      isConnectionKept: true,
    });
    expect(h.peeks).toHaveLength(2);
  });

  it("shows a 4002 held during the call as stopped after a 409, the run named last (MK-5)", async () => {
    const h = harness();
    const old = await toRunning(h);
    const statusAtReport: (string | undefined)[] = [];
    h.checkRunning.mockImplementation(() => statusAtReport.push(h.statuses.at(-1)?.kind));
    h.machine.restart();
    old.closedBy(4002);
    const opensBefore = h.opens.length;

    h.restarts[0]?.resolve(CHECK_RUNNING);
    await settle();

    expect(statusAtReport).toEqual(["stopped"]);
    expect(h.peeks).toHaveLength(2);
    expect(h.opens).toHaveLength(opensBefore);
  });

  it.each([
    { answer: "stopped", isMemoryLimit: false },
    { answer: "limits", isMemoryLimit: true },
  ] as const)(
    "holds a try's ticket answered $answer, then shows it after a 401 (MK-6)",
    async ({ answer, isMemoryLimit }) => {
      const h = harness();
      await toPendingTry(h);
      expect(h.status()).toMatchObject({ kind: "starting", connection: { kind: "connecting" } });

      h.lastOpen().resolve({ kind: answer });
      await settle();
      const opensBefore = h.opens.length;
      vi.advanceTimersByTime(60_000);
      expect(h.opens).toHaveLength(opensBefore);
      h.restarts[0]?.resolve(UNAUTHENTICATED);
      await settle();

      expect(h.status()).toEqual({
        kind: "session-expired",
        shown: { kind: "stopped", isMemoryLimit },
        isMaintenanceUnauthenticated: true,
        isConnectionKept: true,
      });
      expect(h.peeks).toHaveLength(1);
    },
  );

  it("holds a try's 401 and ends in a marked expiry when the restart answers 401 (MK-7)", async () => {
    const h = harness();
    await toPendingTry(h);

    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();
    expect(h.sessionExpired).not.toHaveBeenCalled();
    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "connecting" },
      isMaintenanceUnauthenticated: true,
    });
    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
  });

  it("ignores a held try's 401 when the restart answers running (MK-8)", async () => {
    const h = harness();
    await toPendingTry(h);
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();
    const opensBefore = h.opens.length;

    h.restarts[0]?.resolve(RUNNING);
    await settle();

    expect(h.status()).toEqual({ kind: "connecting" });
    expect(h.sessionExpired).not.toHaveBeenCalled();
    expect(h.opens).toHaveLength(opensBefore + 1);
  });

  it("turns a held try's 401 into an unmarked expiry at a 409, then names the run (MK-9)", async () => {
    const h = harness();
    await toPendingTry(h);
    const statusAtReport: (string | undefined)[] = [];
    h.checkRunning.mockImplementation(() => statusAtReport.push(h.statuses.at(-1)?.kind));
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();

    h.restarts[0]?.resolve(CHECK_RUNNING);
    await settle();

    expect(h.status()).toEqual({ kind: "session-expired", shown: { kind: "connecting" } });
    expect(statusAtReport).toEqual(["session-expired"]);
  });

  it("holds a try's docker-down, then shows it after a 401 (MK-10)", async () => {
    const h = harness();
    await toPendingTry(h);

    h.lastOpen().resolve({ kind: "docker-down" });
    await settle();
    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "failed", failure: { kind: "docker-down" } },
      isMaintenanceUnauthenticated: true,
      isConnectionKept: true,
    });
  });

  it("follows the kept connection after a 401 until a try's 401 ends it (MK-11)", async () => {
    const h = harness();
    const old = await toRunning(h);
    h.machine.restart();
    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();
    const kept = { isMaintenanceUnauthenticated: true, isConnectionKept: true } as const;
    expect(h.status()).toEqual({ kind: "session-expired", shown: { kind: "running" }, ...kept });

    old.closedBy(1006);
    const lost = h.status();
    vi.advanceTimersByTime(1000);
    const trying = h.status();
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();

    expect(lost).toEqual({ kind: "session-expired", shown: { kind: "reconnecting" }, ...kept });
    expect(trying).toEqual({ kind: "session-expired", shown: { kind: "connecting" }, ...kept });
    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "connecting" },
      isMaintenanceUnauthenticated: true,
    });
    expect(h.sessionExpired).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: "pending",
      arrange: (h: Harness, old: FakeSocket) => {
        h.machine.restart();
        old.closedBy(4001);
        return Promise.resolve();
      },
    },
    {
      name: "kept expiry",
      arrange: async (h: Harness, old: FakeSocket) => {
        h.machine.restart();
        h.restarts[0]?.resolve(UNAUTHENTICATED);
        await settle();
        old.closedBy(4001);
      },
    },
  ])(
    "sends nothing for Open here, restart or reset after a takeover while $name (MK-12)",
    async ({ arrange }) => {
      const h = harness();
      const old = await toRunning(h);
      await arrange(h, old);
      const opensBefore = h.opens.length;

      h.machine.act();
      h.machine.restart();
      h.machine.reset();
      await settle();

      expect(h.opens).toHaveLength(opensBefore);
      expect(h.restarts).toHaveLength(1);
      expect(h.resets).toHaveLength(0);
    },
  );

  it("keeps the slow note on its own timer while the connection changes (MK-13)", async () => {
    const h = harness();
    const old = await toRunning(h);
    h.machine.restart();

    vi.advanceTimersByTime(7000);
    old.closedBy(1006);

    expect(h.status()).toEqual({
      kind: "starting",
      copy: "starting",
      startedAt: 0,
      isSlow: true,
      connection: { kind: "reconnecting" },
    });
  });

  it("freezes the connection on a held stop, so no timer opens a socket (MK-14)", async () => {
    const h = harness();
    const old = await toRunning(h, RENEW_IN_MS);
    h.machine.restart();
    old.closedBy(4002);
    const opensBefore = h.opens.length;
    const socketsBefore = h.sockets.length;

    vi.advanceTimersByTime(10 * RENEW_IN_MS);

    expect(h.opens).toHaveLength(opensBefore);
    expect(h.sockets).toHaveLength(socketsBefore);
    expect(h.status()).toEqual({
      kind: "starting",
      copy: "starting",
      startedAt: 0,
      isSlow: true,
      connection: { kind: "running" },
    });
  });

  it("drops a renewal ticket still in flight on a held stop (MK-15)", async () => {
    const h = harness();
    const old = await toRunning(h, RENEW_IN_MS);
    vi.advanceTimersByTime(RENEW_IN_MS);
    const renewal = h.lastOpen();
    h.machine.restart();
    old.closedBy(4002);
    const socketsBefore = h.sockets.length;

    renewal.resolve(ticket("late", RENEW_IN_MS));
    await settle();

    expect(h.sockets).toHaveLength(socketsBefore);
  });

  it("drops the kept socket at once when the restart answers running (MK-16)", async () => {
    const h = harness();
    const old = await toRunning(h);
    h.machine.restart();

    h.restarts[0]?.resolve(RUNNING);
    await settle();

    expect(old.closeCalls).toBe(1);
    expect(h.status()).toEqual({ kind: "connecting" });
  });

  it("drops a try's ticket still in flight when the restart answers running (MK-17)", async () => {
    const h = harness();
    await toPendingTry(h);
    const stale = h.lastOpen();
    const socketsBefore = h.sockets.length;

    h.restarts[0]?.resolve(RUNNING);
    await settle();
    stale.resolve(ticket("stale"));
    await settle();

    expect(h.sockets).toHaveLength(socketsBefore);
    expect(h.status()).toEqual({ kind: "connecting" });
  });

  it("sends nothing for a second restart or reset while one is pending (MK-18)", async () => {
    const h = harness();
    await toRunning(h);

    h.machine.restart();
    h.machine.restart();
    h.machine.reset();

    expect(h.restarts).toHaveLength(1);
    expect(h.resets).toHaveLength(0);
  });

  it("ends a restart pressed from an expiry another request found in that expiry, marked (MK-19)", async () => {
    const h = harness();
    await toRenewalExpired(h);
    expect(h.status()).toEqual({ kind: "session-expired", shown: { kind: "running" } });

    h.machine.restart();
    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "running" },
      isMaintenanceUnauthenticated: true,
    });
    expect(h.sessionExpired).toHaveBeenCalledTimes(2);
  });

  it("opens the terminal again when a restart pressed from an expiry another request found is refused because a check runs (MK-20)", async () => {
    const h = harness();
    await toRenewalExpired(h);
    const statusAtReport: (string | undefined)[] = [];
    h.checkRunning.mockImplementation(() => statusAtReport.push(h.statuses.at(-1)?.kind));
    const opensBefore = h.opens.length;

    h.machine.restart();
    h.restarts[0]?.resolve(CHECK_RUNNING);
    await settle();

    expect(h.checkRunning.mock.calls).toEqual([["attempt-1"]]);
    expect(statusAtReport).toEqual(["connecting"]);
    expect(h.opens).toHaveLength(opensBefore + 1);
    expect(h.status()).toEqual({ kind: "connecting" });
  });

  it.each([
    { name: "held", isTicketFirst: true, events: 1 },
    { name: "after the answer", isTicketFirst: false, events: 2 },
  ])(
    "shows the current state, not the taken-over one, when an Open here ticket pending at the restart answers unauthenticated, $name (MK-21)",
    async ({ isTicketFirst, events }) => {
      const h = harness();
      const old = await toRunning(h);
      old.closedBy(4001);
      h.machine.act();
      const openHere = h.lastOpen();
      h.machine.restart();

      if (isTicketFirst) {
        openHere.resolve(UNAUTHENTICATED);
        await settle();
        expect(h.sessionExpired).not.toHaveBeenCalled();
      }
      h.restarts[0]?.resolve(UNAUTHENTICATED);
      await settle();
      if (!isTicketFirst) {
        openHere.resolve(UNAUTHENTICATED);
        await settle();
      }

      expect(h.status()).toEqual({
        kind: "session-expired",
        shown: { kind: "connecting" },
        isMaintenanceUnauthenticated: true,
      });
      expect(h.sessionExpired).toHaveBeenCalledTimes(events);
    },
  );

  it.each([
    { name: "pending", answer: null },
    { name: "kept expiry", answer: UNAUTHENTICATED },
  ])("keeps the status it had at the unmount, $name (MK-22)", async ({ answer }) => {
    const h = harness();
    await toRunning(h);
    h.machine.restart();
    if (answer !== null) {
      h.restarts[0]?.resolve(answer);
      await settle();
    }
    const before = h.machine.status;

    h.machine.unmount();

    expect(h.machine.status).toEqual(before);
  });
});

// ia.md R2 B37: the restart's or reset's own call, and the ticket after a call that answered running, are the
// press's requests, so their 401 is reported as the press's; a 401 the call did not send is reported as no press.
describe("the press report of a restart or reset (B37)", () => {
  const UNAUTHENTICATED = { kind: "unauthenticated" } as const;
  const CHECK_RUNNING = { kind: "check-running", runningAttemptId: "attempt-1" } as const;

  /** Restart from running, then a drop: the backoff's try asks for a ticket that is still pending. */
  async function toPendingTry(h: Harness): Promise<void> {
    const old = await toRunning(h);
    h.machine.restart();
    old.closedBy(1006);
    vi.advanceTimersByTime(1000);
  }

  /** The renewal's ticket answered 401: an expiry another request found, shown running. */
  async function toRenewalExpired(h: Harness): Promise<void> {
    await toRunning(h, RENEW_IN_MS);
    vi.advanceTimersByTime(RENEW_IN_MS);
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();
  }

  it.each([
    {
      name: "restart",
      act: (h: Harness) => h.machine.restart(),
      calls: (h: Harness) => h.restarts,
    },
    { name: "reset", act: (h: Harness) => h.machine.reset(), calls: (h: Harness) => h.resets },
  ])(
    "reports the press when the $name call answers unauthenticated with the connection kept (MM-R1)",
    async ({ act, calls }) => {
      const h = harness();
      await toRunning(h);

      act(h);
      calls(h)[0]?.resolve(UNAUTHENTICATED);
      await settle();

      expect(h.sessionExpired.mock.calls).toEqual([[true]]);
    },
  );

  it("reports the press once when a try's 401 was held and the call answers unauthenticated (MM-R2)", async () => {
    const h = harness();
    await toPendingTry(h);
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();

    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.sessionExpired.mock.calls).toEqual([[true]]);
  });

  it("reports the press for a restart pressed from an expiry another request found (MM-R3)", async () => {
    const h = harness();
    await toRenewalExpired(h);

    h.machine.restart();
    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.sessionExpired.mock.calls).toEqual([[false], [true]]);
  });

  it("reports the press when the ticket after a restart that answered running answers unauthenticated (MM-R4)", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.restart();
    h.restarts[0]?.resolve(RUNNING);
    await settle();

    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();

    expect(h.sessionExpired.mock.calls).toEqual([[true]]);
  });

  it("reports no press for a held try's 401 when the call is refused by a running check (MM-R5)", async () => {
    const h = harness();
    await toPendingTry(h);
    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();

    h.restarts[0]?.resolve(CHECK_RUNNING);
    await settle();

    expect(h.sessionExpired).toHaveBeenCalledTimes(1);
    expect(h.sessionExpired).not.toHaveBeenCalledWith(true);
  });

  it.each([
    {
      name: "a try after the kept connection dropped, the restart pressed from running",
      arrange: async (h: Harness): Promise<void> => {
        const old = await toRunning(h);
        h.machine.restart();
        h.restarts[0]?.resolve(UNAUTHENTICATED);
        await settle();
        old.closedBy(1006);
        vi.advanceTimersByTime(1000);
      },
    },
    {
      name: "an Open here ticket pending at the restart",
      arrange: async (h: Harness): Promise<void> => {
        const old = await toRunning(h);
        old.closedBy(4001);
        h.machine.act();
        h.machine.restart();
        h.restarts[0]?.resolve(UNAUTHENTICATED);
        await settle();
      },
    },
  ])(
    "reports no press for the 401 of $name after the call's own 401 (MM-R6)",
    async ({ arrange }) => {
      const h = harness();
      await arrange(h);

      h.lastOpen().resolve(UNAUTHENTICATED);
      await settle();

      expect(h.sessionExpired).toHaveBeenCalledTimes(2);
      expect(h.sessionExpired.mock.calls[1]).not.toEqual([true]);
    },
  );

  it("reports no press when the ticket that a restart pressed from an expiry opened after a refusal answers unauthenticated (MM-R7)", async () => {
    const h = harness();
    await toRenewalExpired(h);
    h.machine.restart();
    h.restarts[0]?.resolve(CHECK_RUNNING);
    await settle();

    h.lastOpen().resolve(UNAUTHENTICATED);
    await settle();

    expect(h.sessionExpired.mock.calls.at(-1)).not.toEqual([true]);
  });

  it.each([
    {
      name: "true for a restart from running",
      run: async (h: Harness): Promise<boolean[]> => {
        await toRunning(h);
        return [h.machine.restart()];
      },
      returns: [true],
    },
    {
      name: "true for a reset from running",
      run: async (h: Harness): Promise<boolean[]> => {
        await toRunning(h);
        return [h.machine.reset()];
      },
      returns: [true],
    },
    {
      name: "false for a second call while one is pending",
      run: async (h: Harness): Promise<boolean[]> => {
        await toRunning(h);
        return [h.machine.restart(), h.machine.reset()];
      },
      returns: [true, false],
    },
    {
      name: "false after the call's own 401",
      run: async (h: Harness): Promise<boolean[]> => {
        await toRunning(h);
        const first = h.machine.restart();
        h.restarts[0]?.resolve(UNAUTHENTICATED);
        await settle();
        return [first, h.machine.restart()];
      },
      returns: [true, false],
    },
    {
      name: "false while starting at page open",
      run: async (h: Harness): Promise<boolean[]> => {
        h.machine.mount();
        return [h.machine.restart()];
      },
      returns: [false],
    },
    {
      name: "false after unmount",
      run: async (h: Harness): Promise<boolean[]> => {
        await toRunning(h);
        h.machine.unmount();
        return [h.machine.reset()];
      },
      returns: [false],
    },
  ])(
    "restart() and reset() return whether the call was sent: $name (MM-R9)",
    async ({ run, returns }) => {
      const h = harness();

      const results = await run(h);

      expect(results).toEqual(returns);
    },
  );

  it("reports nothing when the panel unmounts before the restart call answers unauthenticated (MM-R10)", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.restart();

    h.machine.unmount();
    h.restarts[0]?.resolve(UNAUTHENTICATED);
    await settle();

    expect(h.sessionExpired).not.toHaveBeenCalled();
  });
});
